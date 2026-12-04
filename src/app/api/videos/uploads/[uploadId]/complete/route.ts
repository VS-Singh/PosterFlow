import { NextResponse } from 'next/server';
import { handleApi, ApiError } from '@/lib/auth';
import { requirePermission } from '@/lib/access';
import { createAdminClient } from '@/lib/supabase/server';
import { getDrive, getDriveFileMeta, renameDriveFile, classifyDriveError } from '@/lib/drive';
import { logVideoActivity } from '@/lib/videos';
import { completePosterUpload } from '@/lib/poster-upload';

export const runtime = 'nodejs';
export const maxDuration = 60;

type Ctx = { params: Promise<{ uploadId: string }> };

const num = (v: unknown, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 && n < max ? n : null;
};

/**
 * Step 3: once Drive has the whole file, verify it and register the video
 * (new video + v1, or a new version of an existing video).
 * Body: { durationSeconds?, width?, height? } read by the browser from the file.
 */
export const POST = handleApi(async (req: Request, { params }: Ctx) => {
  const { uploadId } = await params;
  const { profile } = await requirePermission('upload_posters', 'upload_videos');
  const db = createAdminClient();
  const body = await req.json().catch(() => ({}));

  const { data: s } = await db.from('video_upload_sessions').select('*').eq('id', uploadId).maybeSingle();
  if (!s || s.user_id !== profile.id) throw new ApiError(404, 'This upload no longer exists. Please start it again.');
  if (!s.drive_file?.id) throw new ApiError(409, 'The upload has not finished yet.');

  // Verify against Drive itself rather than trusting the client.
  let meta;
  let drive;
  try {
    ({ drive } = await getDrive({ requireFolder: false }));
    meta = await getDriveFileMeta(drive, s.drive_file.id);
  } catch (e) {
    const { status, message } = classifyDriveError(e);
    throw new ApiError(status, message);
  }
  if (Number(meta.size) !== Number(s.total_bytes)) {
    throw new ApiError(502, 'Google Drive reports a different file size than was uploaded. Please upload the video again.');
  }
  if (!meta.parents?.includes(s.drive_folder_id)) throw new ApiError(502, 'The uploaded file is not in the expected Drive folder.');

  // Chunked POSTER uploads share this pipeline (see /api/posters/uploads).
  if ((s.metadata as Record<string, string> | null)?.asset === 'poster') {
    const result = await completePosterUpload(profile, s, { id: meta.id!, webViewLink: meta.webViewLink }, drive, body);
    await db.from('video_upload_sessions').delete().eq('id', s.id);
    return NextResponse.json(result, { status: 201 });
  }

  const vm = meta.videoMediaMetadata;
  const duration = num(body.durationSeconds, 86400) ?? (vm?.durationMillis ? Number(vm.durationMillis) / 1000 : null);
  const width = num(body.width, 20000) ?? (vm?.width || null);
  const height = num(body.height, 20000) ?? (vm?.height || null);
  const md = (s.metadata ?? {}) as Record<string, string>;

  let videoId: string;
  let versionNumber: number;
  let code: string;
  let title: string;

  if (s.video_id) {
    const { data: video } = await db.from('videos').select('*').eq('id', s.video_id).single();
    if (!video) throw new ApiError(404, 'Video not found.');
    versionNumber = video.current_version + 1;
    videoId = video.id;
    code = video.code;
    title = video.title;
    const { error } = await db.from('video_versions').insert({
      video_id: video.id,
      version_number: versionNumber,
      file_name: s.file_name,
      mime_type: s.mime_type,
      size_bytes: s.total_bytes,
      duration_seconds: duration,
      width,
      height,
      drive_file_id: meta.id,
      drive_web_view_link: meta.webViewLink ?? null,
      notes: md.notes ?? '',
      uploaded_by: profile.id,
    });
    if (error) throw new Error(error.message);
    await db.from('videos').update({ current_version: versionNumber, status: 'under_review' }).eq('id', video.id);
  } else {
    const { data: video, error } = await db
      .from('videos')
      .insert({
        title: md.title,
        description: md.description ?? '',
        campaign: md.campaign ?? '',
        platform: md.platform,
        caption: md.caption ?? '',
        hashtags: md.hashtags ?? '',
        designer_id: profile.id,
        status: 'new',
        current_version: 1,
        drive_folder_id: s.drive_folder_id,
      })
      .select()
      .single();
    if (error || !video) throw new Error(error?.message ?? 'Could not create the video record.');
    const { error: vErr } = await db.from('video_versions').insert({
      video_id: video.id,
      version_number: 1,
      file_name: s.file_name,
      mime_type: s.mime_type,
      size_bytes: s.total_bytes,
      duration_seconds: duration,
      width,
      height,
      drive_file_id: meta.id,
      drive_web_view_link: meta.webViewLink ?? null,
      uploaded_by: profile.id,
    });
    if (vErr) {
      await db.from('videos').delete().eq('id', video.id);
      throw new Error(vErr.message);
    }
    videoId = video.id;
    versionNumber = 1;
    code = video.code;
    title = video.title;
    // Give the temporary Drive folder its permanent name.
    try {
      await renameDriveFile(drive, s.drive_folder_id, `${code} – ${title}`.slice(0, 200));
    } catch {
      /* cosmetic only */
    }
  }

  await db.from('video_upload_sessions').delete().eq('id', s.id);
  await logVideoActivity({
    actorId: profile.id,
    action: versionNumber > 1 ? 'video.revised' : 'video.uploaded',
    entityType: 'video',
    entityId: videoId,
    videoId,
    details: { title, code, version: versionNumber, drive_file_id: meta.id },
  });
  return NextResponse.json({ videoId, code, version: versionNumber }, { status: 201 });
});
