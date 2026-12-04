import Link from 'next/link';
import { ArrowUpRight, Clock, MessageSquare } from 'lucide-react';
import { StatusBadge, VerdictBadge } from './ui';
import { DownloadButton } from './DownloadButton';
import { VideoThumb } from './VideoThumb';
import { VideoPreview } from './MediaPreview';
import { formatDate } from '@/lib/time';
import { PLATFORM_LABELS, formatBytes, formatDuration, type Review, type VideoOverview } from '@/lib/types';

/**
 * Video card: deliberately different from the light poster cards – a dark navy
 * "player" style with a 16:9 thumbnail and a cyan play button for a quick preview.
 */
export function VideoCard({ video, verdicts, footer }: { video: VideoOverview; verdicts?: Review[]; footer?: React.ReactNode }) {
  const duration = video.current_duration_seconds != null ? formatDuration(video.current_duration_seconds) : null;
  return (
    <div className="group flex flex-col overflow-hidden rounded-2xl bg-navy-900 shadow-card ring-1 ring-navy-800 transition hover:-translate-y-0.5 hover:shadow-lift">
      <div className="relative">
        <VideoPreview
          videoId={video.id}
          versionId={video.current_version_id}
          title={video.title}
          status={video.status}
          duration={duration}
          meta={`${video.code} · ${video.designer_name} · ${formatDate(video.created_at)} · ${formatBytes(video.current_size_bytes)}`}
        />
        <div className="pointer-events-none absolute left-2 top-2">
          <StatusBadge status={video.status} className="bg-white/95 shadow-sm" />
        </div>
        {video.current_version > 1 && (
          <span className="pointer-events-none absolute right-2 top-2 rounded-full bg-navy-950/85 px-2 py-0.5 text-[11px] font-medium text-white">v{video.current_version}</span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-3 text-white">
        <Link href={`/videos/${video.id}`} className="line-clamp-2 text-sm font-semibold leading-snug text-white hover:text-brand-400">
          {video.title}
        </Link>
        <p className="truncate text-xs text-navy-200" title={`${video.code} · ${PLATFORM_LABELS[video.platform]}`}>
          {video.designer_name} · {formatDate(video.created_at)}
          {duration ? (
            <>
              {' · '}
              <Clock className="mb-0.5 inline h-3 w-3" /> {duration}
            </>
          ) : null}
        </p>
        {verdicts?.length ? (
          <span className="flex flex-wrap items-center gap-1">
            {verdicts.map((r) => (
              <span key={r.id} className="inline-flex items-center gap-1 text-[10px] font-medium text-navy-200" title={r.reason || undefined}>
                {r.reviewer_role === 'graphics_reviewer' ? 'Design' : 'Social'}
                <VerdictBadge verdict={r.verdict} />
              </span>
            ))}
          </span>
        ) : (
          <span className="text-[11px] text-navy-300">Not reviewed yet</span>
        )}
        <div className="mt-auto flex items-center justify-between border-t border-white/10 pt-2">
          <span className="inline-flex items-center gap-1 text-xs text-navy-200" title="Comments">
            <MessageSquare className="h-3.5 w-3.5" /> {video.comment_count}
          </span>
          <div className="flex items-center gap-0.5">
            <DownloadButton
              url={`/api/videos/${video.id}/download`}
              mode="stream"
              label={`Download original (v${video.current_version})`}
              variant="ghost"
              iconOnly
              className="p-1.5 text-navy-100 hover:bg-white/10 hover:text-white"
            />
            <Link href={`/videos/${video.id}`} className="btn p-1.5 text-navy-100 hover:bg-white/10 hover:text-white" title="View details" aria-label={`View details of ${video.title}`}>
              <ArrowUpRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
        {/* Action footers (Select / Remove / Publish) use light-theme buttons, so give them a light surface. */}
        {footer && <div className="mt-1 rounded-lg bg-white p-2 text-navy-950 [&>div]:pt-0">{footer}</div>}
      </div>
    </div>
  );
}

export function VideoGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">{children}</div>;
}

/** Compact row for the list view. */
export function VideoRow({ video, verdicts }: { video: VideoOverview; verdicts?: Review[] }) {
  return (
    <li className="flex items-center gap-4 p-3">
      <Link href={`/videos/${video.id}`} className="relative block aspect-video w-32 shrink-0 overflow-hidden rounded-lg bg-navy-950 sm:w-40">
        <VideoThumb videoId={video.id} versionId={video.current_version_id} title={video.title} />
        {video.current_duration_seconds != null && (
          <span className="absolute bottom-1 right-1 rounded bg-navy-950/85 px-1 text-[10px] tabular-nums text-white">
            {formatDuration(video.current_duration_seconds)}
          </span>
        )}
      </Link>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/videos/${video.id}`} className="truncate font-semibold text-navy-950 hover:text-brand-700">{video.title}</Link>
          <StatusBadge status={video.status} />
        </div>
        <p className="mt-0.5 truncate text-xs text-slate-500">
          <span className="font-mono">{video.code}</span> · {PLATFORM_LABELS[video.platform]}
          {video.campaign ? ` · ${video.campaign}` : ''} · {video.designer_name} · {formatDate(video.created_at)}
        </p>
        <p className="mt-0.5 truncate text-xs text-slate-400">
          {video.current_file_name} · {formatBytes(video.current_size_bytes)} · v{video.current_version}
        </p>
      </div>
      <div className="hidden items-center gap-1 md:flex">
        {(verdicts ?? []).map((r) => (
          <VerdictBadge key={r.id} verdict={r.verdict} />
        ))}
      </div>
      <span className="hidden items-center gap-1 text-xs text-slate-500 sm:inline-flex">
        <MessageSquare className="h-3.5 w-3.5" /> {video.comment_count}
      </span>
      <DownloadButton url={`/api/videos/${video.id}/download`} mode="stream" label="Download original" variant="ghost" iconOnly />
    </li>
  );
}
