'use client';
import { useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Play, ZoomIn } from 'lucide-react';
import { Modal } from './Modal';
import { DownloadButton } from './DownloadButton';
import { StatusBadge } from './ui';
import { VideoThumb } from './VideoThumb';
import type { PosterStatus } from '@/lib/types';

/** Poster image that opens a large preview (lightbox) when clicked. */
export function PosterPreview({
  posterId,
  versionId,
  title,
  status,
  meta,
}: {
  posterId: string;
  versionId: string | null;
  title: string;
  status: PosterStatus;
  meta: string;
}) {
  const [open, setOpen] = useState(false);
  const src = `/api/posters/${posterId}/image${versionId ? `?v=${versionId}` : ''}`;
  // Grid uses a small Drive thumbnail; the lightbox below loads the full original.
  const thumb = `/api/posters/${posterId}/thumb${versionId ? `?v=${versionId}` : ''}`;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group/img relative block aspect-[4/5] w-full overflow-hidden bg-slate-100"
        aria-label={`Preview ${title}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={thumb} alt={title} loading="lazy" decoding="async" className="h-full w-full object-cover transition duration-300 group-hover/img:scale-[1.03]" />
        <span className="absolute inset-0 flex items-center justify-center bg-navy-950/0 opacity-0 transition group-hover/img:bg-navy-950/30 group-hover/img:opacity-100">
          <span className="flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1.5 text-xs font-semibold text-navy-900 shadow">
            <ZoomIn className="h-3.5 w-3.5" /> Preview
          </span>
        </span>
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={title} size="lg">
        <div className="bg-slate-100">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt={title} className="mx-auto max-h-[70vh] w-auto object-contain" />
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
