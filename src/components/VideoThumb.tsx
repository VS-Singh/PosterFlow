'use client';
import { useState } from 'react';
import { Film } from 'lucide-react';

/**
 * Shows Google Drive's generated thumbnail; if Drive hasn't produced one yet,
 * falls back to the first frame of the video (metadata-only preload via the
 * authenticated, range-enabled stream route).
 */
export function VideoThumb({ videoId, versionId, title }: { videoId: string; versionId?: string | null; title: string }) {
  const q = versionId ? `?v=${versionId}` : '';
  const [mode, setMode] = useState<'thumb' | 'frame' | 'none'>('thumb');

  if (mode === 'thumb') {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={`/api/videos/${videoId}/thumbnail${q}`}
        alt={title}
        loading="lazy"
        className="h-full w-full object-cover"
        onError={() => setMode('frame')}
      />
    );
  }
  if (mode === 'frame') {
    return (
      <video
        src={`/api/videos/${videoId}/stream${q}#t=0.5`}
        preload="metadata"
        muted
        playsInline
        className="h-full w-full object-cover"
        onError={() => setMode('none')}
        aria-label={title}
      />
    );
  }
  return (
    <div className="flex h-full w-full items-center justify-center bg-gray-100 text-gray-300">
      <Film className="h-10 w-10" />
    </div>
  );
}
