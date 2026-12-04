import { NextResponse } from 'next/server';
import { handleApi, ApiError } from '@/lib/auth';
import { requirePermission, canActOnContent } from '@/lib/access';
import { createAdminClient } from '@/lib/supabase/server';
import { createFolder, startResumableUpload, cancelResumableUpload, classifyDriveError } from '@/lib/drive';
import { getVideosRootFolder } from '@/lib/video-storage';
import { VIDEO_DAILY_LIMIT, VIDEO_MAX_BYTES, isMissingRelation } from '@/lib/videos';
import { startOfTodayUtc } from '@/lib/time';
import { PLATFORMS, videoMimeFor } from '@/lib/types';

export const runtime = 'nodejs';
export const maxDuration = 60;

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/**
 * Step 1 of a video upload: validate, prepare the Drive folder, and open a
 * Google Drive resumable session. Returns an upload id; the browser then
 * sends the file in chunks to PUT /api/videos/uploads/[id].
 *
 * Body: { fileName, size, mimeType, videoId?, title, description, campaign, platform, caption, hashtags, notes }
 * videoId present → upload a revision of an existing video.
 */
export const POST = handleApi(async (req: Request) => {
  const { profile } = await requirePermission('upload_videos');
  const body = await req.json().catch(() => ({}));
  const db = createAdminClient();

  const fileName = str(body.fileName, 200).replace(/[^\w.\- ]+/g, '_') || 'video';
  const size = Number(body.size);
  const mime = videoMimeFor(fileName, typeof body.mimeType === 'string' ? body.mimeType : undefined);
  if (!mime) throw new ApiError(415, `“${fileName}” is not a supported video. Use MP4, MOV or WebM.`);
  if (!Number.isFinite(size) || size <= 0) throw new ApiError(400, 'The video file is empty.');
  if (size > VIDEO_MAX_BYTES) {
    throw new ApiError(413, `“${fileName}” is ${(size / 1048576).toFixed(0)} MB. The maximum is ${VIDEO_MAX_BYTES / 1048576} MB.`);
  }

  const videoId: string | null = typeof body.videoId === 'string' && body.videoId ? body.videoId : null;
  let folderId: string;
  let createdFolder = false;
  let metadata: Record<string, string> = {};

  // Remove this user's stale sessions (older than 24h) so they don't pile up.
  const stale = new Date(Date.now() - 86400000).toISOString();
  const { data: old, error: oldErr } = await db.from('video_upload_sessions').select('id,session_uri').eq('user_id', profile.id).lt('created_at', stale);
  if (isMissingRelation(oldErr)) throw new ApiError(503, 'Video storage is not set up yet. An admin must run the 0002_videos.sql migration in Supabase.');
  for (const s of old ?? []) await cancelResumableUpload(s.session_uri);
  if (old?.length) await db.from('video_upload_sessions').delete().in('id', old.map((s) => s.id));

  try {
    if (videoId) {
      // ---- Revision ----
      const { data: video } = await db.from('videos').select('*').eq('id', videoId).maybeSingle();
      if (!video) throw new ApiError(404, 'Video not found.');
      if (!canActOnContent(profile, video.designer_id)) throw new ApiError(403, 'Only the video’s designer can upload a revision.');
      if (video.status === 'published') throw new ApiError(409, 'This video is already published and cannot be revised.');
      if (video.status === 'rejected') throw new ApiError(409, 'This video was rejected by the manager. Upload it as a new video instead.');
      if (video.status === 'final_four') throw new ApiError(409, 'This video is selected for publishing. Ask the manager to remove it before uploading a revision.');
      const { drive, videosFolderId } = await getVideosRootFolder();
      folderId = video.drive_folder_id ?? (await createFolder(drive, `${video.code} – ${video.title}`.slice(0, 200), videosFolderId));
      if (!video.drive_folder_id) await db.from('videos').update({ drive_folder_id: folderId }).eq('id', video.id);
      metadata = { notes: str(body.notes, 2000), versionName: `v${video.current_version + 1}_${fileName}` };
    } else {
      // ---- New video ----
      const title = str(body.title, 160);
      if (!title) throw new ApiError(400, 'Each video needs a title.');
      const platform = str(body.platform, 40);
      if (!PLATFORMS.some((p) => p.value === platform)) throw new ApiError(400, 'Please choose a social media platform.');
      const { count } = await db
        .from('videos')
        .select('id', { count: 'exact', head: true })
        .eq('designer_id', profile.id)
        .gte('created_at', startOfTodayUtc().toISOString());
      if ((count ?? 0) >= VIDEO_DAILY_LIMIT) {
        throw new ApiError(429, `Daily limit reached: you have already uploaded ${VIDEO_DAILY_LIMIT} videos today.`);
      }
      const { drive, videosFolderId } = await getVideosRootFolder();
      folderId = await createFolder(drive, `Uploading – ${title}`.slice(0, 200), videosFolderId);
      createdFolder = true;
      metadata = {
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

    const { data: session, error } = await db
      .from('video_upload_sessions')
      .insert({
        user_id: profile.id,
        video_id: videoId,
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
      throw new Error(error.message);
    }
    return NextResponse.json({ uploadId: session.id, total: session.total_bytes, mimeType: mime }, { status: 201 });
  } catch (e) {
    if (e instanceof ApiError) throw e;
    const { status, message } = classifyDriveError(e);
    throw new ApiError(status, message);
  }
});
