'use client';
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { UploadCloud, X, CheckCircle2, AlertCircle, RotateCcw, Film, Ban } from 'lucide-react';
import { Alert, Spinner, cx } from '@/components/ui';
import { toast } from '@/components/Toaster';
import { uploadVideo, UploadCancelled } from '@/lib/video-upload-client';
import { PLATFORMS, VIDEO_ACCEPT, formatBytes, videoMimeFor, type Platform } from '@/lib/types';

type ItemState = 'ready' | 'uploading' | 'done' | 'error' | 'cancelled';
interface Item {
  key: string;
  file: File;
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
  videoId?: string;
}

const titleFromFile = (name: string) =>
  name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 160);

export function VideoUploadZone({
  remaining,
  limit,
  maxBytes,
  driveReady,
  campaigns,
}: {
  remaining: number;
  limit: number;
  maxBytes: number;
  driveReady: boolean;
  campaigns: string[];
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const controllers = useRef(new Map<string, AbortController>());
  const [items, setItems] = useState<Item[]>([]);
  const [dragging, setDragging] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [base, setBase] = useState(remaining);
  const [bulkCampaign, setBulkCampaign] = useState('');
  const [bulkPlatform, setBulkPlatform] = useState<Platform>('instagram');

  const doneCount = items.filter((i) => i.state === 'done').length;
  const queued = items.filter((i) => i.state !== 'done' && i.state !== 'cancelled').length;
  const slotsLeft = base - doneCount - queued;

  function addFiles(list: FileList | File[]) {
    const msgs: string[] = [];
    const accepted: Item[] = [];
    let room = slotsLeft;
    for (const file of Array.from(list)) {
      if (!videoMimeFor(file.name, file.type)) {
        msgs.push(`“${file.name}” skipped – only MP4, MOV and WebM videos are supported.`);
        continue;
      }
      if (file.size > maxBytes) {
        msgs.push(`“${file.name}” skipped – ${formatBytes(file.size)} is over the ${formatBytes(maxBytes)} limit.`);
        continue;
      }
      if (room <= 0) {
        msgs.push(`“${file.name}” skipped – you can upload ${limit} videos per day.`);
        continue;
      }
      room--;
      accepted.push({
        key: `${file.name}-${file.size}-${Math.random().toString(36).slice(2)}`,
        file,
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
  }

  const update = (key: string, patch: Partial<Item>) => setItems((prev) => prev.map((i) => (i.key === key ? { ...i, ...patch } : i)));

  function remove(key: string) {
    setItems((prev) => {
      const it = prev.find((i) => i.key === key);
      if (it) URL.revokeObjectURL(it.preview);
      return prev.filter((i) => i.key !== key);
    });
  }

  function cancel(key: string) {
    controllers.current.get(key)?.abort();
  }

  async function uploadOne(item: Item): Promise<boolean> {
    if (!item.title.trim()) {
      update(item.key, { state: 'error', error: 'Please add a title.' });
      return false;
    }
    const ctrl = new AbortController();
    controllers.current.set(item.key, ctrl);
    update(item.key, { state: 'uploading', progress: 0, error: undefined });
    try {
      const res = await uploadVideo({
        file: item.file,
        fields: {
          title: item.title,
          description: item.description,
          campaign: item.campaign,
          platform: item.platform,
          caption: item.caption,
          hashtags: item.hashtags,
        },
        onProgress: (f) => update(item.key, { progress: Math.round(f * 100) }),
        signal: ctrl.signal,
      });
      update(item.key, { state: 'done', progress: 100, videoId: res.videoId });
      toast(`“${item.title}” uploaded as ${res.code}.`);
      return true;
    } catch (e) {
      if (e instanceof UploadCancelled) {
        update(item.key, { state: 'cancelled', progress: 0, error: 'Upload cancelled.' });
        toast(`Upload of “${item.title}” cancelled.`, 'info');
      } else {
        update(item.key, { state: 'error', error: (e as Error).message });
      }
      return false;
    } finally {
      controllers.current.delete(item.key);
    }
  }

  async function uploadAll() {
    setBusy(true);
    setNotice(null);
    let ok = 0;
    // One at a time: keeps memory and Drive quota use predictable for large files.
    for (const item of items.filter((i) => i.state === 'ready' || i.state === 'error' || i.state === 'cancelled')) {
      if (await uploadOne(item)) ok++;
    }
    setBusy(false);
    if (ok) router.refresh();
  }

  if (!driveReady) {
    return (
      <Alert tone="warning">
        Video uploads are paused because Google Drive is not ready. An admin needs to connect it in{' '}
        <Link className="font-semibold underline" href="/settings/drive">Settings → Google Drive</Link>.
      </Alert>
    );
  }

  const pendingCount = items.filter((i) => ['ready', 'error', 'cancelled'].includes(i.state)).length;
  const allDone = items.length > 0 && items.every((i) => i.state === 'done');
  const locked = (i: Item) => i.state === 'uploading' || i.state === 'done';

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
        onClick={() => slotsLeft > 0 && inputRef.current?.click()}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && inputRef.current?.click()}
        role="button"
        tabIndex={0}
        className={cx(
          'flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed bg-white px-6 py-12 text-center transition',
          dragging ? 'border-brand-500 bg-brand-50' : 'border-gray-300 hover:border-gray-400',
          slotsLeft <= 0 && 'cursor-not-allowed opacity-60',
        )}
      >
        <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-gray-100">
          <Film className="h-6 w-6 text-gray-600" />
        </span>
        <p className="text-base font-semibold">Drag & drop your videos here</p>
        <p className="mt-1 text-sm text-gray-500">or click to choose · MP4, MOV, WebM · up to {formatBytes(maxBytes)} each · original quality is kept</p>
        <p className="mt-3 text-xs font-medium text-gray-600">{Math.max(slotsLeft, 0)} of {limit} video uploads left today</p>
        <input
          ref={inputRef}
          type="file"
          className="hidden"
          multiple
          accept={VIDEO_ACCEPT}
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
              <input className="input" list="video-campaigns" value={bulkCampaign} onChange={(e) => setBulkCampaign(e.target.value)} placeholder="e.g. Festive 2026" />
            </div>
            <div className="md:w-52">
              <label className="label">Platform for all</label>
              <select className="input" value={bulkPlatform} onChange={(e) => setBulkPlatform(e.target.value as Platform)}>
                {PLATFORMS.map((p) => (
                  <option key={p.value} value={p.value}>{p.label}</option>
                ))}
              </select>
            </div>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={() => setItems((prev) => prev.map((i) => (locked(i) ? i : { ...i, campaign: bulkCampaign, platform: bulkPlatform })))}
            >
              Apply to all
            </button>
          </div>

          <ul className="space-y-3">
            {items.map((it) => (
              <li key={it.key} className={cx('card overflow-hidden', it.state === 'error' && 'border-red-300')}>
                <div className="flex flex-col gap-4 p-4 lg:flex-row">
                  <div className="w-full shrink-0 lg:w-72">
                    <video src={it.preview} controls preload="metadata" className="aspect-video w-full rounded-lg bg-gray-900" />
                    <p className="mt-1 truncate text-xs text-gray-500" title={it.file.name}>
                      {it.file.name} · {formatBytes(it.file.size)}
                    </p>
                  </div>
                  <div className="grid flex-1 gap-3 md:grid-cols-2">
                    <div className="md:col-span-2">
                      <label className="label">Video title *</label>
                      <input className="input" value={it.title} maxLength={160} disabled={locked(it)} onChange={(e) => update(it.key, { title: e.target.value })} />
                    </div>
                    <div>
                      <label className="label">Campaign</label>
                      <input className="input" list="video-campaigns" value={it.campaign} disabled={locked(it)} onChange={(e) => update(it.key, { campaign: e.target.value })} />
                    </div>
                    <div>
                      <label className="label">Platform *</label>
                      <select className="input" value={it.platform} disabled={locked(it)} onChange={(e) => update(it.key, { platform: e.target.value as Platform })}>
                        {PLATFORMS.map((p) => (
                          <option key={p.value} value={p.value}>{p.label}</option>
                        ))}
                      </select>
                    </div>
                    <div className="md:col-span-2">
                      <label className="label">Description</label>
                      <textarea className="input min-h-[60px]" value={it.description} disabled={locked(it)} onChange={(e) => update(it.key, { description: e.target.value })} placeholder="What is this video about?" />
                    </div>
                    <div>
                      <label className="label">Caption / social copy</label>
                      <textarea className="input min-h-[60px]" value={it.caption} disabled={locked(it)} onChange={(e) => update(it.key, { caption: e.target.value })} />
                    </div>
                    <div>
                      <label className="label">Hashtags</label>
                      <textarea className="input min-h-[60px]" value={it.hashtags} disabled={locked(it)} onChange={(e) => update(it.key, { hashtags: e.target.value })} placeholder="#brand #launch" />
                    </div>
                  </div>
                  <div className="flex shrink-0 items-start gap-1 lg:flex-col">
                    {it.state === 'uploading' && (
                      <button className="btn-secondary px-2.5 py-1.5 text-xs text-red-700" onClick={() => cancel(it.key)} title="Cancel upload">
                        <Ban className="h-4 w-4" /> Cancel
                      </button>
                    )}
                    {(it.state === 'error' || it.state === 'cancelled') && (
                      <button className="btn-ghost p-2" title="Retry" onClick={() => uploadOne(it).then((ok) => ok && router.refresh())} disabled={busy}>
                        <RotateCcw className="h-4 w-4" />
                      </button>
                    )}
                    {!locked(it) && (
                      <button className="btn-ghost p-2" title="Remove" onClick={() => remove(it.key)} disabled={busy}>
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
                {it.state !== 'ready' && (
                  <div className="border-t border-gray-100 bg-gray-50 px-4 py-2 text-xs">
                    {it.state === 'error' || it.state === 'cancelled' ? (
                      <span className={cx('inline-flex items-center gap-1.5', it.state === 'error' ? 'text-red-700' : 'text-gray-600')}>
                        <AlertCircle className="h-3.5 w-3.5" /> {it.error}
                      </span>
                    ) : it.state === 'done' ? (
                      <span className="inline-flex items-center gap-1.5 text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Uploaded to Google Drive.{' '}
                        {it.videoId && <Link className="font-semibold underline" href={`/videos/${it.videoId}`}>View video</Link>}
                      </span>
                    ) : (
                      <div className="flex items-center gap-3">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-200">
                          <div className="h-full rounded-full bg-gray-900 transition-all" style={{ width: `${it.progress}%` }} />
                        </div>
                        <span className="w-44 text-right tabular-nums text-gray-600">
                          {it.progress < 97 ? `Uploading ${it.progress}% of ${formatBytes(it.file.size)}` : 'Finishing…'}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>

          <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-white/95 p-3 shadow-lift backdrop-blur">
            <p className="text-sm text-gray-600">
              {allDone ? `All ${items.length} video${items.length === 1 ? '' : 's'} uploaded. Reviewers can see them now.` : `${pendingCount} video${pendingCount === 1 ? '' : 's'} ready to upload`}
            </p>
            <div className="flex gap-2">
              {allDone ? (
                <>
                  <button
                    className="btn-secondary"
                    onClick={() => {
                      items.forEach((i) => URL.revokeObjectURL(i.preview));
                      setItems([]);
                      setBase(remaining);
                    }}
                  >
                    Upload more
                  </button>
                  <Link href="/videos" className="btn-primary">Go to Video Gallery</Link>
                </>
              ) : (
                <button className="btn-primary" onClick={uploadAll} disabled={busy || pendingCount === 0}>
                  {busy ? <Spinner /> : <UploadCloud className="h-4 w-4" />}
                  {busy ? 'Uploading…' : `Upload ${pendingCount} video${pendingCount === 1 ? '' : 's'}`}
                </button>
              )}
            </div>
          </div>
        </>
      )}
      <datalist id="video-campaigns">
        {campaigns.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
    </div>
  );
}
