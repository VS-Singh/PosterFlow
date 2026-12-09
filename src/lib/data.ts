import 'server-only';
import { createClient } from './supabase/server';
import { startOfTodayUtc } from './time';
import type { PosterOverview, PosterStatus, Profile, Review } from './types';

export interface PosterFilters {
  from?: string; // YYYY-MM-DD
  to?: string;
  designer?: string;
  reviewer?: string;
  platform?: string;
  status?: string; // a PosterStatus, or 'pending'
  q?: string;
  mine?: boolean;
}

export function parseFilters(sp: Record<string, string | string[] | undefined>): PosterFilters {
  const one = (k: string) => (typeof sp[k] === 'string' && sp[k] ? (sp[k] as string) : undefined);
  return {
    from: one('from'),
    to: one('to'),
    designer: one('designer'),
    reviewer: one('reviewer'),
    platform: one('platform'),
    status: one('status'),
    q: one('q'),
  };
}

const PENDING: PosterStatus[] = ['new', 'under_review'];

/** Posters (with designer name + counts) matching the filters. Uses the user's session (RLS applies). */
export async function getPosters(f: PosterFilters, userId?: string): Promise<PosterOverview[]> {
  const db = await createClient();
  let q = db.from('poster_overview').select('*').order('created_at', { ascending: false }).limit(500);
  if (f.from) q = q.gte('created_at', new Date(f.from + 'T00:00:00').toISOString());
  if (f.to) q = q.lt('created_at', new Date(new Date(f.to + 'T00:00:00').getTime() + 86400000).toISOString());
  if (f.designer) q = q.eq('designer_id', f.designer);
  if (f.platform) q = q.eq('platform', f.platform);
  if (f.status === 'pending') q = q.in('status', PENDING);
  else if (f.status) q = q.eq('status', f.status);
  if (f.q) q = q.or(`title.ilike.%${f.q.replace(/[%,()]/g, '')}%,campaign.ilike.%${f.q.replace(/[%,()]/g, '')}%,code.ilike.%${f.q.replace(/[%,()]/g, '')}%`);
  if (f.mine && userId) q = q.eq('designer_id', userId);
  if (f.reviewer) {
    const { data: r } = await db.from('reviews').select('poster_id').eq('reviewer_id', f.reviewer);
    const ids = [...new Set((r ?? []).map((x) => x.poster_id))];
    if (!ids.length) return [];
    q = q.in('id', ids);
  }
  const { data, error } = await q;
  if (error) throw new Error(`Could not load posters: ${error.message}`);
  return (data ?? []) as PosterOverview[];
}

export async function getTeam(): Promise<Profile[]> {
  const db = await createClient();
  const { data } = await db.from('profiles').select('*').order('full_name');
  return (data ?? []) as Profile[];
}

/** Latest verdict per reviewer role on each poster's CURRENT version. */
export async function getCurrentVerdicts(posters: PosterOverview[]) {
  const db = await createClient();
  const versionIds = posters.map((p) => p.current_version_id).filter(Boolean) as string[];
  const map = new Map<string, Review[]>();
  if (!versionIds.length) return map;
  const { data } = await db.from('reviews').select('*').in('version_id', versionIds).order('created_at', { ascending: false });
  const seen = new Set<string>();
  for (const r of (data ?? []) as Review[]) {
    const key = r.version_id + r.reviewer_role;
    if (seen.has(key)) continue;
    seen.add(key);
    const arr = map.get(r.poster_id) ?? [];
    arr.push(r);
    map.set(r.poster_id, arr);
  }
  return map;
}

export async function getDashboardStats(posters: PosterOverview[]) {
  const verdicts = await getCurrentVerdicts(posters);
  let passed = 0,
    failed = 0,
    suggestions = 0;
  for (const p of posters) {
    const v = (verdicts.get(p.id) ?? []).map((r) => r.verdict);
    if (p.status === 'rejected' || v.includes('fail')) failed++;
    else if (v.includes('suggestion')) suggestions++;
    else if (['reviewed', 'manager_approved', 'final_four', 'published'].includes(p.status)) passed++;
  }
  return {
    total: posters.length,
    pending: posters.filter((p) => PENDING.includes(p.status)).length,
    passed,
    failed,
    suggestions,
    finalFour: posters.filter((p) => p.status === 'final_four').length,
    published: posters.filter((p) => p.status === 'published').length,
    awaitingDecision: posters.filter((p) => p.status === 'reviewed').length,
  };
}

export async function getUploadsToday(userId: string) {
  const db = await createClient();
  const { count } = await db
    .from('posters')
    .select('id', { count: 'exact', head: true })
    .eq('designer_id', userId)
    .gte('created_at', startOfTodayUtc().toISOString());
  return count ?? 0;
}

/** Gallery page size (keeps each page light; filters still apply to the whole set). */
export const GALLERY_PAGE_SIZE = 24;

/**
 * One page of the Poster Gallery with the total count, using exactly the same filters
 * as getPosters (which other pages still use unchanged). Only this page's rows are loaded.
 */
export async function getPostersPage(f: PosterFilters, page: number, size = GALLERY_PAGE_SIZE): Promise<{ posters: PosterOverview[]; total: number }> {
  const db = await createClient();
  let q = db.from('poster_overview').select('*', { count: 'exact' }).order('created_at', { ascending: false });
  if (f.from) q = q.gte('created_at', new Date(f.from + 'T00:00:00').toISOString());
  if (f.to) q = q.lt('created_at', new Date(new Date(f.to + 'T00:00:00').getTime() + 86400000).toISOString());
  if (f.designer) q = q.eq('designer_id', f.designer);
  if (f.platform) q = q.eq('platform', f.platform);
  if (f.status === 'pending') q = q.in('status', PENDING);
  else if (f.status) q = q.eq('status', f.status);
  if (f.q) q = q.or(`title.ilike.%${f.q.replace(/[%,()]/g, '')}%,campaign.ilike.%${f.q.replace(/[%,()]/g, '')}%,code.ilike.%${f.q.replace(/[%,()]/g, '')}%`);
  if (f.reviewer) {
    const { data: r } = await db.from('reviews').select('poster_id').eq('reviewer_id', f.reviewer);
    const ids = [...new Set((r ?? []).map((x) => x.poster_id))];
    if (!ids.length) return { posters: [], total: 0 };
    q = q.in('id', ids);
  }
  const from = (Math.max(1, page) - 1) * size;
  const { data, error, count } = await q.range(from, from + size - 1);
  // A page past the end (e.g. after items were deleted) is an empty page, not an error: the gallery then redirects.
  if (error?.code === 'PGRST103') return { posters: [], total: count ?? 0 };
  if (error) throw new Error(`Could not load posters: ${error.message}`);
  const posters = (data ?? []) as PosterOverview[];
  // Carousel slide counts for this page (one small query), so the preview can show every slide.
  const versionIds = posters.map((p) => p.current_version_id).filter(Boolean) as string[];
  if (versionIds.length) {
    const { data: slides } = await db.from('poster_slides').select('version_id').in('version_id', versionIds);
    const counts = new Map<string, number>();
    for (const s of slides ?? []) counts.set(s.version_id, (counts.get(s.version_id) ?? 0) + 1);
    for (const p of posters) if (p.current_version_id && counts.get(p.current_version_id)) p.slide_count = counts.get(p.current_version_id);
  }
  return { posters, total: count ?? 0 };
}
