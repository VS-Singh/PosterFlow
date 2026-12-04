'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  XCircle,
  Hourglass,
  Eye,
  LayoutGrid,
  Images,
  Clapperboard,
  Search,
  X,
  UploadCloud,
  type LucideIcon,
} from 'lucide-react';
import { PosterCard, PosterGrid } from './PosterCard';
import { VideoCard, VideoGrid } from './VideoCard';
import { cx } from './ui';
import { GROUP_META, GROUP_ORDER, STATUS_GROUP, groupDescription, type StatusGroup } from '@/lib/content-status';
import { dayKey } from '@/lib/time';
import type { PosterOverview, Review, VideoOverview } from '@/lib/types';

export type ContentType = 'all' | 'posters' | 'videos';
export type GroupFilter = 'all' | StatusGroup;

export interface BoardState {
  group: GroupFilter;
  type: ContentType;
  q: string;
  from: string;
  to: string;
  designer: string;
}

const GROUP_STYLE: Record<GroupFilter, { icon: LucideIcon; idle: string; active: string; iconBg: string }> = {
  all: { icon: LayoutGrid, idle: 'hover:border-navy-300', active: 'border-navy-900 ring-2 ring-navy-900/15', iconBg: 'bg-navy-900 text-white' },
  passed: { icon: CheckCircle2, idle: 'hover:border-emerald-300', active: 'border-emerald-500 ring-2 ring-emerald-500/20', iconBg: 'bg-emerald-100 text-emerald-700' },
  failed: { icon: XCircle, idle: 'hover:border-red-300', active: 'border-red-500 ring-2 ring-red-500/20', iconBg: 'bg-red-100 text-red-700' },
  pending: { icon: Hourglass, idle: 'hover:border-amber-300', active: 'border-amber-500 ring-2 ring-amber-500/20', iconBg: 'bg-amber-100 text-amber-700' },
  in_review: { icon: Eye, idle: 'hover:border-brand-400', active: 'border-brand-500 ring-2 ring-brand-500/20', iconBg: 'bg-brand-50 text-brand-700' },
};

const PAGE = 20;

/**
 * Dashboard content board. All filtering happens in the browser on the real
 * rows the server loaded, so clicking a status card or tab updates instantly
 * (no page reload). The URL is kept in sync with history.replaceState so a
 * filtered view can be bookmarked or shared.
 */
export function ContentBoard({
  posters,
  videos,
  posterVerdicts,
  videoVerdicts,
  designers,
  videosReady,
  canUpload,
  initial,
}: {
  posters: PosterOverview[];
  videos: VideoOverview[];
  posterVerdicts: Record<string, Review[]>;
  videoVerdicts: Record<string, Review[]>;
  designers: { id: string; name: string }[];
  videosReady: boolean;
  canUpload: boolean;
  initial: BoardState;
}) {
  const [s, setS] = useState<BoardState>(initial);
  const [limit, setLimit] = useState({ posters: PAGE, videos: PAGE });
  const set = (patch: Partial<BoardState>) => {
    setS((prev) => ({ ...prev, ...patch }));
    setLimit({ posters: PAGE, videos: PAGE });
  };

  // Keep the address bar in sync without navigating.
  useEffect(() => {
    const p = new URLSearchParams();
    if (s.group !== 'all') p.set('status', s.group);
    if (s.type !== 'all') p.set('type', s.type);
    if (s.q) p.set('q', s.q);
    if (s.from) p.set('from', s.from);
    if (s.to) p.set('to', s.to);
    if (s.designer) p.set('designer', s.designer);
    const qs = p.toString();
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
  }, [s]);

  // Filters other than status (type, search, date, designer).
  const base = useMemo(() => {
    const q = s.q.trim().toLowerCase();
    const keep = (x: { title: string; code: string; campaign: string; designer_id: string; created_at: string }) => {
      if (q && !`${x.title} ${x.code} ${x.campaign}`.toLowerCase().includes(q)) return false;
      if (s.designer && x.designer_id !== s.designer) return false;
      const d = dayKey(x.created_at);
      if (s.from && d < s.from) return false;
      if (s.to && d > s.to) return false;
      return true;
    };
    return {
      posters: s.type === 'videos' ? [] : posters.filter(keep),
      videos: s.type === 'posters' ? [] : videos.filter(keep),
    };
  }, [posters, videos, s.type, s.q, s.designer, s.from, s.to]);

  // Counts per status group (respecting the other filters) – from real status values.
  const counts = useMemo(() => {
    const c = { all: { p: base.posters.length, v: base.videos.length } } as Record<GroupFilter, { p: number; v: number }>;
    for (const g of GROUP_ORDER) c[g] = { p: 0, v: 0 };
    for (const x of base.posters) c[STATUS_GROUP[x.status]].p++;
    for (const x of base.videos) c[STATUS_GROUP[x.status]].v++;
    return c;
  }, [base]);

  const shown = useMemo(
    () => ({
      posters: s.group === 'all' ? base.posters : base.posters.filter((x) => STATUS_GROUP[x.status] === s.group),
      videos: s.group === 'all' ? base.videos : base.videos.filter((x) => STATUS_GROUP[x.status] === s.group),
    }),
    [base, s.group],
  );
  const total = shown.posters.length + shown.videos.length;
  const anyFilter = s.group !== 'all' || s.type !== 'all' || s.q || s.from || s.to || s.designer;
  const groupLabel = s.group === 'all' ? 'All' : GROUP_META[s.group].label;
  const typeLabel = s.type === 'all' ? 'All content' : s.type === 'posters' ? 'Posters' : 'Videos';

  const cards: GroupFilter[] = ['all', ...GROUP_ORDER];

  return (
    <section aria-label="Content by status">
      {/* Content-type tabs */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-white p-1 shadow-card ring-1 ring-slate-200" role="tablist" aria-label="Content type">
          {(
            [
              ['all', 'All Content', LayoutGrid],
              ['posters', 'Posters', Images],
              ['videos', 'Videos', Clapperboard],
            ] as [ContentType, string, LucideIcon][]
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              role="tab"
              aria-selected={s.type === key}
              onClick={() => set({ type: key })}
              className={cx(
                'inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-medium transition',
                s.type === key ? 'bg-navy-900 text-white shadow-sm' : 'text-slate-600 hover:text-navy-950',
              )}
            >
              <Icon className={cx('h-4 w-4', s.type === key ? 'text-brand-500' : '')} /> {label}
            </button>
          ))}
        </div>
        {anyFilter && (
          <button
            onClick={() => set({ group: 'all', type: 'all', q: '', from: '', to: '', designer: '' })}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-sm font-medium text-slate-600 hover:bg-white hover:text-navy-950"
          >
            <X className="h-4 w-4" /> Clear all filters
          </button>
        )}
      </div>

      {/* Clickable status cards */}
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" role="group" aria-label="Filter by status">
        {cards.map((g) => {
          const st = GROUP_STYLE[g];
          const Icon = st.icon;
          const c = counts[g];
          const active = s.group === g;
          return (
            <button
              key={g}
              onClick={() => set({ group: g })}
              aria-pressed={active}
              title={g === 'all' ? 'Show everything' : `${GROUP_META[g].hint}: ${groupDescription(g)}`}
              className={cx(
                'flex flex-col items-start gap-2 rounded-2xl border bg-white p-4 text-left shadow-card transition focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
                active ? st.active : cx('border-slate-200', st.idle),
                g === 'all' && 'col-span-2 sm:col-span-1',
              )}
            >
              <div className="flex w-full items-center justify-between">
                <span className={cx('flex h-9 w-9 items-center justify-center rounded-xl', st.iconBg)}>
                  <Icon className="h-[18px] w-[18px]" />
                </span>
                {active && <span className="rounded-full bg-navy-900 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">Selected</span>}
              </div>
              <div>
                <p className="text-sm font-medium text-slate-600">{g === 'all' ? 'All' : GROUP_META[g].label}</p>
                <p className="text-3xl font-semibold tabular-nums tracking-tight text-navy-950">{c.p + c.v}</p>
                <p className="mt-0.5 text-xs text-slate-500">
                  {c.p} poster{c.p === 1 ? '' : 's'} · {c.v} video{c.v === 1 ? '' : 's'}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Search / date / designer */}
      <div className="card mb-5 grid grid-cols-2 gap-2 p-3 md:grid-cols-4">
        <div className="relative col-span-2">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <input className="input pl-8" placeholder="Search by title, campaign or ID" value={s.q} onChange={(e) => set({ q: e.target.value })} aria-label="Search" />
        </div>
        <input type="date" className="input" value={s.from} max={s.to || undefined} onChange={(e) => set({ from: e.target.value })} aria-label="Uploaded from" title="Uploaded from" />
        <input type="date" className="input" value={s.to} min={s.from || undefined} onChange={(e) => set({ to: e.target.value })} aria-label="Uploaded to" title="Uploaded to" />
        <select className="input col-span-2 md:col-span-4 lg:col-span-1" value={s.designer} onChange={(e) => set({ designer: e.target.value })} aria-label="Designer">
          <option value="">All designers</option>
          {designers.map((d) => (
            <option key={d.id} value={d.id}>{d.name}</option>
          ))}
        </select>
      </div>

      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2" aria-live="polite">
        <p className="text-sm text-slate-600">
          Showing <strong className="text-navy-950">{total}</strong> {total === 1 ? 'item' : 'items'}
          <span className="mx-1.5 text-slate-300">·</span>
          <span className="font-medium text-navy-950">{groupLabel}</span>
          <span className="mx-1.5 text-slate-300">·</span>
          <span>{typeLabel}</span>
        </p>
        {s.group !== 'all' && <p className="text-xs text-slate-400">{groupDescription(s.group)}</p>}
      </div>

      {total === 0 ? (
        <div className="card flex flex-col items-center justify-center px-6 py-12 text-center">
          <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">
            <LayoutGrid className="h-6 w-6" />
          </span>
          <p className="font-medium text-navy-950">{anyFilter ? 'Nothing matches these filters' : 'No content yet'}</p>
          <p className="mt-1 max-w-md text-sm text-slate-500">
            {anyFilter ? 'Try another status, or clear the filters to see everything.' : 'Uploaded posters and videos will appear here.'}
          </p>
          <div className="mt-4 flex gap-2">
            {anyFilter && (
              <button className="btn-secondary" onClick={() => set({ group: 'all', type: 'all', q: '', from: '', to: '', designer: '' })}>
                Clear filters
              </button>
            )}
            {canUpload && !anyFilter && (
              <Link href="/upload" className="btn-primary">
                <UploadCloud className="h-4 w-4" /> Upload posters
              </Link>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-8">
          {shown.posters.length > 0 && (
            <div>
              {s.type === 'all' && (
                <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-navy-950">
                  <Images className="h-4 w-4 text-brand-600" /> Posters <span className="text-slate-400">({shown.posters.length})</span>
                </h3>
              )}
              <PosterGrid>
                {shown.posters.slice(0, limit.posters).map((p) => (
                  <PosterCard key={p.id} poster={p} verdicts={posterVerdicts[p.id]} />
                ))}
              </PosterGrid>
              {shown.posters.length > limit.posters && (
                <button className="btn-secondary mt-4 w-full" onClick={() => setLimit((l) => ({ ...l, posters: l.posters + PAGE }))}>
                  Show more posters ({shown.posters.length - limit.posters} more)
                </button>
              )}
            </div>
          )}
          {shown.videos.length > 0 && (
            <div>
              {s.type === 'all' && (
                <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-navy-950">
                  <Clapperboard className="h-4 w-4 text-brand-600" /> Videos <span className="text-slate-400">({shown.videos.length})</span>
                </h3>
              )}
              <VideoGrid>
                {shown.videos.slice(0, limit.videos).map((v) => (
                  <VideoCard key={v.id} video={v} verdicts={videoVerdicts[v.id]} />
                ))}
              </VideoGrid>
              {shown.videos.length > limit.videos && (
                <button className="btn-secondary mt-4 w-full" onClick={() => setLimit((l) => ({ ...l, videos: l.videos + PAGE }))}>
                  Show more videos ({shown.videos.length - limit.videos} more)
                </button>
              )}
            </div>
          )}
          {!videosReady && s.type !== 'posters' && (
            <p className="text-xs text-slate-400">Videos aren’t set up yet, so only posters are shown.</p>
          )}
        </div>
      )}
    </section>
  );
}
