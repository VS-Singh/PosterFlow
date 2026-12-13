import { NextResponse } from 'next/server';
import { handleApi, ApiError } from '@/lib/auth';
import { requirePermission, canActOnContent } from '@/lib/access';
import { createAdminClient } from '@/lib/supabase/server';
import { getDrive, createFolder, startResumableUpload, cancelResumableUpload, classifyDriveError } from '@/lib/drive';
import { isMissingRelation } from '@/lib/videos';
import { startOfTodayUtc } from '@/lib/time';
import { ALLOWED_MIME, MAX_FILE_BYTES, PLATFORMS } from '@/lib/types';
import { isImageMime } from '@/lib/file-type';

export const runtime = 'nodejs';
export const maxDuration = 60;

import { POSTER_DAILY_LIMIT as DAILY_LIMIT } from '@/lib/limits';
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const EXT_MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };

/**
 * Chunked poster upload, step 1 (used for files larger than one request can carry,
 * e.g. over Vercel's 4.5 MB body limit). Same rules as POST /api/posters:
 * designer/admin only, PNG/JPG/WEBP, max 20 MB, 35 new posters per designer per day (POSTER_DAILY_LIMIT).
 * Then: PUT /api/uploads/[id] (chunks) → POST /api/uploads/[id]/complete.
 *
 * Body: { fileName, size, mimeType, posterId? (revision), title, description, campaign, platform, caption, hashtags, notes }
 */
export const POST = handleApi(async (req: Request) => {
  const { profile } = await requirePermission('upload_posters');
  const body = await req.json().catch(() => ({}));
  const db = createAdminClient();

  const fileName = str(body.fileName, 200).replace(/[^\w.\- ]+/g, '_') || 'poster';
  const size = Number(body.size);
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  // Real type read from the file's first bytes in the browser (name only as fallback); verified on the first chunk.
  const mime = isImageMime(body.mimeType) ? body.mimeType : EXT_MIME[ext];
  if (!mime || !(ALLOWED_MIME as readonly string[]).includes(mime)) {
    throw new ApiError(415, `“${fileName}” is not a PNG, JPG/JPEG or WEBP image.`);
  }
  if (!Number.isFinite(size) || size <= 0) throw new ApiError(400, `“${fileName}” is empty.`);
  if (size > MAX_FILE_BYTES) {
    throw new ApiError(413, `“${fileName}” is ${(size / 1048576).toFixed(1)} MB. The maximum is ${MAX_FILE_BYTES / 1048576} MB.`);
  }

  const posterId: string | null = typeof body.posterId === 'string' && body.posterId ? body.posterId : null;
  let folderId: string;
  let createdFolder = false;
  let metadata: Record<string, string>;

  try {
    const { drive, settings } = await getDrive();
    if (posterId) {
      // ---- Revision (same rules as POST /api/posters/[id]/versions) ----
      const { data: poster } = await db.from('posters').select('*').eq('id', posterId).maybeSingle();
      if (!poster) throw new ApiError(404, 'Poster not found.');
      if (!canActOnContent(profile, poster.designer_id)) throw new ApiError(403, 'Only the poster’s designer can upload a revision.');
      if (poster.status === 'published') throw new ApiError(409, 'This poster is already published and cannot be revised.');
      if (poster.status === 'rejected') throw new ApiError(409, 'This poster was rejected by the manager. Upload it as a new poster instead.');
      if (poster.status === 'final_four') throw new ApiError(409, 'This poster is in the Final Four. Ask the manager to remove it before uploading a revision.');
      folderId = poster.drive_folder_id ?? (await createFolder(drive, `${poster.code} – ${poster.title}`.slice(0, 200), settings.folder_id!));
      if (!poster.drive_folder_id) await db.from('posters').update({ drive_folder_id: folderId }).eq('id', poster.id);
      metadata = { asset: 'poster', posterId, notes: str(body.notes, 2000), versionName: `v${poster.current_version + 1}_${fileName}` };
    } else {
      // ---- New poster ----
      const title = str(body.title, 160);
      if (!title) throw new ApiError(400, 'Each poster needs a title.');
      const platform = str(body.platform, 40);
      if (!PLATFORMS.some((p) => p.value === platform)) throw new ApiError(400, 'Please choose a social media platform.');
      const { count } = await db
        .from('posters')
        .select('id', { count: 'exact', head: true })
        .eq('designer_id', profile.id)
        .gte('created_at', startOfTodayUtc().toISOString());
      if ((count ?? 0) >= DAILY_LIMIT) {
        throw new ApiError(429, `Daily limit reached: you have already uploaded ${DAILY_LIMIT} posters today. Try again tomorrow.`);
      }
      folderId = await createFolder(drive, `Uploading – ${title}`.slice(0, 200), settings.folder_id!);
      createdFolder = true;
      metadata = {
        asset: 'poster',
        title,
        platform,
        description: str(body.description, 2000),
        campaign: str(body.campaign, 120),
        caption: str(body.caption, 2200),
        hashtags: str(body.hashtags, 500),
        versionName: `v1_${fileName}`,
      };
    }

    const sessionUri = await startResumableUpload({
      name: metadata.versionName,
      mimeType: mime,
      size,
      folderId,
      description: `Uploaded by ${profile.full_name} via PosterFlow`,
    });
    // Reuses the server-only upload-session table (video_id stays null for posters).
    const { data: session, error } = await db
      .from('video_upload_sessions')
      .insert({
        user_id: profile.id,
        session_uri: sessionUri,
        file_name: fileName,
        mime_type: mime,
        total_bytes: size,
        drive_folder_id: folderId,
        created_folder: createdFolder,
        metadata,
      })
      .select('id,total_bytes')
      .single();
    if (error) {
      await cancelResumableUpload(sessionUri);
      if (isMissingRelation(error)) throw new ApiError(503, 'Large uploads need the 0002_videos.sql migration. Ask an admin to run it.');
      throw new Error(error.message);
    }
    return NextResponse.json({ uploadId: session.id, total: session.total_bytes, mimeType: mime }, { status: 201 });
  } catch (e) {
    if (e instanceof ApiError) throw e;
    const { status, message } = classifyDriveError(e);
    throw new ApiError(status, message);
  }
});
