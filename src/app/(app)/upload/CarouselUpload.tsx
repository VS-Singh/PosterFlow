'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, GripVertical, ImagePlus, Layers, Trash2, UploadCloud } from 'lucide-react';
import { Alert, Spinner, cx } from '@/components/ui';
import { toast } from '@/components/Toaster';
import { readImageSize } from '@/lib/api-client';
import { UploadCancelled, uploadToSession } from '@/lib/video-upload-client';
import { MAX_FILE_BYTES, PLATFORMS, type Platform } from '@/lib/types';
import { detectFileImageMime, type ImageMime } from '@/lib/file-type';

const MAX = 10;
const MIN = 2;

interface Slide {
  key: string;
  file: File;
  preview: string;
  /** Real image type, read from the file's first bytes (not its name). */
  mime: ImageMime;
}

/**
 * One social-media post made of several ordered images (carousel).
 * Slides are shown numbered; drag a slide, or use the arrows, to reorder.
 * The order you see here is the order saved and shown to reviewers.
 */
export function CarouselUpload({ remaining, campaigns }: { remaining: number; campaigns: string[] }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [slides, setSlides] = useState<Slide[]>([]);
  const [title, setTitle] = useState('');
  const [campaign, setCampaign] = useState('');
  const [platform, setPlatform] = useState<Platform>('instagram');
  const [caption, setCaption] = useState('');
  const [hashtags, setHashtags] = useState('');
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Free preview URLs when the component unmounts.
  useEffect(() => () => slides.forEach((s) => URL.revokeObjectURL(s.preview)), [slides]);

  const room = Math.min(MAX, remaining) - slides.length;

  async function addFiles(list: FileList | File[]) {
    setError(null);
    const next: Slide[] = [];
    const problems: string[] = [];
    for (const f of Array.from(list)) {
      // Each slide is checked on its own, by its contents: a JPEG saved as “.PNG” is still a valid JPEG slide.
      const mime = await detectFileImageMime(f);
      if (!mime) {
        problems.push(`“${f.name}” is not a PNG, JPG/JPEG or WEBP image.`);
        continue;
      }
      if (f.size > MAX_FILE_BYTES) {
        problems.push(`“${f.name}” is larger than ${MAX_FILE_BYTES / 1048576} MB.`);
        continue;
      }
      if (next.length >= room) {
        problems.push(`Only ${MAX} slides fit in one post, and you have ${remaining} uploads left today.`);
        break;
      }
      next.push({ key: `${f.name}-${f.size}-${Math.random().toString(36).slice(2)}`, file: f, preview: URL.createObjectURL(f), mime });
    }
    if (problems.length) setError(problems.join(' '));
    if (next.length) setSlides((prev) => [...prev, ...next]);
  }

  function move(from: number, to: number) {
    if (to < 0 || to >= slides.length || from === to) return;
    setSlides((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(from, 1);
      copy.splice(to, 0, item);
      return copy;
    });
  }

  function remove(index: number) {
    setSlides((prev) => {
      URL.revokeObjectURL(prev[index].preview);
      return prev.filter((_, i) => i !== index);
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!title.trim()) return setError('Please add a post title.');
    if (slides.length < MIN) return setError(`A carousel needs at least ${MIN} images. For a single image, use “Single poster” above.`);
    setBusy(true);
    setProgress(1);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let uploadIds: string[] = [];
    try {
      // 1. Open one upload session per slide (small request; works on Vercel).
      const start = await fetch('/api/posters/carousel/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          platform,
          campaign: campaign.trim(),
          caption: caption.trim(),
          hashtags: hashtags.trim(),
          slides: slides.map((s) => ({ fileName: s.file.name, size: s.file.size, mimeType: s.mime })),
        }),
        signal: ctrl.signal,
      });
      const startData = await start.json().catch(() => ({}));
      if (!start.ok) throw new Error(startData.error || `Could not start the carousel upload (${start.status}).`);
      uploadIds = startData.uploadIds as string[];
      const groupId = startData.groupId as string;

      // 2. Send each slide in 4 MB chunks, in order. Progress covers all slides together.
      const total = slides.reduce((sum, s) => sum + s.file.size, 0);
      let doneBytes = 0;
      for (let i = 0; i < slides.length; i++) {
        const base = doneBytes;
        await uploadToSession(
          uploadIds[i],
          slides[i].file,
          (f) => setProgress(Math.max(1, Math.round(((base + f * slides[i].file.size) / total) * 95))),
          ctrl.signal,
        );
        doneBytes += slides[i].file.size;
      }

      // 3. Create the single post from the finished slides.
      const size = await readImageSize(slides[0].file);
      const fin = await fetch('/api/posters/carousel/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ groupId, width: size?.width, height: size?.height }),
        signal: ctrl.signal,
      });
      const finData = await fin.json().catch(() => ({}));
      if (!fin.ok) throw new Error(finData.error || `Could not finish the carousel (${fin.status}).`);
      setProgress(100);
      toast(`${finData.code} uploaded as one post with ${finData.slides} slides.`);
      slides.forEach((s) => URL.revokeObjectURL(s.preview));
      setSlides([]);
      setTitle('');
      setCaption('');
      setHashtags('');
      router.refresh();
    } catch (err) {
      // Nothing was saved as a post: remove the unfinished slide sessions and their temporary
      // Drive folder (also after an error, so a failed attempt leaves nothing behind).
      await Promise.all(uploadIds.map((id) => fetch(`/api/videos/uploads/${id}`, { method: 'DELETE' }).catch(() => undefined)));
      if (err instanceof UploadCancelled || ctrl.signal.aborted) {
        toast('Carousel upload cancelled. Nothing was saved.', 'info');
      } else {
        setError((err as Error).message);
      }
    } finally {
      abortRef.current = null;
      setBusy(false);
      setProgress(0);
    }
  }

  return (
    <form onSubmit={submit} className="card space-y-5 p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-navy-900 text-brand-500">
          <Layers className="h-5 w-5" />
        </span>
        <div>
          <h2 className="font-semibold text-navy-950">Carousel post</h2>
          <p className="text-sm text-slate-500">
            Several slides that belong to one post. They are reviewed together and approved as one submission.
          </p>
        </div>
      </div>

      {error && <Alert>{error}</Alert>}

      <div className="grid gap-3 md:grid-cols-2">
        <div className="md:col-span-2">
          <label className="label" htmlFor="c-title">Post title *</label>
          <input id="c-title" className="input" value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} disabled={busy} required />
        </div>
        <div>
          <label className="label" htmlFor="c-campaign">Campaign / project</label>
          <input id="c-campaign" className="input" list="carousel-campaigns" value={campaign} onChange={(e) => setCampaign(e.target.value)} disabled={busy} placeholder="e.g. Festive 2026" />
          <datalist id="carousel-campaigns">
            {campaigns.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </div>
        <div>
          <label className="label" htmlFor="c-platform">Platform *</label>
          <select id="c-platform" className="input" value={platform} onChange={(e) => setPlatform(e.target.value as Platform)} disabled={busy}>
            {PLATFORMS.map((p) => (
              <option key={p.value} value={p.value}>{p.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="c-caption">Caption</label>
          <textarea id="c-caption" className="input min-h-[70px]" value={caption} onChange={(e) => setCaption(e.target.value)} disabled={busy} />
        </div>
        <div>
          <label className="label" htmlFor="c-tags">Hashtags</label>
          <textarea id="c-tags" className="input min-h-[70px]" value={hashtags} onChange={(e) => setHashtags(e.target.value)} disabled={busy} placeholder="#brand #launch" />
        </div>
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <p className="label mb-0">Slides in order ({slides.length}/{MAX})</p>
          <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={() => inputRef.current?.click()} disabled={busy || room <= 0}>
            <ImagePlus className="h-4 w-4" /> Add images
          </button>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              if (e.target.files) addFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </div>

        {slides.length === 0 ? (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={busy || room <= 0}
            className="flex w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 px-6 py-10 text-center transition hover:border-brand-500 hover:bg-brand-50/40"
          >
            <UploadCloud className="mb-2 h-7 w-7 text-slate-400" />
            <span className="text-sm font-medium text-navy-950">Choose your carousel images</span>
            <span className="mt-1 text-xs text-slate-500">Select {MIN}–{MAX} images at once. PNG, JPG or WEBP, original quality.</span>
          </button>
        ) : (
          <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {slides.map((s, i) => (
              <li
                key={s.key}
                draggable={!busy}
                onDragStart={() => setDragFrom(i)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragFrom !== null) move(dragFrom, i);
                  setDragFrom(null);
                }}
                onDragEnd={() => setDragFrom(null)}
                className={cx(
                  'group relative overflow-hidden rounded-xl border bg-white shadow-card',
                  dragFrom === i ? 'border-brand-500 opacity-60' : 'border-slate-200',
                )}
              >
                <div className="relative aspect-[4/5] bg-slate-100">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={s.preview} alt={`Slide ${i + 1}: ${s.file.name}`} className="h-full w-full object-cover" />
                  <span className="absolute left-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-navy-900 text-xs font-semibold text-white shadow">
                    {i + 1}
                  </span>
                  <span className="absolute right-2 top-2 hidden cursor-grab rounded bg-white/90 p-1 text-slate-500 group-hover:block" aria-hidden>
                    <GripVertical className="h-4 w-4" />
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1 p-2">
                  <p className="min-w-0 truncate text-[11px] text-slate-500" title={s.file.name}>{s.file.name}</p>
                  <div className="flex shrink-0 items-center">
                    <button type="button" className="btn-ghost p-1" onClick={() => move(i, i - 1)} disabled={busy || i === 0} aria-label={`Move slide ${i + 1} earlier`}>
                      <ArrowLeft className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" className="btn-ghost p-1" onClick={() => move(i, i + 1)} disabled={busy || i === slides.length - 1} aria-label={`Move slide ${i + 1} later`}>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" className="btn-ghost p-1 text-red-600" onClick={() => remove(i)} disabled={busy} aria-label={`Remove slide ${i + 1}`}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        )}
        <p className="mt-2 text-xs text-slate-500">Drag slides to reorder, or use the arrows. Slide 1 is the cover shown in the gallery.</p>
      </div>

      {busy && (
        <div className="flex items-center gap-3">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200">
            <div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${progress}%` }} />
          </div>
          <span className="w-32 text-right text-xs tabular-nums text-slate-600">{progress < 95 ? `Uploading ${progress}%` : 'Saving post…'}</span>
          <button type="button" className="btn-secondary px-3 py-1.5 text-xs text-red-700" onClick={() => abortRef.current?.abort()}>
            Cancel
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
        <p className="text-sm text-slate-500">
          {slides.length < MIN ? `Add at least ${MIN} images` : `${slides.length} slides will be saved as one post`}
        </p>
        <button className="btn-primary" disabled={busy || slides.length < MIN || !title.trim()}>
          {busy ? <Spinner /> : <Layers className="h-4 w-4" />} {busy ? 'Uploading…' : 'Upload carousel'}
        </button>
      </div>
    </form>
  );
}
