import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { handleApi, ApiError } from '@/lib/auth';
import { requirePermission } from '@/lib/access';
import { createAdminClient } from '@/lib/supabase/server';
import { getDrive, createFolder, startResumableUpload, cancelResumableUpload, deleteFromDrive, DriveNotReadyError, classifyDriveError } from '@/lib/drive';
import { isMissingRelation } from '@/lib/videos';
import { startOfTodayUtc } from '@/lib/time';
import { MAX_FILE_BYTES, PLATFORMS } from '@/lib/types';
import { isImageMime } from '@/lib/file-type';

export const runtime = 'nodejs';
export const maxDuration = 60;

const DAILY_LIMIT = Number(process.env.DAILY_UPLOAD_LIMIT || 10);
const MIN_SLIDES = 2;
const MAX_SLIDES = 10;
const EXT_MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/**
 * Chunked carousel, step 1 of 2.
 * Opens one Google Drive resumable session per slide, all in one temporary folder.
 * The browser then sends each slide's bytes in chunks (PUT /api/videos/uploads/[id]),
 * and finally POST /api/posters/carousel/complete creates ONE post from them.
 * Nothing is saved as a post until every slide has arrived and been verified.
 *
 * Body: { title, platform, campaign, description, caption, hashtags,
 *         slides: [{ fileName, size }] }   (in the order the designer arranged them)
 * Returns: { groupId, uploadIds: [...] }   (uploadIds are in slide order)
 */
export const POST = handleApi(async (req: Request) => {
  const { profile } = await requirePermission('upload_posters');
  const body = await req.json().catch(() => ({}));
  const db = createAdminClient();

  const title = str(body.title, 160);
  if (!title) throw new ApiError(400, 'Each post needs a title.');
  const platform = str(body.platform, 40);
  if (!PLATFORMS.some((p) => p.value === platform)) throw new ApiError(400, 'Please choose a social media platform.');

  const raw = Array.isArray(body.slides) ? body.slides : [];
  if (raw.length < MIN_SLIDES) throw new ApiError(400, `A carousel needs at least ${MIN_SLIDES} images. For one image, use single upload.`);
  if (raw.length > MAX_SLIDES) throw new ApiError(400, `A carousel can have at most ${MAX_SLIDES} images.`);
  const slides = raw.map((s: { fileName?: unknown; size?: unknown; mimeType?: unknown }, i: number) => {
    const fileName = str(s?.fileName, 200).replace(/[^\w.\- ]+/g, '_') || `slide${i + 1}`;
    const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
    // The browser reads each file's first bytes and sends the real type; the name is only a fallback.
    // Either way the first chunk is checked on the server before anything is kept.
    const mime = isImageMime(s?.mimeType) ? s.mimeType : EXT_MIME[ext];
    if (!mime) throw new ApiError(415, `“${fileName}” is not a PNG, JPG/JPEG or WEBP image.`);
    const size = Number(s?.size);
    if (!Number.isFinite(size) || size <= 0) throw new ApiError(400, `“${fileName}” is empty.`);
    if (size > MAX_FILE_BYTES) throw new ApiError(413, `“${fileName}” is ${(size / 1048576).toFixed(1)} MB. The maximum is ${MAX_FILE_BYTES / 1048576} MB per slide.`);
    return { fileName, mime, size };
  });

  // The whole carousel counts as ONE post toward the daily limit.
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

  const groupId = randomUUID();
  const shared = {
    asset: 'carousel',
    group: groupId,
    count: slides.length,
    title,
    platform,
    description: str(body.description, 2000),
    campaign: str(body.campaign, 120),
    caption: str(body.caption, 2200),
    hashtags: str(body.hashtags, 500),
  };

  const sessionUris: string[] = [];
  let folderId: string | null = null;
  try {
    folderId = await createFolder(ctx.drive, `Uploading – ${title} (carousel)`.slice(0, 200), ctx.settings.folder_id!);
    const uploadIds: string[] = [];
    for (let i = 0; i < slides.length; i++) {
      const s = slides[i];
      const num = String(i + 1).padStart(2, '0');
      const sessionUri = await startResumableUpload({
        name: `v1_slide${num}_${s.fileName}`,
        mimeType: s.mime,
        size: s.size,
        folderId,
        description: `${title} · slide ${i + 1} of ${slides.length} · ${profile.full_name}`,
      });
      sessionUris.push(sessionUri);
      const { data: row, error } = await db
        .from('video_upload_sessions')
        .insert({
          user_id: profile.id,
          video_id: null,
          session_uri: sessionUri,
          file_name: s.fileName,
          mime_type: s.mime,
          total_bytes: s.size,
          drive_folder_id: folderId,
          created_folder: i === 0,
          metadata: { ...shared, slide: i + 1 },
        })
        .select('id')
        .single();
      if (error) {
        if (isMissingRelation(error)) throw new ApiError(503, 'Carousel uploads need the 0002_videos.sql migration. Ask an admin to run it.');
        throw new Error(error.message);
      }
      uploadIds.push(row.id);
    }
    return NextResponse.json({ groupId, uploadIds }, { status: 201 });
  } catch (e) {
    // Nothing has been saved as a post yet: clean up sessions and the temporary folder.
    for (const uri of sessionUris) await cancelResumableUpload(uri);
    await db.from('video_upload_sessions').delete().contains('metadata', { group: groupId });
    if (folderId) await deleteFromDrive(ctx.drive, folderId).catch(() => undefined);
    if (e instanceof ApiError) throw e;
    const { status, message } = classifyDriveError(e);
    throw new ApiError(status, message);
  }
});
