import 'server-only';
import { ApiError } from './auth';
import { createAdminClient } from './supabase/server';

/** Loads a video and the requested version (?v=<versionId>, default current). */
export async function loadVideoVersion(videoId: string, versionId: string | null) {
  const db = createAdminClient();
  const { data: video, error } = await db.from('videos').select('id,code,title,current_version').eq('id', videoId).maybeSingle();
  if (error && /does not exist|schema cache/i.test(error.message)) {
    throw new ApiError(503, 'Video storage is not set up yet. An admin must run the 0002_videos.sql migration.');
  }
  if (!video) throw new ApiError(404, 'Video not found.');
  let q = db.from('video_versions').select('*').eq('video_id', videoId);
  q = versionId ? q.eq('id', versionId) : q.eq('version_number', video.current_version);
  const { data: version } = await q.maybeSingle();
  if (!version) throw new ApiError(404, 'That video version does not exist.');
  return { video, version };
}

/** Copies the headers a browser needs for streaming / seeking from Drive's response. */
export function mediaHeaders(upstream: Response, contentType: string) {
  const h = new Headers({
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
  });
  for (const k of ['content-length', 'content-range']) {
    const v = upstream.headers.get(k);
    if (v) h.set(k, v);
  }
  return h;
}
