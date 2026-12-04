import { NextResponse } from 'next/server';
import { handleApi, ApiError } from '@/lib/auth';
import { requirePermission } from '@/lib/access';
import { createAdminClient } from '@/lib/supabase/server';
import { putResumableChunk, cancelResumableUpload, getDrive, classifyDriveError } from '@/lib/drive';
import { looksLikeVideo } from '@/lib/video-storage';
import { VIDEO_CHUNK_BYTES } from '@/lib/types';

export const runtime = 'nodejs';
export const maxDuration = 60;

type Ctx = { params: Promise<{ uploadId: string }> };

async function loadSession(uploadId: string, userId: string) {
  const { data: s } = await createAdminClient().from('video_upload_sessions').select('*').eq('id', uploadId).maybeSingle();
  if (!s || s.user_id !== userId) throw new ApiError(404, 'This upload no longer exists. Please start it again.');
  return s;
}

/** Trash the temporary folder of a cancelled NEW video (moved to Drive trash, recoverable for 30 days). */
async function discardFolder(folderId: string) {
  try {
    const { drive } = await getDrive({ requireFolder: false });
    await drive.files.update({ fileId: folderId, requestBody: { trashed: true }, supportsAllDrives: true });
  } catch {
    // Best effort only.
  }
}

/**
 * Step 2: receive one chunk (raw bytes) and forward it to Google Drive.
 * Header X-Upload-Offset = byte offset of this chunk. Chunks must arrive in order.
 */
export const PUT = handleApi(async (req: Request, { params }: Ctx) => {
  const { uploadId } = await params;
  const { profile } = await requirePermission('upload_posters', 'upload_videos');
  const s = await loadSession(uploadId, profile.id);
  const db = createAdminClient();

  if (s.drive_file) return NextResponse.json({ received: s.total_bytes, done: true });

  const offset = Number(req.headers.get('x-upload-offset'));
  if (!Number.isFinite(offset) || offset !== Number(s.received_bytes)) {
    // Out of order / retried chunk: tell the client where to resume.
    return NextResponse.json({ error: 'Chunk offset mismatch', received: Number(s.received_bytes) }, { status: 409 });
  }
  const chunk = new Uint8Array(await req.arrayBuffer());
  const total = Number(s.total_bytes);
  const isLast = offset + chunk.byteLength === total;
  if (chunk.byteLength === 0 || chunk.byteLength > VIDEO_CHUNK_BYTES || offset + chunk.byteLength > total) {
    throw new ApiError(400, 'Invalid upload chunk size.');
  }
  if (!isLast && chunk.byteLength % (256 * 1024) !== 0) throw new ApiError(400, 'Upload chunks must be multiples of 256 KB.');

  // Server-side content check on the first chunk: must really be MP4/MOV/WebM.
  if (offset === 0 && !looksLikeVideo(chunk, s.mime_type)) {
    await cancelResumableUpload(s.session_uri);
    if (s.created_folder) await discardFolder(s.drive_folder_id);
    await db.from('video_upload_sessions').delete().eq('id', s.id);
    throw new ApiError(415, `“${s.file_name}” does not contain valid ${s.mime_type === 'video/webm' ? 'WebM' : 'MP4/MOV'} video data.`);
  }

  try {
    const result = await putResumableChunk(s.session_uri, chunk, offset, total);
    await db
      .from('video_upload_sessions')
      .update({ received_bytes: result.received, drive_file: result.done ? result.file : null, updated_at: new Date().toISOString() })
      .eq('id', s.id);
    return NextResponse.json({ received: result.received, done: result.done });
  } catch (e) {
    const { status, message } = classifyDriveError(e);
    throw new ApiError(status, message);
  }
});

/** Cancel: stops the Drive session, trashes a new video's temporary folder, forgets the session. */
export const DELETE = handleApi(async (_req: Request, { params }: Ctx) => {
  const { uploadId } = await params;
  const { profile } = await requirePermission('upload_posters', 'upload_videos');
  const s = await loadSession(uploadId, profile.id);
  await cancelResumableUpload(s.session_uri);
  if (s.created_folder) await discardFolder(s.drive_folder_id);
  else if (s.drive_file?.id) {
    // Revision already fully uploaded but not registered: move that file to trash.
    try {
      const { drive } = await getDrive({ requireFolder: false });
      await drive.files.update({ fileId: s.drive_file.id, requestBody: { trashed: true }, supportsAllDrives: true });
    } catch {
      /* best effort */
    }
  }
  await createAdminClient().from('video_upload_sessions').delete().eq('id', s.id);
  return NextResponse.json({ ok: true });
});
