'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, ChevronLeft, ChevronRight, Layers, Play, ZoomIn } from 'lucide-react';
import { Modal } from './Modal';
import { DownloadButton } from './DownloadButton';
import { StatusBadge, cx } from './ui';
import { ProgressiveImage } from './ProgressiveImage';
import { posterCardUrl, posterOriginalUrl, posterPreviewUrl, prefetchImage } from '@/lib/poster-images';
import { VideoThumb } from './VideoThumb';
import type { PosterStatus } from '@/lib/types';

/**
 * Poster image that opens a large preview (lightbox) when clicked, without leaving the page.
 * Opening is instant: the card's thumbnail (already loaded) is shown at once and a ~1600 px
 * preview fades in over it; the full original is only fetched for downloads. The preview is
 * prefetched as soon as the pointer moves over (or a finger touches) the card.
 * Carousels show slide 1 first, with Previous / Next (and arrow keys); neighbouring slides
 * are prefetched so moving between them is immediate.
 */
export function PosterPreview({
  posterId,
  versionId,
  title,
  status,
  meta,
  slides = 0,
}: {
  posterId: string;
  versionId: string | null;
  title: string;
  status: PosterStatus;
  meta: string;
  /** Number of carousel slides (0/undefined = single image). */
  slides?: number;
}) {
  const [open, setOpen] = useState(false);
  const [slide, setSlide] = useState(1);
  const count = Math.max(1, slides);
  // Slide 1 is the version's own file, so it reuses exactly the card's URLs (and caches).
  const at = (n: number) => ({ versionId, slide: n > 1 ? n : null });
  const thumb = posterCardUrl(posterId, at(1));
  const prefetchAround = useCallback(
    (n: number) => {
      for (const m of [n, n + 1, n - 1]) if (m >= 1 && m <= count) prefetchImage(posterPreviewUrl(posterId, at(m)));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [posterId, versionId, count],
  );
  const go = useCallback(
    (n: number) => {
      if (n < 1 || n > count) return;
      setSlide(n);
      prefetchAround(n);
    },
    [count, prefetchAround],
  );

  useEffect(() => {
    if (!open || count < 2) return;
    // Small slide thumbnails for every slide (cheap, cached), then the large neighbours.
    for (let n = 2; n <= count; n++) prefetchImage(posterCardUrl(posterId, at(n)));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') go(slide + 1);
      if (e.key === 'ArrowLeft') go(slide - 1);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, count, slide, go, posterId]);

  const intent = () => prefetchImage(posterPreviewUrl(posterId, at(1)));
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setSlide(1);
          setOpen(true);
          prefetchAround(1);
        }}
        onPointerEnter={intent}
        onFocus={intent}
        onTouchStart={intent}
        className="group/img relative block aspect-[4/5] w-full overflow-hidden bg-slate-100"
        aria-label={`Preview ${title}${count > 1 ? ` (${count} slides)` : ''}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={thumb} alt={title} loading="lazy" decoding="async" className="h-full w-full object-cover transition duration-300 group-hover/img:scale-[1.03]" />
        <span className="absolute inset-0 flex items-center justify-center bg-navy-950/0 opacity-0 transition group-hover/img:bg-navy-950/30 group-hover/img:opacity-100">
          <span className="flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1.5 text-xs font-semibold text-navy-900 shadow">
            <ZoomIn className="h-3.5 w-3.5" /> Preview
          </span>
        </span>
      </button>
      {count > 1 && (
        <span className="pointer-events-none absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full bg-navy-900/85 px-2 py-0.5 text-[11px] font-medium text-white">
          <Layers className="h-3 w-3" /> {count}
        </span>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title={count > 1 ? `${title} · slide ${slide} of ${count}` : title} size="lg">
        <div className="relative bg-slate-100">
          <ProgressiveImage
            low={posterCardUrl(posterId, at(slide))}
            high={posterPreviewUrl(posterId, at(slide))}
            fallback={posterOriginalUrl(posterId, at(slide))}
            alt={count > 1 ? `${title} – slide ${slide}` : title}
            className="h-[62vh] w-full sm:h-[70vh]"
          />
          {count > 1 && (
            <>
              <button type="button" onClick={() => go(slide - 1)} disabled={slide === 1} className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-2 shadow disabled:opacity-30" aria-label="Previous slide">
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button type="button" onClick={() => go(slide + 1)} disabled={slide === count} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-2 shadow disabled:opacity-30" aria-label="Next slide">
                <ChevronRight className="h-5 w-5" />
              </button>
              <div className="absolute bottom-2 left-1/2 flex -translate-x-1/2 gap-1.5 rounded-full bg-navy-950/60 px-2 py-1">
                {Array.from({ length: count }, (_, i) => (
                  <button key={i} type="button" onClick={() => go(i + 1)} aria-label={`Slide ${i + 1}`} className={cx('h-1.5 w-1.5 rounded-full', i + 1 === slide ? 'bg-white' : 'bg-white/45')} />
                ))}
              </div>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="min-w-0">
            <StatusBadge status={status} />
            <p className="mt-1 truncate text-xs text-slate-500">{meta}</p>
          </div>
          <div className="flex gap-2">
            <DownloadButton url={`/api/posters/${posterId}/download${versionId ? `?v=${versionId}` : ''}`} label="Download original" />
            <Link href={`/posters/${posterId}`} className="btn-primary">
              View details <ArrowUpRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </Modal>
    </>
  );
}

/** Video thumbnail with a play button that opens an in-place player. */
export function VideoPreview({
  videoId,
  versionId,
  title,
  status,
  meta,
  duration,
}: {
  videoId: string;
  versionId: string | null;
  title: string;
  status: PosterStatus;
  meta: string;
  duration?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const q = versionId ? `?v=${versionId}` : '';
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group/vid relative block aspect-video w-full overflow-hidden bg-navy-950"
        aria-label={`Play ${title}`}
      >
        <VideoThumb videoId={videoId} versionId={versionId} title={title} />
        <span className="absolute inset-0 bg-gradient-to-t from-navy-950/70 via-transparent to-transparent" />
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-brand-500 text-navy-950 shadow-lg ring-4 ring-brand-500/25 transition group-hover/vid:scale-110">
            <Play className="ml-1 h-6 w-6 fill-current" />
          </span>
        </span>
        {duration && (
          <span className="absolute bottom-2 right-2 rounded-md bg-navy-950/85 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-white">{duration}</span>
        )}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={title} size="xl" dark>
        <video src={`/api/videos/${videoId}/stream${q}`} controls autoPlay playsInline preload="metadata" className="max-h-[70vh] w-full bg-black" />
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="min-w-0">
            <StatusBadge status={status} />
            <p className="mt-1 truncate text-xs text-navy-200">{meta}</p>
          </div>
          <div className="flex gap-2">
            <DownloadButton url={`/api/videos/${videoId}/download${q}`} mode="stream" label="Download original" />
            <Link href={`/videos/${videoId}`} className="btn-accent">
              View details <ArrowUpRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </Modal>
    </>
  );
}
