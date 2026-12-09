import Link from 'next/link';
import { ArrowUpRight, MessageSquare } from 'lucide-react';
import { StatusBadge, VerdictBadge } from './ui';
import { DownloadButton } from './DownloadButton';
import { PosterPreview } from './MediaPreview';
import { formatDate } from '@/lib/time';
import { PLATFORM_LABELS, type PosterOverview, type Review } from '@/lib/types';

export function posterImageUrl(posterId: string, versionId?: string | null) {
  return `/api/posters/${posterId}/image${versionId ? `?v=${versionId}` : ''}`;
}

/** Short reviewer verdict chips: "Social PASS", "Design FAIL". */
export function ReviewChips({ verdicts }: { verdicts?: Review[] }) {
  if (!verdicts?.length) return <span className="text-[11px] text-slate-400">Not reviewed yet</span>;
  return (
    <span className="flex flex-wrap items-center gap-1">
      {verdicts.map((r) => (
        <span key={r.id} className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500" title={r.reason || undefined}>
          {r.reviewer_role === 'graphics_reviewer' ? 'Design' : 'Social'}
          <VerdictBadge verdict={r.verdict} />
        </span>
      ))}
    </span>
  );
}

export function PosterCard({ poster, verdicts, footer }: { poster: PosterOverview; verdicts?: Review[]; footer?: React.ReactNode }) {
  return (
    <div className="card group flex flex-col overflow-hidden transition hover:-translate-y-0.5 hover:shadow-lift">
      <div className="relative">
        <PosterPreview
          posterId={poster.id}
          versionId={poster.current_version_id}
          title={poster.title}
          slides={poster.slide_count}
          status={poster.status}
          meta={`${poster.code} · ${poster.designer_name} · ${formatDate(poster.created_at)} · v${poster.current_version}`}
        />
        <div className="pointer-events-none absolute left-2 top-2">
          <StatusBadge status={poster.status} className="bg-white/95 shadow-sm" />
        </div>
        {poster.current_version > 1 && (
          <span className="pointer-events-none absolute right-2 top-2 rounded-full bg-navy-900/85 px-2 py-0.5 text-[11px] font-medium text-white">
            v{poster.current_version}
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-3">
        <Link href={`/posters/${poster.id}`} className="line-clamp-2 text-sm font-semibold leading-snug text-navy-950 hover:text-brand-700">
          {poster.title}
        </Link>
        <p className="truncate text-xs text-slate-500" title={`${poster.code} · ${PLATFORM_LABELS[poster.platform]}`}>
          {poster.designer_name} · {formatDate(poster.created_at)}
        </p>
        <ReviewChips verdicts={verdicts} />
        <div className="mt-auto flex items-center justify-between border-t border-slate-100 pt-2">
          <span className="inline-flex items-center gap-1 text-xs text-slate-500" title="Comments">
            <MessageSquare className="h-3.5 w-3.5" /> {poster.comment_count}
          </span>
          <div className="flex items-center gap-0.5">
            <DownloadButton
              url={`/api/posters/${poster.id}/download`}
              label={`Download original (v${poster.current_version})`}
              variant="ghost"
              iconOnly
              className="p-1.5"
            />
            <Link href={`/posters/${poster.id}`} className="btn-ghost p-1.5" title="View details" aria-label={`View details of ${poster.title}`}>
              <ArrowUpRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
        {footer}
      </div>
    </div>
  );
}

export function PosterGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">{children}</div>;
}
