import { NextResponse } from 'next/server';
import { handleApi, ApiError } from '@/lib/auth';
import { requirePermission } from '@/lib/access';
import { createAdminClient } from '@/lib/supabase/server';
import { getDrive, createFolder, uploadToDrive, deleteFromDrive, DriveNotReadyError, driveErrorMessage } from '@/lib/drive';
import { readImageFile, intOrNull, str } from '@/lib/uploads';
import { startOfTodayUtc } from '@/lib/time';
import { logActivity } from '@/lib/workflow';
import { PLATFORMS, type Platform } from '@/lib/types';

export const runtime = 'nodejs';
export const maxDuration = 60;

const DAILY_LIMIT = Number(process.env.DAILY_UPLOAD_LIMIT || 10);
/** Instagram carousels allow up to 10 images; the same limit is used for every platform. */
const MAX_SLIDES = 10;
const MIN_SLIDES = 2;

/**
 * Carousel upload: ONE post with several ordered slide images.
 * Multipart fields: title, platform, campaign, description, caption, hashtags,
 * and `slide` (repeated once per image, in the order the designer arranged them).
 * Creates exactly one `posters` row; slides are stored as `poster_slides` rows.
 * Same rules as single uploads: designer/admin only, PNG/JPG/WEBP, 20 MB per slide,
 * and the daily limit counts the whole carousel as ONE post.
 */
export const POST = handleApi(async (req: Request) => {
  const { profile } = await requirePermission('upload_posters');
  const db = createAdminClient();

  const form = await req.formData().catch(() => {
    throw new ApiError(400, 'Carousel uploads must be sent as multipart/form-data.');
  });
  const title = str(form.get('title'), 160);
  if (!title) throw new ApiError(400, 'Each post needs a title.');
  const platform = str(form.get('platform'), 40) as Platform;
  if (!PLATFORMS.some((p) => p.value === platform)) throw new ApiError(400, 'Please choose a social media platform.');

  const files = form.getAll('slide');
  if (files.length < MIN_SLIDES) throw new ApiError(400, `A carousel needs at least ${MIN_SLIDES} images. For one image, use single upload.`);
  if (files.length > MAX_SLIDES) throw new ApiError(400, `A carousel can have at most ${MAX_SLIDES} images.`);
  // Validate every slide before any Drive or database work.
  const slides = [];
  for (const f of files) slides.push(await readImageFile(f));

  const { count } = await db
    .from('posters')
    .select('id', { count: 'exact', head: true })
    .eq('designer_id', profile.id)
    .gte('created_at', startOfTodayUtc().toISOString());
  if ((count ?? 0) >= DAILY_LIMIT) {
    throw new ApiError(429, `Daily limit reached: you have already uploaded ${DAILY_LIMIT} posters today. Try again tomorrow.`);
  }

  let ctx;
  try {
    ctx = await getDrive();
  } catch (e) {
    if (e instanceof DriveNotReadyError) throw new ApiError(503, e.message);
    throw e;
  }

  const { data: poster, error } = await db
    .from('posters')
    .insert({
      title,
      description: str(form.get('description'), 2000),
      campaign: str(form.get('campaign'), 120),
      platform,
      caption: str(form.get('caption'), 2200),
      hashtags: str(form.get('hashtags'), 500),
      designer_id: profile.id,
      status: 'new',
      current_version: 1,
    })
    .select()
    .single();
  if (error || !poster) throw new Error(error?.message ?? 'Could not create post');

  const uploadedIds: string[] = [];
  try {
    const folderId = await createFolder(ctx.drive, `${poster.code} – ${title} (carousel)`.slice(0, 200), ctx.settings.folder_id!);
    await db.from('posters').update({ drive_folder_id: folderId }).eq('id', poster.id);

    // Upload slides in order; slide 1 is also the post's main image in the gallery.
    const driveFiles: { id: string; webViewLink: string | null }[] = [];
    for (let i = 0; i < slides.length; i++) {
      const s = slides[i];
      const num = String(i + 1).padStart(2, '0');
      const up = await uploadToDrive(ctx.drive, {
        folderId,
        name: `v1_slide${num}_${s.name}`,
        mimeType: s.mime,
        data: s.buffer,
        description: `${poster.code} · slide ${i + 1} of ${slides.length} · ${profile.full_name}`,
      });
      uploadedIds.push(up.id);
      driveFiles.push(up);
    }

    const first = slides[0];
    const { data: version, error: vErr } = await db
      .from('poster_versions')
      .insert({
        poster_id: poster.id,
        version_number: 1,
        file_name: first.name,
        mime_type: first.mime,
        size_bytes: first.buffer.length,
        width: intOrNull(form.getAll('width')[0] ?? null),
        height: intOrNull(form.getAll('height')[0] ?? null),
        drive_file_id: driveFiles[0].id,
        drive_web_view_link: driveFiles[0].webViewLink,
        uploaded_by: profile.id,
      })
      .select()
      .single();
    if (vErr) throw new Error(vErr.message);

    const rows = slides.map((s, i) => ({
      poster_id: poster.id,
      version_id: version.id,
      slide_number: i + 1,
      file_name: s.name,
      mime_type: s.mime,
      size_bytes: s.buffer.length,
      width: null,
      height: null,
      drive_file_id: driveFiles[i].id,
      drive_web_view_link: driveFiles[i].webViewLink,
    }));
    const { error: sErr } = await db.from('poster_slides').insert(rows);
    if (sErr) throw new Error(sErr.message);

    await logActivity({
      actorId: profile.id,
      action: 'poster.uploaded',
      entityType: 'poster',
      entityId: poster.id,
      posterId: poster.id,
      details: { title, code: poster.code, slides: slides.length, drive_file_id: driveFiles[0].id },
    });
    return NextResponse.json({ poster: { ...poster, slides: slides.length }, slides: rows.length }, { status: 201 });
  } catch (e) {
    // Roll back: remove the post (cascades to versions and slides) and any Drive files already written.
    await db.from('posters').delete().eq('id', poster.id);
    for (const id of uploadedIds) await deleteFromDrive(ctx.drive, id).catch(() => undefined);
    throw new ApiError(502, `Carousel upload failed, nothing was saved: ${driveErrorMessage(e)}`);
  }
});
