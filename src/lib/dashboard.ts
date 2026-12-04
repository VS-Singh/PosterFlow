import 'server-only';
import { createClient } from './supabase/server';
import type { ManagerAction, PosterStatus, Verdict } from './types';

export type Asset = 'poster' | 'video';

export interface FeedItem {
  key: string;
  asset: Asset;
  assetId: string;
  kind: 'review' | 'comment';
  authorId: string;
  verdict?: Verdict;
  text: string;
  at: string;
}

export interface DecisionItem {
  key: string;
  asset: Asset;
  assetId: string;
  managerId: string;
  action: ManagerAction;
  note: string;
  at: string;
}

/** Counts per asset type, derived from real rows (no demo numbers). */
export function assetStats(items: { status: PosterStatus }[]) {
  const n = (s: PosterStatus[]) => items.filter((i) => s.includes(i.status)).length;
  return {
    total: items.length,
    awaiting: n(['new', 'under_review']),
    reviewed: n(['reviewed']),
    approved: n(['manager_approved', 'final_four', 'published']),
    changesOrRejected: n(['changes_required', 'rejected']),
    finalFour: n(['final_four']),
    published: n(['published']),
  };
}

/** Latest reviews and comments across posters and (when available) videos. */
export async function getRecentFeedback(limit: number, include: { posters: boolean; videos: boolean }): Promise<FeedItem[]> {
  const db = await createClient();
  const tasks: PromiseLike<FeedItem[]>[] = [];
  if (include.posters) {
    tasks.push(
      db.from('reviews').select('id,poster_id,reviewer_id,verdict,reason,created_at').order('created_at', { ascending: false }).limit(limit)
        .then(({ data }) => (data ?? []).map((r) => ({ key: `pr${r.id}`, asset: 'poster' as const, assetId: r.poster_id, kind: 'review' as const, authorId: r.reviewer_id, verdict: r.verdict, text: r.reason, at: r.created_at }))),
      db.from('comments').select('id,poster_id,author_id,body,created_at').order('created_at', { ascending: false }).limit(limit)
        .then(({ data }) => (data ?? []).map((c) => ({ key: `pc${c.id}`, asset: 'poster' as const, assetId: c.poster_id, kind: 'comment' as const, authorId: c.author_id, text: c.body, at: c.created_at }))),
    );
  }
  if (include.videos) {
    tasks.push(
      db.from('video_reviews').select('id,video_id,reviewer_id,verdict,reason,created_at').order('created_at', { ascending: false }).limit(limit)
        .then(({ data }) => (data ?? []).map((r) => ({ key: `vr${r.id}`, asset: 'video' as const, assetId: r.video_id, kind: 'review' as const, authorId: r.reviewer_id, verdict: r.verdict, text: r.reason, at: r.created_at }))),
      db.from('video_comments').select('id,video_id,author_id,body,created_at').order('created_at', { ascending: false }).limit(limit)
        .then(({ data }) => (data ?? []).map((c) => ({ key: `vc${c.id}`, asset: 'video' as const, assetId: c.video_id, kind: 'comment' as const, authorId: c.author_id, text: c.body, at: c.created_at }))),
    );
  }
  const all = (await Promise.all(tasks)).flat();
  return all.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}

export async function getRecentDecisions(limit: number, include: { posters: boolean; videos: boolean }): Promise<DecisionItem[]> {
  const db = await createClient();
  const tasks: PromiseLike<DecisionItem[]>[] = [];
  if (include.posters) {
    tasks.push(
      db.from('manager_decisions').select('id,poster_id,manager_id,action,note,created_at').order('created_at', { ascending: false }).limit(limit)
        .then(({ data }) => (data ?? []).map((d) => ({ key: `pd${d.id}`, asset: 'poster' as const, assetId: d.poster_id, managerId: d.manager_id, action: d.action, note: d.note, at: d.created_at }))),
    );
  }
  if (include.videos) {
    tasks.push(
      db.from('video_decisions').select('id,video_id,manager_id,action,note,created_at').order('created_at', { ascending: false }).limit(limit)
        .then(({ data }) => (data ?? []).map((d) => ({ key: `vd${d.id}`, asset: 'video' as const, assetId: d.video_id, managerId: d.manager_id, action: d.action, note: d.note, at: d.created_at }))),
    );
  }
  const all = (await Promise.all(tasks)).flat();
  return all.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}

/** Titles for any poster / video ids referenced by the feeds (they may be outside the current filter). */
export async function getTitles(posterIds: string[], videoIds: string[]) {
  const db = await createClient();
  const [p, v] = await Promise.all([
    posterIds.length ? db.from('posters').select('id,title,code').in('id', posterIds) : Promise.resolve({ data: [] as { id: string; title: string; code: string }[] }),
    videoIds.length ? db.from('videos').select('id,title,code').in('id', videoIds) : Promise.resolve({ data: [] as { id: string; title: string; code: string }[] }),
  ]);
  return {
    posters: new Map((p.data ?? []).map((x) => [x.id, `${x.code} · ${x.title}`])),
    videos: new Map((v.data ?? []).map((x) => [x.id, `${x.code} · ${x.title}`])),
  };
}
