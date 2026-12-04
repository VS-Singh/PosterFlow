import 'server-only';
import { createClient } from './supabase/server';
import { getCurrentVerdicts } from './data';
import { getCurrentVideoVerdicts, isMissingRelation } from './videos';
import { GROUP_ORDER, statusesIn, type StatusGroup } from './content-status';
import type { PosterOverview, PosterStatus, Review, VideoOverview } from './types';

/**
 * Server-side listing for the dashboard board: filters, counts and pagination
 * all run in Supabase, so the browser only ever receives one page of rows.
 */
/** Items per dashboard page. Override with CONTENT_PAGE_SIZE (1–50); default 12. */
export const PAGE_SIZE = Math.max(1, Math.min(50, Number(process.env.CONTENT_PAGE_SIZE) || 12));

export interface ContentFilters {
  group: 'all' | StatusGroup;
  type: 'all' | 'posters' | 'videos';
  q: string;
  from: string;
  to: string;
  designer: string;
}

export type ContentItem =
  | ({ kind: 'poster' } & PosterOverview)
  | ({ kind: 'video' } & VideoOverview);

export interface ContentPage {
  items: ContentItem[];
  verdicts: Record<string, Review[]>;
  counts: Record<'all' | StatusGroup, { p: number; v: number }>;
  total: number;
  page: number;
  pages: number;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function applyFilters(q: any, f: ContentFilters, statuses: PosterStatus[] | null) {
  if (statuses) q = q.in('status', statuses);
  if (f.designer) q = q.eq('designer_id', f.designer);
  if (f.from) q = q.gte('created_at', new Date(f.from + 'T00:00:00').toISOString());
  if (f.to) q = q.lt('created_at', new Date(new Date(f.to + 'T00:00:00').getTime() + 86400000).toISOString());
  const s = f.q.replace(/[%,()*]/g, '').trim().slice(0, 80);
  if (s) q = q.or(`title.ilike.%${s}%,campaign.ilike.%${s}%,code.ilike.%${s}%`);
  return q;
}

async function countRows(table: 'posters' | 'videos', f: ContentFilters, statuses: PosterStatus[] | null): Promise<number> {
  const db = await createClient();
  const view = table === 'posters' ? 'poster_overview' : 'video_overview';
  const { count, error } = await applyFilters(db.from(view).select('id', { count: 'exact', head: true }), f, statuses);
  if (error) {
    if (table === 'videos' && isMissingRelation(error)) return 0;
    throw new Error(`Could not count ${table}: ${error.message}`);
  }
  return count ?? 0;
}

async function topRows(table: 'posters' | 'videos', f: ContentFilters, statuses: PosterStatus[] | null, limit: number) {
  const db = await createClient();
  const view = table === 'posters' ? 'poster_overview' : 'video_overview';
  const { data, error } = await applyFilters(db.from(view).select('*'), f, statuses)
    .order('created_at', { ascending: false })
    .range(0, limit - 1);
  if (error) {
    if (table === 'videos' && isMissingRelation(error)) return [];
    throw new Error(`Could not load ${table}: ${error.message}`);
  }
  return data ?? [];
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** One page of posters and videos together, newest first, with counts for the status cards. */
export async function listContent(f: ContentFilters, page: number): Promise<ContentPage> {
  const wantP = f.type !== 'videos';
  const wantV = f.type !== 'posters';
  const statuses = f.group === 'all' ? null : statusesIn(f.group);
  const need = page * PAGE_SIZE;

  // Merge two sorted sources: take the first `need` rows of each, sort, then slice the page.
  const [rowsP, rowsV] = await Promise.all([
    wantP ? topRows('posters', f, statuses, need) : Promise.resolve([] as PosterOverview[]),
    wantV ? topRows('videos', f, statuses, need) : Promise.resolve([] as VideoOverview[]),
  ]);
  const merged: ContentItem[] = [
    ...rowsP.map((r: PosterOverview) => ({ kind: 'poster' as const, ...r })),
    ...rowsV.map((r: VideoOverview) => ({ kind: 'video' as const, ...r })),
  ].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const items = merged.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  // Status-card counts: each card respects the other filters, not its own group.
  const groups: ('all' | StatusGroup)[] = ['all', ...GROUP_ORDER];
  const countPairs = await Promise.all(
    groups.map(async (g) => {
      const st = g === 'all' ? null : statusesIn(g);
      const [p, v] = await Promise.all([
        f.type === 'videos' ? Promise.resolve(0) : countRows('posters', f, st),
        f.type === 'posters' ? Promise.resolve(0) : countRows('videos', f, st),
      ]);
      return [g, { p, v }] as const;
    }),
  );
  const counts = Object.fromEntries(countPairs) as ContentPage['counts'];
  // The total is for the selected status card, so pagination matches what is listed.
  const selected = counts[f.group];
  const total = selected.p + selected.v;

  // Current-version verdicts only for the rows on this page.
  const posterRows = items.filter((i) => i.kind === 'poster') as (PosterOverview & { kind: 'poster' })[];
  const videoRows = items.filter((i) => i.kind === 'video') as (VideoOverview & { kind: 'video' })[];
  const [pv, vv] = await Promise.all([
    posterRows.length ? getCurrentVerdicts(posterRows) : Promise.resolve(new Map<string, Review[]>()),
    videoRows.length ? getCurrentVideoVerdicts(videoRows) : Promise.resolve(new Map<string, Review[]>()),
  ]);
  const verdicts = { ...Object.fromEntries(pv.entries()), ...Object.fromEntries(vv.entries()) } as Record<string, Review[]>;

  return { items, verdicts, counts, total, page, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
}

/** Headline numbers for the dashboard overview (head counts only, no rows loaded). */
export async function overviewCounts() {
  const all: ContentFilters = { group: 'all', type: 'all', q: '', from: '', to: '', designer: '' };
  const [posters, videos, awaitingP, awaitingV, fourP, fourV, pubP, pubV] = await Promise.all([
    countRows('posters', all, null),
    countRows('videos', all, null),
    countRows('posters', all, ['reviewed']),
    countRows('videos', all, ['reviewed']),
    countRows('posters', all, ['final_four']),
    countRows('videos', all, ['final_four']),
    countRows('posters', all, ['published']),
    countRows('videos', all, ['published']),
  ]);
  return {
    totalPosters: posters,
    totalVideos: videos,
    awaiting: awaitingP + awaitingV,
    finalFour: fourP + fourV,
    published: pubP + pubV,
  };
}
