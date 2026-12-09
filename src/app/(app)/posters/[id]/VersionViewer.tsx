'use client';
import { useState } from 'react';
import { ExternalLink, Maximize2, X } from 'lucide-react';
import { cx } from '@/components/ui';
import { DownloadButton } from '@/components/DownloadButton';
import { formatDate } from '@/lib/time';
import { ProgressiveImage } from '@/components/ProgressiveImage';
import { posterCardUrl, posterOriginalUrl, posterPreviewUrl } from '@/lib/poster-images';
import type { PosterVersion } from '@/lib/types';

export function VersionViewer({ posterId, versions, title }: { posterId: string; versions: PosterVersion[]; title: string }) {
  const sorted = [...versions].sort((a, b) => b.version_number - a.version_number);
  const [selected, setSelected] = useState(sorted[0]?.id);
  const [zoom, setZoom] = useState(false);
  const v = sorted.find((x) => x.id === selected) ?? sorted[0];
  if (!v) return <div className="card aspect-[4/5] bg-gray-100" />;
  // Card thumbnail at once (cached by the gallery) → ~1600 px preview; the original only in the full-size view.
  const card = posterCardUrl(posterId, { versionId: v.id });
  const preview = posterPreviewUrl(posterId, { versionId: v.id });
  const original = posterOriginalUrl(posterId, { versionId: v.id });
  const ratio = v.width && v.height ? v.width / v.height : 4 / 5;

  return (
    <div className="space-y-3">
      <div className="card relative overflow-hidden bg-gray-100">
        <ProgressiveImage low={card} high={preview} fallback={original} alt={`${title} – version ${v.version_number}`} className="max-h-[75vh] w-full" style={{ aspectRatio: ratio }} />
        <div className="absolute right-3 top-3 flex gap-2">
          <button className="btn-secondary bg-white/90 p-2" onClick={() => setZoom(true)} aria-label="View full size">
            <Maximize2 className="h-4 w-4" />
          </button>
          {v.drive_web_view_link && (
            <a className="btn-secondary bg-white/90 px-2.5 py-2 text-xs" href={v.drive_web_view_link} target="_blank" rel="noreferrer">
              <ExternalLink className="h-4 w-4" /> Open in Drive
            </a>
          )}
        </div>
        <span className="absolute left-3 top-3 rounded-full bg-gray-900/85 px-2.5 py-1 text-xs font-medium text-white">
          Version {v.version_number}
          {v.version_number === sorted[0].version_number ? ' · current' : ''}
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
        <span>
          {v.file_name} · {(v.size_bytes / 1048576).toFixed(2)} MB{v.width && v.height ? ` · ${v.width}×${v.height}px` : ''}
        </span>
        <span>Uploaded {formatDate(v.created_at, true)}</span>
      </div>
      {v.drive_file_id && (
        <DownloadButton
          url={`/api/posters/${posterId}/download?v=${v.id}`}
          label={`Download original · v${v.version_number}${v.version_number === sorted[0].version_number ? ' (current)' : ''}`}
          variant={v.version_number === sorted[0].version_number ? 'primary' : 'secondary'}
          className="w-full sm:w-auto"
        />
      )}
      {v.notes && <p className="rounded-lg bg-gray-100 px-3 py-2 text-sm text-gray-700"><strong>Revision notes:</strong> {v.notes}</p>}

      {sorted.length > 1 && (
        <div>
          <p className="label">Revision history</p>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {sorted.map((x) => (
              <button
                key={x.id}
                onClick={() => setSelected(x.id)}
                className={cx(
                  'relative w-20 shrink-0 overflow-hidden rounded-lg border-2 transition',
                  x.id === v.id ? 'border-gray-900' : 'border-transparent opacity-70 hover:opacity-100',
                )}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={posterCardUrl(posterId, { versionId: x.id })} alt={`Version ${x.version_number}`} className="aspect-[4/5] w-full object-cover" loading="lazy" />
                <span className="absolute bottom-1 left-1 rounded bg-gray-900/80 px-1 text-[10px] font-medium text-white">v{x.version_number}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {zoom && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-950/90 p-4" onClick={() => setZoom(false)}>
          <button className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
          {/* Full size: the preview at once, the original (full resolution) loads in the background. */}
          <ProgressiveImage low={preview} high={original} alt={title} className="h-full w-full" />
        </div>
      )}
    </div>
  );
}
