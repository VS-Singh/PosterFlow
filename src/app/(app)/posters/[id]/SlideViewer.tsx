'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Layers } from 'lucide-react';
import { Modal } from '@/components/Modal';
import { DownloadButton } from '@/components/DownloadButton';
import { toast } from '@/components/Toaster';
import { Spinner } from '@/components/ui';
import { ProgressiveImage } from '@/components/ProgressiveImage';
import { posterCardUrl, posterOriginalUrl, posterPreviewUrl, prefetchImage } from '@/lib/poster-images';
import { buildZip, safeFilePart } from '@/lib/zip';

export interface SlideInfo {
  slide_number: number;
  file_name: string;
}

const EXT_BY_MIME: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

/**
 * All slides of a carousel post, in order. Every slide can be previewed large and
 * downloaded at original quality. Slides are loaded lazily, so a 10-slide post
 * doesn't fetch every image up front.
 */
export function SlideViewer({
  posterId,
  versionId,
  versionNumber,
  slides,
  title,
  campaign,
  code,
}: {
  posterId: string;
  versionId: string;
  versionNumber: number;
  slides: SlideInfo[];
  title: string;
  campaign?: string;
  code?: string;
}) {
  const [open, setOpenState] = useState<number | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number; bytes: number } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const current = open ? slides.find((s) => s.slide_number === open) : null;
  const ordered = [...slides].sort((a, b) => a.slide_number - b.slide_number);
  const at = (n: number) => ({ versionId, slide: n });

  // Opening a slide shows its (already loaded) strip thumbnail at once, fades in a ~1600 px
  // preview, and prefetches the neighbouring slides so Previous / Next feel immediate.
  const setOpen = useCallback(
    (n: number | null) => {
      setOpenState(n);
      if (n) for (const m of [n, n + 1, n - 1]) if (slides.some((s) => s.slide_number === m)) prefetchImage(posterPreviewUrl(posterId, at(m)));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [posterId, versionId, slides],
  );
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' && open < slides.length) setOpen(open + 1);
      if (e.key === 'ArrowLeft' && open > 1) setOpen(open - 1);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, slides.length, setOpen]);

  /**
   * Fetches every slide's ORIGINAL file (in slide order) through the signed-in
   * download route, then saves them as one ZIP. Files are stored unmodified.
   * One file download means browsers can't cancel or block individual slides.
   */
  async function downloadAll() {
    const base = safeFilePart(campaign || '', safeFilePart(title));
    const ctrl = new AbortController();
    abort.current = ctrl;
    setProgress({ done: 0, total: ordered.length, bytes: 0 });
    const entries = [];
    let bytes = 0;
    try {
      for (const s of ordered) {
        const res = await fetch(`/api/posters/${posterId}/download?v=${versionId}&slide=${s.slide_number}&bulk=1`, { signal: ctrl.signal, cache: 'no-store' });
        if (!res.ok) {
          const msg = await res.json().then((b) => b.error as string).catch(() => `HTTP ${res.status}`);
          throw new Error(`Slide ${s.slide_number}: ${msg}`);
        }
        const data = new Uint8Array(await res.arrayBuffer());
        if (!data.length) throw new Error(`Slide ${s.slide_number} came back empty.`);
        const type = (res.headers.get('content-type') || '').split(';')[0];
        const ext = EXT_BY_MIME[type] || s.file_name.split('.').pop()?.toLowerCase() || 'png';
        entries.push({ name: `${base}_Slide_${String(s.slide_number).padStart(2, '0')}.${ext}`, data });
        bytes += data.length;
        setProgress({ done: entries.length, total: ordered.length, bytes });
      }
      const blob = new Blob(buildZip(entries) as BlobPart[], { type: 'application/zip' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${base}${code ? `_${code}` : ''}_v${versionNumber}_All_Slides.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      toast(`Downloaded all ${entries.length} slides as one ZIP (${(bytes / 1048576).toFixed(1)} MB).`);
    } catch (e) {
      if ((e as Error).name === 'AbortError') toast('Download cancelled.', 'info');
      else toast(`Couldn't download all slides. ${(e as Error).message}`, 'error');
    } finally {
      abort.current = null;
      setProgress(null);
    }
  }

  const pct = progress ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <section className="card p-4" aria-labelledby="slides-heading">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 id="slides-heading" className="flex items-center gap-2 font-semibold text-navy-950">
          <Layers className="h-4 w-4 text-brand-600" /> Carousel slides <span className="text-slate-400">({slides.length})</span>
        </h3>
        {progress ? (
          <button className="btn-secondary px-3 py-1.5 text-xs" onClick={() => abort.current?.abort()}>
            <Spinner className="h-3.5 w-3.5" /> Slide {Math.min(progress.done + 1, progress.total)} of {progress.total}… Cancel
          </button>
        ) : (
          <button className="btn-secondary px-3 py-1.5 text-xs" onClick={downloadAll} disabled={ordered.length === 0}>
            <Download className="h-3.5 w-3.5" /> Download all slides (.zip)
          </button>
        )}
      </div>
      {progress && (
        <div className="mb-3" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Preparing ZIP of all slides">
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {progress.done} of {progress.total} slides · {(progress.bytes / 1048576).toFixed(1)} MB at original quality
          </p>
        </div>
      )}
      <ol className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-3 xl:grid-cols-4">
        {ordered.map((s) => (
          <li key={s.slide_number}>
            <button type="button" onClick={() => setOpen(s.slide_number)} onPointerEnter={() => prefetchImage(posterPreviewUrl(posterId, at(s.slide_number)))} className="group relative block w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100" aria-label={`View slide ${s.slide_number}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={posterCardUrl(posterId, at(s.slide_number))} alt={`Slide ${s.slide_number}`} loading="lazy" decoding="async" className="aspect-[4/5] w-full object-cover transition group-hover:opacity-90" />
              <span className="absolute left-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-navy-900 text-[11px] font-semibold text-white">{s.slide_number}</span>
            </button>
          </li>
        ))}
      </ol>

      <Modal open={current !== null} onClose={() => setOpen(null)} title={current ? `${title} · slide ${current.slide_number} of ${slides.length}` : title} size="lg">
        {current && (
          <>
            <ProgressiveImage
              low={posterCardUrl(posterId, at(current.slide_number))}
              high={posterPreviewUrl(posterId, at(current.slide_number))}
              fallback={posterOriginalUrl(posterId, at(current.slide_number))}
              alt={`Slide ${current.slide_number}`}
              className="h-[62vh] w-full bg-slate-100 sm:h-[70vh]"
            />
            <div className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="flex gap-2">
                <button className="btn-secondary px-3 py-1.5 text-xs" disabled={current.slide_number === 1} onClick={() => setOpen(current.slide_number - 1)}>
                  ← Previous
                </button>
                <button className="btn-secondary px-3 py-1.5 text-xs" disabled={current.slide_number === slides.length} onClick={() => setOpen(current.slide_number + 1)}>
                  Next →
                </button>
              </div>
              <DownloadButton url={`/api/posters/${posterId}/download?v=${versionId}&slide=${current.slide_number}`} label={`Download slide ${current.slide_number}`} />
            </div>
          </>
        )}
      </Modal>
    </section>
  );
}
