'use client';
import { useState } from 'react';
import { Download, Layers } from 'lucide-react';
import { Modal } from '@/components/Modal';
import { DownloadButton } from '@/components/DownloadButton';
import { toast } from '@/components/Toaster';

export interface SlideInfo {
  slide_number: number;
  file_name: string;
}

/**
 * All slides of a carousel post, in order. Every slide can be previewed large and
 * downloaded at original quality. Slides are loaded lazily, so a 10-slide post
 * doesn't fetch every image up front.
 */
export function SlideViewer({ posterId, versionId, slides, title }: { posterId: string; versionId: string; slides: SlideInfo[]; title: string }) {
  const [open, setOpen] = useState<number | null>(null);
  const [downloading, setDownloading] = useState(false);
  const src = (n: number) => `/api/posters/${posterId}/image?v=${versionId}&slide=${n}`;
  const current = open ? slides.find((s) => s.slide_number === open) : null;

  async function downloadAll() {
    setDownloading(true);
    let ok = 0;
    for (const s of slides) {
      // One request per slide, spaced out so browsers allow each download.
      const a = document.createElement('a');
      a.href = `/api/posters/${posterId}/download?v=${versionId}&slide=${s.slide_number}`;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
      ok++;
      await new Promise((r) => setTimeout(r, 700));
    }
    setDownloading(false);
    toast(`Started ${ok} slide download${ok === 1 ? '' : 's'} for ${title}. If your browser asks, allow multiple downloads.`, 'info');
  }

  return (
    <section className="card p-4" aria-labelledby="slides-heading">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 id="slides-heading" className="flex items-center gap-2 font-semibold text-navy-950">
          <Layers className="h-4 w-4 text-brand-600" /> Carousel slides <span className="text-slate-400">({slides.length})</span>
        </h3>
        <button className="btn-secondary px-3 py-1.5 text-xs" onClick={downloadAll} disabled={downloading}>
          <Download className="h-3.5 w-3.5" /> {downloading ? 'Starting downloads…' : 'Download all slides'}
        </button>
      </div>
      <ol className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-3 xl:grid-cols-4">
        {slides.map((s) => (
          <li key={s.slide_number}>
            <button type="button" onClick={() => setOpen(s.slide_number)} className="group relative block w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100" aria-label={`View slide ${s.slide_number}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/posters/${posterId}/thumb?v=${versionId}&slide=${s.slide_number}`} alt={`Slide ${s.slide_number}`} loading="lazy" decoding="async" className="aspect-[4/5] w-full object-cover transition group-hover:opacity-90" />
              <span className="absolute left-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-navy-900 text-[11px] font-semibold text-white">{s.slide_number}</span>
            </button>
          </li>
        ))}
      </ol>

      <Modal open={current !== null} onClose={() => setOpen(null)} title={current ? `${title} · slide ${current.slide_number} of ${slides.length}` : title} size="lg">
        {current && (
          <>
            <div className="bg-slate-100">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src(current.slide_number)} alt={`Slide ${current.slide_number}`} className="mx-auto max-h-[70vh] w-auto object-contain" />
            </div>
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
