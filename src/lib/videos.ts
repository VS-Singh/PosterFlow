import 'server-only';
import { createAdminClient, createClient } from './supabase/server';
import { queueMirror } from './mirror-hook';
import type { PosterStatus, Review, VideoOverview } from './types';

/** Max video size in MB. Configurable; videos never pass through memory whole, so this can be large. */
export const VIDEO_MAX_BYTES = Math.max(1, Number(process.env.VIDEO_MAX_MB || 500)) * 1024 * 1024;
/** Max new videos per designer per day (separate from the poster limit). */
export const VIDEO_DAILY_LIMIT = Math.max(1, Number(process.env.VIDEO_DAILY_UPLOAD_LIMIT || 10));

/** True when a Supabase error means the 0002 video migration has not been applied yet. */
export function isMissingRelation(error: { code?: string; message?: string } | null | undefined) {
  if (!error) return false;
  return (
    error.code === 'PGRST205' ||
    error.code === '42P01' ||
    /does not exist|Could not find the table|schema cache/i.test(error.message ?? '')
  );
}

/** Checks whether the video tables exist (used to show a friendly setup notice). */
export async function videoTablesReady(): Promise<boolean> {
  const { error } = await createAdminClient().from('videos').select('id', { count: 'exact', head: true });
  return !isMissingRelation(error);
}

/** Same status rule as posters: latest verdict per reviewer role on the CURRENT version. */
const MANAGER_LOCKED: PosterStatus[] = ['manager_approved', 'rejected', 'final_four', 'published'];

export async function recomputeVideoReviewStatus(videoId: string): Promise<PosterStatus> {
  const db = createAdminClient();
  const { data: video, error } = await db.from('videos').select('id,status,current_version').eq('id', videoId).single();
  if (error || !video) throw new Error('Video not found');
  if (MANAGER_LOCKED.includes(video.status)) return video.status;

  const { data: version } = await db
    .from('video_versions')
    .select('id')
    .eq('video_id', videoId)
    .eq('version_number', video.current_version)
    .single();
  const { data: reviews } = await db
    .from('video_reviews')
    .select('reviewer_role,verdict,created_at')
    .eq('video_id', videoId)
    .eq('version_id', version?.id ?? '')
    .order('created_at', { ascending: false });

  const latest = new Map<string, string>();
  for (const r of reviews ?? []) if (!latest.has(r.reviewer_role)) latest.set(r.reviewer_role, r.verdict);
  const verdicts = [...latest.values()];

  let next: PosterStatus;
  if (verdicts.length === 0) next = video.status === 'new' ? 'new' : 'under_review';
  else if (verdicts.some((v) => v !== 'pass')) next = 'changes_required';
  else if (latest.has('social_media_manager') && latest.has('graphics_reviewer')) next = 'reviewed';
  else next = 'under_review';

  if (next !== video.status) await db.from('videos').update({ status: next }).eq('id', videoId);
  return next;
}

export async function logVideoActivity(entry: {
  actorId: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  videoId: string | null;
  details?: Record<string, unknown>;
}) {
  const { error } = await createAdminClient()
    .from('activity_logs')
    .insert({
      actor_id: entry.actorId,
      action: entry.action,
      entity_type: entry.entityType,
      entity_id: entry.entityId ?? null,
      video_id: entry.videoId,
      details: entry.details ?? {},
    });
  if (error) console.error('[activity] failed to log video activity', error.message);
  if (!/\.(downloaded|viewed)$/.test(entry.action)) queueMirror('video', entry.videoId);
}

export interface VideoFilters {
  from?: string;
  to?: string;
  designer?: string;
  reviewer?: string;
  platform?: string;
  status?: string;
  campaign?: string;
  q?: string;
  mine?: boolean;
}

/** Videos visible to the signed-in user (RLS applies). Returns ready=false if the migration is missing. */
export async function getVideos(f: VideoFilters, userId?: string): Promise<{ ready: boolean; videos: VideoOverview[] }> {
  const db = await createClient();
  let q = db.from('video_overview').select('*').order('created_at', { ascending: false }).limit(500);
  if (f.from) q = q.gte('created_at', new Date(f.from + 'T00:00:00').toISOString());
  if (f.to) q = q.lt('created_at', new Date(new Date(f.to + 'T00:00:00').getTime() + 86400000).toISOString());
  if (f.designer) q = q.eq('designer_id', f.designer);
  if (f.platform) q = q.eq('platform', f.platform);
  if (f.campaign) q = q.eq('campaign', f.campaign);
  if (f.status === 'pending') q = q.in('status', ['new', 'under_review']);
  else if (f.status) q = q.eq('status', f.status);
  if (f.q) {
    const s = f.q.replace(/[%,()]/g, '');
    q = q.or(`title.ilike.%${s}%,campaign.ilike.%${s}%,code.ilike.%${s}%`);
  }
  if (f.mine && userId) q = q.eq('designer_id', userId);
  if (f.reviewer) {
    const { data: r, error } = await db.from('video_reviews').select('video_id').eq('reviewer_id', f.reviewer);
    if (isMissingRelation(error)) return { ready: false, videos: [] };
    const ids = [...new Set((r ?? []).map((x) => x.video_id))];
    if (!ids.length) return { ready: true, videos: [] };
    q = q.in('id', ids);
  }
  const { data, error } = await q;
  if (isMissingRelation(error)) return { ready: false, videos: [] };
  if (error) throw new Error(`Could not load videos: ${error.message}`);
  return { ready: true, videos: (data ?? []) as VideoOverview[] };
}

/** Latest verdict per reviewer role on each video's current version. */
export async function getCurrentVideoVerdicts(videos: VideoOverview[]) {
  const map = new Map<string, Review[]>();
  const versionIds = videos.map((v) => v.current_version_id).filter(Boolean) as string[];
  if (!versionIds.length) return map;
  const db = await createClient();
  const { data } = await db.from('video_reviews').select('*').in('version_id', versionIds).order('created_at', { ascending: false });
  const seen = new Set<string>();
  for (const r of data ?? []) {
    const key = r.version_id + r.reviewer_role;
    if (seen.has(key)) continue;
    seen.add(key);
    const arr = map.get(r.video_id) ?? [];
    arr.push({ ...r, poster_id: r.video_id } as Review);
    map.set(r.video_id, arr);
  }
  return map;
}

export async function getVideoCampaigns(): Promise<string[]> {
  const db = await createClient();
  const { data } = await db.from('videos').select('campaign').neq('campaign', '').order('created_at', { ascending: false }).limit(300);
  return [...new Set((data ?? []).map((c) => c.campaign as string))].slice(0, 50);
}

/** One page of the Videos gallery with the total count (same filters as getVideos, which is unchanged). */
export async function getVideosPage(f: VideoFilters, page: number, size = 24): Promise<{ ready: boolean; videos: VideoOverview[]; total: number }> {
  const db = await createClient();
  let q = db.from('video_overview').select('*', { count: 'exact' }).order('created_at', { ascending: false });
  if (f.from) q = q.gte('created_at', new Date(f.from + 'T00:00:00').toISOString());
  if (f.to) q = q.lt('created_at', new Date(new Date(f.to + 'T00:00:00').getTime() + 86400000).toISOString());
  if (f.designer) q = q.eq('designer_id', f.designer);
  if (f.platform) q = q.eq('platform', f.platform);
  if (f.campaign) q = q.eq('campaign', f.campaign);
  if (f.status === 'pending') q = q.in('status', ['new', 'under_review']);
  else if (f.status) q = q.eq('status', f.status);
  if (f.q) {
    const s = f.q.replace(/[%,()]/g, '');
    q = q.or(`title.ilike.%${s}%,campaign.ilike.%${s}%,code.ilike.%${s}%`);
  }
  if (f.reviewer) {
    const { data: r, error } = await db.from('video_reviews').select('video_id').eq('reviewer_id', f.reviewer);
    if (isMissingRelation(error)) return { ready: false, videos: [], total: 0 };
    const ids = [...new Set((r ?? []).map((x) => x.video_id))];
    if (!ids.length) return { ready: true, videos: [], total: 0 };
    q = q.in('id', ids);
  }
  const from = (Math.max(1, page) - 1) * size;
  const { data, error, count } = await q.range(from, from + size - 1);
  if (error?.code === 'PGRST103') return { ready: true, videos: [], total: count ?? 0 }; // page past the end → page redirects
  if (isMissingRelation(error)) return { ready: false, videos: [], total: 0 };
  if (error) throw new Error(`Could not load videos: ${error.message}`);
  return { ready: true, videos: (data ?? []) as VideoOverview[], total: count ?? 0 };
}
