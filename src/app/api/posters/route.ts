import { NextResponse } from 'next/server';
import { requireApiProfile, handleApi, ApiError } from '@/lib/auth';
import { requirePermission } from '@/lib/access';
import { createAdminClient } from '@/lib/supabase/server';
import { getDrive, createFolder, uploadToDrive, DriveNotReadyError, driveErrorMessage } from '@/lib/drive';
import { readImageFile, intOrNull, str } from '@/lib/uploads';
import { startOfTodayUtc } from '@/lib/time';
import { logActivity } from '@/lib/workflow';
import { PLATFORMS, type Platform } from '@/lib/types';

export const runtime = 'nodejs';
export const maxDuration = 60;

const DAILY_LIMIT = Number(process.env.DAILY_UPLOAD_LIMIT || 10);

/** GET → today's upload count for the current designer (drives the "x of 10" meter). */
export const GET = handleApi(async () => {
  const profile = await requireApiProfile();
  const { count } = await createAdminClient()
    .from('posters')
    .select('id', { count: 'exact', head: true })
    .eq('designer_id', profile.id)
    .gte('created_at', startOfTodayUtc().toISOString());
  return NextResponse.json({ usedToday: count ?? 0, limit: DAILY_LIMIT });
});

/** POST (multipart) → upload ONE new poster to Google Drive and register it. */
export const POST = handleApi(async (req: Request) => {
  const { profile } = await requirePermission('upload_posters');
  const db = createAdminClient();

  const form = await req.formData().catch(() => {
    throw new ApiError(400, 'Upload must be sent as multipart/form-data.');
  });
  const title = str(form.get('title'), 160);
  if (!title) throw new ApiError(400, 'Each poster needs a title.');
  const platform = str(form.get('platform')) as Platform;
  if (!PLATFORMS.some((p) => p.value === platform)) throw new ApiError(400, 'Please choose a social media platform.');
  const { buffer, mime, name } = await readImageFile(form.get('file'));

  // Daily limit: max N new posters per designer per day (revisions do not count).
  const { count } = await db
    .from('posters')
    .select('id', { count: 'exact', head: true })
    .eq('designer_id', profile.id)
    .gte('created_at', startOfTodayUtc().toISOString());
  if ((count ?? 0) >= DAILY_LIMIT) {
    throw new ApiError(429, `Daily limit reached: you have already uploaded ${DAILY_LIMIT} posters today. Try again tomorrow.`);
  }

  // Make sure Drive is ready before creating any database rows.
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
  if (error || !poster) throw new Error(error?.message ?? 'Could not create poster');

  try {
    const folderId = await createFolder(ctx.drive, `${poster.code} – ${title}`.slice(0, 200), ctx.settings.folder_id!);
    const up = await uploadToDrive(ctx.drive, {
      folderId,
      name: `v1_${name}`,
      mimeType: mime,
      data: buffer,
      description: `${poster.code} · ${title} · uploaded by ${profile.full_name} via PosterFlow`,
    });
    const { data: version, error: vErr } = await db
      .from('poster_versions')
      .insert({
        poster_id: poster.id,
        version_number: 1,
        file_name: name,
        mime_type: mime,
        size_bytes: buffer.length,
        width: intOrNull(form.get('width')),
        height: intOrNull(form.get('height')),
        drive_file_id: up.id,
        drive_web_view_link: up.webViewLink,
        uploaded_by: profile.id,
      })
      .select()
      .single();
    if (vErr) throw new Error(vErr.message);
    await db.from('posters').update({ drive_folder_id: folderId }).eq('id', poster.id);
    await logActivity({
      actorId: profile.id,
      action: 'poster.uploaded',
      entityType: 'poster',
      entityId: poster.id,
      posterId: poster.id,
      details: { title, code: poster.code, drive_file_id: up.id },
    });
    return NextResponse.json({ poster: { ...poster, drive_folder_id: folderId }, version }, { status: 201 });
  } catch (e) {
    // Roll back the poster row so a failed upload does not count toward the daily limit.
    await db.from('posters').delete().eq('id', poster.id);
    throw new ApiError(502, `Upload to Google Drive failed: ${driveErrorMessage(e)}`);
  }
});
