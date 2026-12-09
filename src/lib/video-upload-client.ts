'use client';
import { VIDEO_CHUNK_BYTES } from './types';

export class UploadCancelled extends Error {
  constructor() {
    super('Upload cancelled.');
  }
}

/** Reads duration and resolution in the browser (no upload or transcoding needed). */
export function readVideoMeta(file: File): Promise<{ durationSeconds: number | null; width: number | null; height: number | null }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.preload = 'metadata';
    const done = (r: { durationSeconds: number | null; width: number | null; height: number | null }) => {
      URL.revokeObjectURL(url);
      resolve(r);
    };
    v.onloadedmetadata = () =>
      done({
        durationSeconds: Number.isFinite(v.duration) ? Math.round(v.duration * 100) / 100 : null,
        width: v.videoWidth || null,
        height: v.videoHeight || null,
      });
    v.onerror = () => done({ durationSeconds: null, width: null, height: null });
    setTimeout(() => done({ durationSeconds: null, width: null, height: null }), 15000);
    v.src = url;
  });
}

async function json(res: Response) {
  return res.json().catch(() => ({}));
}

/**
 * Sends one file into an already-open upload session, in 4 MB chunks.
 * Retries network errors and resumes from the server's offset after a 409.
 * Used by videos and by each carousel slide.
 */
export async function uploadToSession(uploadId: string, file: File, onProgress: (fraction: number) => void, signal: AbortSignal): Promise<void> {
  let offset = 0;
  let attempts = 0;
  while (offset < file.size) {
    if (signal.aborted) throw new UploadCancelled();
    const chunk = file.slice(offset, Math.min(offset + VIDEO_CHUNK_BYTES, file.size));
    let res: Response;
    try {
      res = await fetch(`/api/videos/uploads/${uploadId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream', 'X-Upload-Offset': String(offset) },
        body: chunk,
        signal,
      });
    } catch {
      if (signal.aborted) throw new UploadCancelled();
      if (++attempts > 4) throw new Error('Network error during upload. Check your connection and try again.');
      await new Promise((r) => setTimeout(r, 1000 * attempts));
      continue;
    }
    const data = await json(res);
    if (res.status === 409 && typeof data.received === 'number') {
      offset = data.received; // resume where the server actually is
      continue;
    }
    if (!res.ok) {
      if (res.status >= 500 && res.status !== 503 && ++attempts <= 4) {
        await new Promise((r) => setTimeout(r, 1000 * attempts));
        continue;
      }
      throw new Error(data.error || `Upload failed (${res.status}).`);
    }
    attempts = 0;
    offset = data.received;
    onProgress(Math.min(offset / file.size, 1));
    if (data.done) break;
  }
}

/**
 * Uploads one video through the PosterFlow API in 4 MB chunks:
 *   POST /api/videos/uploads           → open a Drive resumable session (server-side)
 *   PUT  /api/videos/uploads/:id       → each chunk (retried; resumes from the server's offset)
 *   POST /api/videos/uploads/:id/complete
 * Abort the signal to cancel; the server session and temporary Drive folder are cleaned up.
 */
export async function uploadVideo(opts: {
  file: File;
  fields: Record<string, string | undefined>;
  onProgress: (fraction: number) => void;
  signal: AbortSignal;
  /** Where to open the session. Defaults to the video route. */
  initUrl?: string;
  /** Extra values sent on completion (e.g. image width/height for posters). */
  completeExtra?: Record<string, unknown>;
  /** Real file type when already known (images: read from the file's first bytes). Defaults to the browser's guess. */
  mimeType?: string;
}): Promise<{ videoId?: string; posterId?: string; code: string; version: number }> {
  const { file, fields, onProgress, signal } = opts;
  if (signal.aborted) throw new UploadCancelled();

  const init = await fetch(opts.initUrl ?? '/api/videos/uploads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...fields, fileName: file.name, size: file.size, mimeType: opts.mimeType ?? file.type }),
    signal,
  }).catch((e) => {
    if (signal.aborted) throw new UploadCancelled();
    throw e;
  });
  const initData = await json(init);
  if (!init.ok) throw new Error(initData.error || `Could not start the upload (${init.status}).`);
  const uploadId: string = initData.uploadId;

  const cancelOnServer = () => fetch(`/api/videos/uploads/${uploadId}`, { method: 'DELETE' }).catch(() => undefined);

  try {
    await uploadToSession(uploadId, file, (f) => onProgress(f * 0.97), signal);
    const meta = opts.completeExtra ?? (await readVideoMeta(file));
    const fin = await fetch(`/api/videos/uploads/${uploadId}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(meta),
    });
    const finData = await json(fin);
    if (!fin.ok) throw new Error(finData.error || `Could not finish the upload (${fin.status}).`);
    onProgress(1);
    return finData;
  } catch (e) {
    if (e instanceof UploadCancelled || signal.aborted) {
      await cancelOnServer();
      throw new UploadCancelled();
    }
    throw e;
  }
}

export { VIDEO_CHUNK_BYTES };
