'use client';
import { useCallback, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { UploadCloud, X, CheckCircle2, AlertCircle, RotateCcw, ImagePlus } from 'lucide-react';
import { Alert, Spinner, cx } from '@/components/ui';
import { readImageSize, uploadWithProgress } from '@/lib/api-client';
import { uploadVideo } from '@/lib/video-upload-client';
import { VIDEO_CHUNK_BYTES } from '@/lib/types';
import { MAX_FILE_BYTES, PLATFORMS, type Platform } from '@/lib/types';
import { detectFileImageMime, type ImageMime } from '@/lib/file-type';

type ItemState = 'ready' | 'uploading' | 'done' | 'error';
interface Item {
  key: string;
  file: File;
  /** Real image type, read from the file's first bytes (not its name). */
  mime: ImageMime;
  preview: string;
  title: string;
  description: string;
  campaign: string;
  platform: Platform;
  caption: string;
  hashtags: string;
  state: ItemState;
  progress: number;
  error?: string;
  posterId?: string;
}

function titleFromFile(name: string) {
  return name
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .slice(0, 160);
}

export function UploadZone({ remaining, limit, driveReady, campaigns }: { remaining: number; limit: number; driveReady: boolean; campaigns: string[] }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [dragging, setDragging] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [bulkCampaign, setBulkCampaign] = useState('');
  const [bulkPlatform, setBulkPlatform] = useState<Platform>('instagram');

  // `remaining` from the server drops after router.refresh(); keep the value from when
  // this batch started so finished items in the list are not subtracted twice.
  const [base, setBase] = useState(remaining);
  const pendingCount = items.filter((i) => i.state !== 'done').length;
  const uploadedNow = items.filter((i) => i.state === 'done').length;
  const slotsLeft = base - uploadedNow;

  const addFiles = useCallback(
    async (list: FileList | File[]) => {
      const msgs: string[] = [];
      const accepted: Item[] = [];
      let room = slotsLeft - pendingCount;
      for (const file of Array.from(list)) {
        const mime = await detectFileImageMime(file);
        if (!mime) {
          msgs.push(`“${file.name}” skipped – only PNG, JPG, JPEG and WEBP are supported.`);
          continue;
        }
        if (file.size > MAX_FILE_BYTES) {
          msgs.push(`“${file.name}” skipped – larger than ${MAX_FILE_BYTES / 1048576} MB.`);
          continue;
        }
        if (room <= 0) {
          msgs.push(`“${file.name}” skipped – you can upload ${limit} posters per day.`);
          continue;
        }
        room--;
        accepted.push({
          key: `${file.name}-${file.size}-${Math.random().toString(36).slice(2)}`,
          file,
          mime,
          preview: URL.createObjectURL(file),
          title: titleFromFile(file.name),
          description: '',
          campaign: bulkCampaign,
          platform: bulkPlatform,
          caption: '',
          hashtags: '',
          state: 'ready',
          progress: 0,
        });
      }
      setNotice(msgs.length ? msgs.join(' ') : null);
      setItems((prev) => [...prev, ...accepted]);
    },
    [slotsLeft, pendingCount, limit, bulkCampaign, bulkPlatform],
  );

  function update(key: string, patch: Partial<Item>) {
    setItems((prev) => prev.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  }
  function remove(key: string) {
    setItems((prev) => {
      const it = prev.find((i) => i.key === key);
      if (it) URL.revokeObjectURL(it.preview);
      return prev.filter((i) => i.key !== key);
    });
  }
  function applyToAll() {
    setItems((prev) => prev.map((i) => (i.state === 'done' ? i : { ...i, campaign: bulkCampaign, platform: bulkPlatform })));
  }

  async function uploadOne(item: Item) {
    if (!item.title.trim()) {
      update(item.key, { state: 'error', error: 'Please add a title.' });
      return false;
    }
    update(item.key, { state: 'uploading', progress: 2, error: undefined });
    const size = await readImageSize(item.file);
    const form = new FormData();
    form.set('file', item.file);
    for (const k of ['title', 'description', 'campaign', 'platform', 'caption', 'hashtags'] as const) form.set(k, item[k]);
    if (size) {
      form.set('width', String(size.width));
      form.set('height', String(size.height));
    }
    try {
      if (item.file.size > VIDEO_CHUNK_BYTES) {
        // Large poster: send in chunks (hosts like Vercel cap a single request at 4.5 MB).
        const res = await uploadVideo({
          file: item.file,
          initUrl: '/api/posters/uploads',
          mimeType: item.mime,
          fields: { title: item.title, description: item.description, campaign: item.campaign, platform: item.platform, caption: item.caption, hashtags: item.hashtags },
          completeExtra: { width: size?.width, height: size?.height },
          onProgress: (f) => update(item.key, { progress: Math.max(2, Math.round(f * 100)) }),
          signal: new AbortController().signal,
        });
        update(item.key, { state: 'done', progress: 100, posterId: res.posterId });
        return true;
      }
      const res = await uploadWithProgress<{ poster: { id: string } }>('/api/posters', form, (p) => update(item.key, { progress: p }));
      update(item.key, { state: 'done', progress: 100, posterId: res.poster.id });
      return true;
    } catch (e) {
      update(item.key, { state: 'error', error: (e as Error).message });
      return false;
    }
  }

  async function uploadAll() {
    setBusy(true);
    setNotice(null);
    const queue = items.filter((i) => i.state === 'ready' || i.state === 'error');
    let ok = 0;
    for (const item of queue) if (await uploadOne(item)) ok++;
    setBusy(false);
    if (ok) {
      setNotice(null);
      router.refresh();
    }
  }

  if (!driveReady) {
    return (
      <Alert tone="warning">
        Uploads are paused because Google Drive is not ready yet. An admin needs to connect Google Drive, set the destination folder and
        pass the connection test in <Link className="font-semibold underline" href="/settings/drive">Settings → Google Drive</Link>.
      </Alert>
    );
  }

  const readyCount = items.filter((i) => i.state === 'ready' || i.state === 'error').length;
  const doneAll = items.length > 0 && items.every((i) => i.state === 'done');

  return (
    <div className="space-y-5">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
        }}
        onClick={() => slotsLeft - pendingCount > 0 && inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && inputRef.current?.click()}
        className={cx(
          'flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed bg-white px-6 py-12 text-center transition',
          dragging ? 'border-brand-500 bg-brand-50' : 'border-gray-300 hover:border-gray-400',
          slotsLeft - pendingCount <= 0 && 'cursor-not-allowed opacity-60',
        )}
      >
        <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-gray-100">
          <UploadCloud className="h-6 w-6 text-gray-600" />
        </span>
        <p className="text-base font-semibold">Drag & drop your posters here</p>
        <p className="mt-1 text-sm text-gray-500">or click to choose files · PNG, JPG, JPEG, WEBP · up to {MAX_FILE_BYTES / 1048576} MB each</p>
        <p className="mt-3 text-xs font-medium text-gray-600">
          {Math.max(slotsLeft - pendingCount, 0)} of {limit} uploads left today
        </p>
        <input
          ref={inputRef}
          type="file"
          className="hidden"
          multiple
          accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
          onChange={(e) => {
            if (e.target.files) addFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      {notice && <Alert tone="warning">{notice}</Alert>}

      {items.length > 0 && (
        <>
          <div className="card flex flex-col gap-3 p-4 md:flex-row md:items-end">
            <div className="flex-1">
              <label className="label">Campaign for all</label>
              <input className="input" list="campaigns" value={bulkCampaign} onChange={(e) => setBulkCampaign(e.target.value)} placeholder="e.g. Festive 2026" />
            </div>
            <div className="md:w-52">
              <label className="label">Platform for all</label>
              <select className="input" value={bulkPlatform} onChange={(e) => setBulkPlatform(e.target.value as Platform)}>
                {PLATFORMS.map((p) => (
                  <option key={p.value} value={p.value}>{p.label}</option>
                ))}
              </select>
            </div>
            <button type="button" className="btn-secondary" onClick={applyToAll} disabled={busy}>Apply to all</button>
          </div>

          <ul className="space-y-3">
            {items.map((it) => (
              <li key={it.key} className={cx('card overflow-hidden', it.state === 'error' && 'border-red-300')}>
                <div className="flex flex-col gap-4 p-4 sm:flex-row">
                  <div className="relative w-full shrink-0 sm:w-36">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={it.preview} alt="" className="aspect-[4/5] w-full rounded-lg border border-gray-200 object-cover" />
                    {it.state === 'done' && (
                      <span className="absolute inset-0 flex items-center justify-center rounded-lg bg-white/70">
                        <CheckCircle2 className="h-10 w-10 text-emerald-600" />
                      </span>
                    )}
                  </div>
                  <div className="grid flex-1 gap-3 md:grid-cols-2">
                    <div className="md:col-span-2">
                      <label className="label">Poster title *</label>
                      <input className="input" value={it.title} maxLength={160} disabled={it.state === 'uploading' || it.state === 'done'} onChange={(e) => update(it.key, { title: e.target.value })} />
                    </div>
                    <div>
                      <label className="label">Campaign</label>
                      <input className="input" list="campaigns" value={it.campaign} disabled={it.state === 'uploading' || it.state === 'done'} onChange={(e) => update(it.key, { campaign: e.target.value })} />
                    </div>
                    <div>
                      <label className="label">Platform *</label>
                      <select className="input" value={it.platform} disabled={it.state === 'uploading' || it.state === 'done'} onChange={(e) => update(it.key, { platform: e.target.value as Platform })}>
                        {PLATFORMS.map((p) => (
                          <option key={p.value} value={p.value}>{p.label}</option>
                        ))}
                      </select>
                    </div>
                    <div className="md:col-span-2">
                      <label className="label">Description</label>
                      <textarea className="input min-h-[60px]" value={it.description} disabled={it.state === 'uploading' || it.state === 'done'} onChange={(e) => update(it.key, { description: e.target.value })} placeholder="What is this poster about?" />
                    </div>
                    <div>
                      <label className="label">Caption (optional)</label>
                      <textarea className="input min-h-[60px]" value={it.caption} disabled={it.state === 'uploading' || it.state === 'done'} onChange={(e) => update(it.key, { caption: e.target.value })} />
                    </div>
                    <div>
                      <label className="label">Hashtags (optional)</label>
                      <textarea className="input min-h-[60px]" value={it.hashtags} disabled={it.state === 'uploading' || it.state === 'done'} onChange={(e) => update(it.key, { hashtags: e.target.value })} placeholder="#brand #launch" />
                    </div>
                  </div>
                  <div className="flex shrink-0 items-start gap-1 sm:flex-col">
                    {it.state === 'error' && (
                      <button className="btn-ghost p-2" title="Retry" onClick={() => uploadOne(it)} disabled={busy}>
                        <RotateCcw className="h-4 w-4" />
                      </button>
                    )}
                    {it.state !== 'uploading' && it.state !== 'done' && (
                      <button className="btn-ghost p-2" title="Remove" onClick={() => remove(it.key)} disabled={busy}>
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
                {(it.state === 'uploading' || it.state === 'done' || it.state === 'error') && (
                  <div className="border-t border-gray-100 bg-gray-50 px-4 py-2 text-xs">
                    {it.state === 'error' ? (
                      <span className="inline-flex items-center gap-1.5 text-red-700"><AlertCircle className="h-3.5 w-3.5" /> {it.error}</span>
                    ) : it.state === 'done' ? (
                      <span className="inline-flex items-center gap-1.5 text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Uploaded to Google Drive.{' '}
                        {it.posterId && <Link className="font-semibold underline" href={`/posters/${it.posterId}`}>View poster</Link>}
                      </span>
                    ) : (
                      <div className="flex items-center gap-3">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-200">
                          <div className="h-full rounded-full bg-gray-900 transition-all" style={{ width: `${it.progress}%` }} />
                        </div>
                        <span className="w-24 text-right tabular-nums text-gray-600">{it.progress < 90 ? `Uploading ${it.progress}%` : 'Saving to Drive…'}</span>
                      </div>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>

          <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-white/95 p-3 shadow-lift backdrop-blur">
            <p className="text-sm text-gray-600">
              {doneAll ? `All ${items.length} poster${items.length === 1 ? '' : 's'} uploaded. Reviewers can see them now.` : `${readyCount} poster${readyCount === 1 ? '' : 's'} ready to upload`}
            </p>
            <div className="flex gap-2">
              {doneAll ? (
                <>
                  <button className="btn-secondary" onClick={() => {
                      setItems([]);
                      setBase(remaining);
                    }}><ImagePlus className="h-4 w-4" /> Upload more</button>
                  <Link href="/posters" className="btn-primary">Go to gallery</Link>
                </>
              ) : (
                <button className="btn-primary" onClick={uploadAll} disabled={busy || readyCount === 0}>
                  {busy ? <Spinner /> : <UploadCloud className="h-4 w-4" />}
                  {busy ? 'Uploading…' : `Upload ${readyCount} poster${readyCount === 1 ? '' : 's'}`}
                </button>
              )}
            </div>
          </div>
        </>
      )}
      <datalist id="campaigns">
        {campaigns.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
    </div>
  );
}
