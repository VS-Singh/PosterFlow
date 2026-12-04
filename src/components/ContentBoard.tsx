'use client';
import { useEffect, useRef, useState } from 'react';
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
  ChevronLeft,
  ChevronRight,
  Loader2,
  type LucideIcon,
} from 'lucide-react';
import { PosterCard } from './PosterCard';
import { VideoCard } from './VideoCard';
import { cx } from './ui';
import { GROUP_META, GROUP_ORDER, groupDescription, type StatusGroup } from '@/lib/content-status';
import type { ContentPage } from '@/lib/content';
import type { Review } from '@/lib/types';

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

const EMPTY_FILTERS: BoardState = { group: 'all', type: 'all', q: '', from: '', to: '', designer: '' };

function queryString(s: BoardState, page: number) {
  const p = new URLSearchParams();
  if (s.group !== 'all') p.set('group', s.group);
  if (s.type !== 'all') p.set('type', s.type);
  if (s.q) p.set('q', s.q);
  if (s.from) p.set('from', s.from);
  if (s.to) p.set('to', s.to);
  if (s.designer) p.set('designer', s.designer);
  if (page > 1) p.set('page', String(page));
  return p.toString();
}

/**
 * Dashboard content board. Filters, counts and pagination are handled by the server
 * (/api/content), so only one page of rows is ever loaded. The page keeps the
 * previous results on screen while the next page loads, and the URL reflects the
 * current view so it can be shared or bookmarked.
 */
export function ContentBoard({
  initialData,
  initialState,
  designers,
  videosReady,
  canUpload,
}: {
  initialData: ContentPage;
  initialState: BoardState;
  designers: { id: string; name: string }[];
  videosReady: boolean;
  canUpload: boolean;
}) {
  const [s, setS] = useState<BoardState>(initialState);
  const [page, setPage] = useState(initialData.page);
  const [data, setData] = useState<ContentPage>(initialData);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchText, setSearchText] = useState(initialState.q);
  const boardTop = useRef<HTMLDivElement>(null);
  const firstRun = useRef(true);
  const requestId = useRef(0);

  // Debounce the search box so each keystroke doesn't hit the server.
  useEffect(() => {
    const t = setTimeout(() => {
      if (searchText !== s.q) change({ q: searchText });
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchText]);

  // Fetch whenever the filters or page change (the first render uses the server data).
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    const id = ++requestId.current;
    const qs = queryString(s, page);
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
    setLoading(true);
    setError(null);
    fetch(`/api/content?${qs}`, { cache: 'no-store' })
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(body.error || `Could not load content (${r.status}).`);
        return body as ContentPage;
      })
      .then((res) => {
        if (id !== requestId.current) return; // a newer request has superseded this one
        setData(res);
      })
      .catch((e: Error) => {
        if (id === requestId.current) setError(e.message);
      })
      .finally(() => {
        if (id === requestId.current) setLoading(false);
      });
  }, [s, page]);

  function change(patch: Partial<BoardState>) {
    setS((prev) => ({ ...prev, ...patch }));
    setPage(1);
  }

  function goToPage(n: number) {
    setPage(n);
    boardTop.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  const anyFilter = s.group !== 'all' || s.type !== 'all' || s.q || s.from || s.to || s.designer;
  const { counts, items, total, pages, verdicts } = data;
  const groupLabel = s.group === 'all' ? 'All' : GROUP_META[s.group].label;
  const typeLabel = s.type === 'all' ? 'All content' : s.type === 'posters' ? 'Posters' : 'Videos';
  const cards: GroupFilter[] = ['all', ...GROUP_ORDER];

  return (
    <section aria-label="Content by status" ref={boardTop} className="scroll-mt-20">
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
              onClick={() => change({ type: key })}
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
            onClick={() => {
              setSearchText('');
              change({ ...EMPTY_FILTERS });
            }}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-sm font-medium text-slate-600 hover:bg-white hover:text-navy-950"
          >
            <X className="h-4 w-4" /> Clear all filters
          </button>
        )}
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" role="group" aria-label="Filter by status">
        {cards.map((g) => {
          const st = GROUP_STYLE[g];
          const Icon = st.icon;
          const c = counts[g];
          const active = s.group === g;
          return (
            <button
              key={g}
              onClick={() => change({ group: g })}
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

      <div className="card mb-5 grid grid-cols-2 gap-2 p-3 md:grid-cols-4">
        <div className="relative col-span-2">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <input className="input pl-8" placeholder="Search by title, campaign or ID" value={searchText} onChange={(e) => setSearchText(e.target.value)} aria-label="Search" />
        </div>
        <input type="date" className="input" value={s.from} max={s.to || undefined} onChange={(e) => change({ from: e.target.value })} aria-label="Uploaded from" title="Uploaded from" />
        <input type="date" className="input" value={s.to} min={s.from || undefined} onChange={(e) => change({ to: e.target.value })} aria-label="Uploaded to" title="Uploaded to" />
        <select className="input col-span-2 md:col-span-4 lg:col-span-1" value={s.designer} onChange={(e) => change({ designer: e.target.value })} aria-label="Designer">
          <option value="">All designers</option>
          {designers.map((d) => (
            <option key={d.id} value={d.id}>{d.name}</option>
          ))}
        </select>
      </div>

      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2" aria-live="polite">
        <p className="flex items-center gap-2 text-sm text-slate-600">
          {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-brand-600" aria-label="Loading" />}
          Showing <strong className="text-navy-950">{total}</strong> {total === 1 ? 'item' : 'items'}
          <span className="mx-1.5 text-slate-300">·</span>
          <span className="font-medium text-navy-950">{groupLabel}</span>
          <span className="mx-1.5 text-slate-300">·</span>
          <span>{typeLabel}</span>
        </p>
        {s.group !== 'all' && <p className="text-xs text-slate-400">{groupDescription(s.group)}</p>}
      </div>

      {error && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</div>}

      {total === 0 && !loading ? (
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
              <button className="btn-secondary" onClick={() => { setSearchText(''); change({ ...EMPTY_FILTERS }); }}>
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
        <div className={cx('space-y-5 transition-opacity', loading && 'opacity-60')}>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {items.map((it) =>
              it.kind === 'poster' ? (
                <PosterCard key={`p${it.id}`} poster={it} verdicts={verdicts[it.id] as Review[] | undefined} />
              ) : (
                <VideoCard key={`v${it.id}`} video={it} verdicts={verdicts[it.id] as Review[] | undefined} />
              ),
            )}
          </div>

          {pages > 1 && (
            <nav className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4" aria-label="Pagination">
              <button className="btn-secondary px-3 py-1.5 text-sm" onClick={() => goToPage(page - 1)} disabled={page <= 1 || loading}>
                <ChevronLeft className="h-4 w-4" /> Previous
              </button>
              <p className="text-sm text-slate-600">
                Page <strong className="text-navy-950">{page}</strong> of {pages}
              </p>
              <button className="btn-secondary px-3 py-1.5 text-sm" onClick={() => goToPage(page + 1)} disabled={page >= pages || loading}>
                Next <ChevronRight className="h-4 w-4" />
              </button>
            </nav>
          )}
          {!videosReady && s.type !== 'posters' && <p className="text-xs text-slate-400">Videos aren’t set up yet, so only posters are shown.</p>}
        </div>
      )}
    </section>
  );
}
