'use client';
import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { cx } from '@/components/ui';
import { DownloadButton } from '@/components/DownloadButton';
import { formatDate } from '@/lib/time';
import { formatBytes, formatDuration, type VideoVersion } from '@/lib/types';

export function VideoPlayer({ videoId, versions, title }: { videoId: string; versions: VideoVersion[]; title: string }) {
  const sorted = [...versions].sort((a, b) => b.version_number - a.version_number);
  const [selected, setSelected] = useState(sorted[0]?.id);
  const [failed, setFailed] = useState<string | null>(null);
  const v = sorted.find((x) => x.id === selected) ?? sorted[0];
  if (!v) return <div className="card aspect-video bg-gray-100" />;
  const isCurrent = v.version_number === sorted[0].version_number;

  return (
    <div className="space-y-3">
      <div className="card relative overflow-hidden bg-gray-950">
        <video
          key={v.id}
          src={`/api/videos/${videoId}/stream?v=${v.id}`}
          controls
          preload="metadata"
          playsInline
          className="mx-auto max-h-[70vh] w-full bg-black"
          onError={() => setFailed(v.id)}
          aria-label={`${title} – version ${v.version_number}`}
        />
        <span className="absolute left-3 top-3 rounded-full bg-gray-900/85 px-2.5 py-1 text-xs font-medium text-white">
          Version {v.version_number}
          {isCurrent ? ' · current' : ''}
        </span>
      </div>
      {failed === v.id && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          This browser can’t play this file inline (some MOV codecs aren’t supported by every browser). Download the original to view it.
        </p>
      )}

      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-gray-500 sm:grid-cols-4">
        <div><dt className="text-gray-400">File</dt><dd className="truncate text-gray-700" title={v.file_name}>{v.file_name}</dd></div>
        <div><dt className="text-gray-400">Size</dt><dd className="text-gray-700">{formatBytes(v.size_bytes)}</dd></div>
        <div><dt className="text-gray-400">Duration</dt><dd className="text-gray-700">{formatDuration(v.duration_seconds)}{v.width && v.height ? ` · ${v.width}×${v.height}` : ''}</dd></div>
        <div><dt className="text-gray-400">Uploaded</dt><dd className="text-gray-700">{formatDate(v.created_at, true)}</dd></div>
      </dl>
      {v.notes && <p className="rounded-lg bg-gray-100 px-3 py-2 text-sm text-gray-700"><strong>Revision notes:</strong> {v.notes}</p>}

      <div className="flex flex-wrap gap-2">
        <DownloadButton
          url={`/api/videos/${videoId}/download?v=${v.id}`}
          mode="stream"
          label={`Download original · v${v.version_number}${isCurrent ? ' (current)' : ''}`}
          variant={isCurrent ? 'primary' : 'secondary'}
        />
        {v.drive_web_view_link && (
          <a className="btn-secondary" href={v.drive_web_view_link} target="_blank" rel="noreferrer">
            <ExternalLink className="h-4 w-4" /> Open in Drive
          </a>
        )}
      </div>

      {sorted.length > 1 && (
        <div>
          <p className="label">Revision history</p>
          <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
            {sorted.map((x) => (
              <li key={x.id} className={cx('flex items-center gap-3 px-3 py-2 text-sm', x.id === v.id && 'bg-gray-50')}>
                <button className="flex-1 text-left" onClick={() => setSelected(x.id)}>
                  <span className="font-medium">v{x.version_number}</span>
                  <span className="ml-2 text-xs text-gray-500">
                    {formatDate(x.created_at, true)} · {formatBytes(x.size_bytes)} · {formatDuration(x.duration_seconds)}
                  </span>
                  {x.id === v.id && <span className="ml-2 text-xs font-medium text-gray-900">(playing)</span>}
                </button>
                <DownloadButton url={`/api/videos/${videoId}/download?v=${x.id}`} mode="stream" label={`Download v${x.version_number}`} variant="ghost" iconOnly />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
