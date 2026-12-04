'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ExternalLink, Facebook, Instagram, RotateCcw, Send } from 'lucide-react';
import { Spinner, cx } from '@/components/ui';
import { Modal } from '@/components/Modal';
import { toast } from '@/components/Toaster';
import { api } from '@/lib/api-client';
import { formatDate } from '@/lib/time';

export interface HistoryItem {
  id: string;
  assetType: 'poster' | 'video';
  assetId: string | null;
  assetTitle: string;
  assetCode: string;
  versionNumber: number | null;
  platform: 'facebook' | 'instagram';
  status: 'draft' | 'publishing' | 'published' | 'failed';
  mediaKind: string;
  mediaCount: number;
  caption: string;
  externalId: string | null;
  externalUrl: string | null;
  error: string | null;
  attempts: number;
  createdBy: string | null;
  createdAt: string;
  publishedAt: string | null;
  updatedAt: string;
}

const STATUS_STYLE: Record<HistoryItem['status'], { label: string; cls: string }> = {
  draft: { label: 'Draft', cls: 'bg-slate-200 text-slate-700' },
  publishing: { label: 'Publishing', cls: 'bg-sky-100 text-sky-800' },
  published: { label: 'Published', cls: 'bg-emerald-100 text-emerald-800' },
  failed: { label: 'Failed', cls: 'bg-red-100 text-red-700' },
};

const KIND: Record<string, string> = { image: 'Single image', carousel: 'Carousel', video: 'Video' };

export function HistoryList({ items, canFacebook, canInstagram }: { items: HistoryItem[]; canFacebook: boolean; canInstagram: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState<HistoryItem | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function send(item: HistoryItem, caption?: string) {
    setBusy(item.id);
    try {
      const r = await api<{ status: string; error?: string; url?: string }>(`/api/social/publications/${item.id}`, { method: 'POST', json: caption !== undefined ? { caption } : {} });
      if (r.status === 'published') toast(`Published to ${item.platform === 'facebook' ? 'Facebook' : 'Instagram'}.`);
      else toast(r.error ?? 'Publishing failed.', 'error');
      setEditing(null);
      router.refresh();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <ul className="space-y-3">
        {items.map((it) => {
          const st = STATUS_STYLE[it.status];
          const allowed = it.platform === 'facebook' ? canFacebook : canInstagram;
          const stale = it.status === 'publishing' && Date.now() - new Date(it.updatedAt).getTime() > 10 * 60_000;
          const actionable = allowed && (it.status === 'failed' || it.status === 'draft' || stale);
          const thumb = it.assetId ? (it.assetType === 'poster' ? `/api/posters/${it.assetId}/thumb` : `/api/videos/${it.assetId}/thumbnail`) : null;
          const href = it.assetId ? `/${it.assetType}s/${it.assetId}` : null;
          return (
            <li key={it.id} className="card flex flex-col gap-4 p-4 sm:flex-row">
              <div className="h-24 w-24 shrink-0 overflow-hidden rounded-lg bg-slate-100">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {thumb && <img src={thumb} alt="" loading="lazy" className="h-full w-full object-cover" />}
              </div>
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={cx(
                      'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium text-white',
                      it.platform === 'facebook' ? 'bg-[#1877F2]' : 'bg-gradient-to-r from-[#f58529] via-[#dd2a7b] to-[#8134af]',
                    )}
                  >
                    {it.platform === 'facebook' ? <Facebook className="h-3 w-3" /> : <Instagram className="h-3 w-3" />}
                    {it.platform === 'facebook' ? 'Facebook' : 'Instagram'}
                  </span>
                  <span className={cx('rounded-full px-2 py-0.5 text-xs font-medium', st.cls)}>{stale ? 'Stuck: retry' : st.label}</span>
                  <span className="text-xs text-slate-500">{KIND[it.mediaKind] ?? it.mediaKind}{it.mediaKind === 'carousel' ? ` · ${it.mediaCount} slides` : ''}</span>
                </div>
                <p className="truncate font-medium text-navy-950">
                  {href ? <Link href={href} className="hover:underline">{it.assetTitle || 'Untitled'}</Link> : it.assetTitle || 'Deleted item'}{' '}
                  <span className="text-xs font-normal text-slate-500">{it.assetCode}{it.versionNumber ? ` · v${it.versionNumber}` : ''}</span>
                </p>
                <p className="line-clamp-2 whitespace-pre-line text-sm text-slate-600">{it.caption || <span className="italic text-slate-400">No caption</span>}</p>
                {it.status === 'failed' && it.error && <p className="rounded-md bg-red-50 px-2 py-1 text-xs text-red-700">{it.error}</p>}
                <p className="text-xs text-slate-500">
                  {it.status === 'published' && it.publishedAt ? `Published ${formatDate(it.publishedAt, true)}` : `Created ${formatDate(it.createdAt, true)}`}
                  {it.createdBy && ` · by ${it.createdBy}`}
                  {it.attempts > 1 && ` · ${it.attempts} attempts`}
                  {it.externalId && ` · Post ID ${it.externalId}`}
                </p>
              </div>
              <div className="flex shrink-0 flex-row gap-2 sm:flex-col sm:items-end">
                {it.externalUrl && (
                  <a href={it.externalUrl} target="_blank" rel="noreferrer" className="btn-secondary">
                    <ExternalLink className="h-4 w-4" /> View post
                  </a>
                )}
                {actionable && (
                  <button className="btn-primary" disabled={busy !== null} onClick={() => setEditing(it)}>
                    {busy === it.id ? <Spinner /> : it.status === 'draft' ? <Send className="h-4 w-4" /> : <RotateCcw className="h-4 w-4" />}
                    {it.status === 'draft' ? 'Publish' : 'Retry'}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {editing && <RetryModal item={editing} busy={busy === editing.id} onClose={() => setEditing(null)} onSend={(c) => send(editing, c)} />}
    </>
  );
}

function RetryModal({ item, busy, onClose, onSend }: { item: HistoryItem; busy: boolean; onClose: () => void; onSend: (caption: string) => void }) {
  const [caption, setCaption] = useState(item.caption);
  const platform = item.platform === 'facebook' ? 'Facebook' : 'Instagram';
  const tags = (caption.match(/#[\p{L}\p{N}_]+/gu) ?? []).length;
  const igProblem = item.platform === 'instagram' && (caption.length > 2200 ? 'Instagram captions are limited to 2,200 characters.' : tags > 30 ? 'Instagram allows at most 30 hashtags.' : null);
  return (
    <Modal open onClose={busy ? () => undefined : onClose} title={`${item.status === 'draft' ? 'Publish' : 'Retry'} on ${platform}`} size="md">
      <div className="space-y-3 p-4">
        {item.error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">Last error: {item.error}</p>}
        <div>
          <label className="label" htmlFor="retry-caption">Caption and hashtags</label>
          <textarea id="retry-caption" className="input min-h-[160px]" value={caption} onChange={(e) => setCaption(e.target.value)} disabled={busy} />
          <p className={cx('mt-1 text-xs', igProblem ? 'text-red-600' : 'text-slate-500')}>
            {igProblem ?? `${caption.length.toLocaleString()} characters · ${tags} hashtags`}
          </p>
        </div>
        <p className="text-xs text-slate-500">The current approved version of “{item.assetTitle}” will be sent. Nothing is posted until you confirm.</p>
        <div className="flex justify-end gap-2">
          <button className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn-primary" onClick={() => onSend(caption)} disabled={busy || !!igProblem}>
            {busy && <Spinner />} {busy ? 'Publishing…' : `Publish to ${platform}`}
          </button>
        </div>
      </div>
    </Modal>
  );
}
