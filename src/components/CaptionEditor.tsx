'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, ClipboardCopy, History, Pencil, X } from 'lucide-react';
import { Alert, Spinner, cx } from './ui';
import { toast } from './Toaster';
import { formatDate } from '@/lib/time';
import { CAPTION_MAX, HASHTAGS_MAX, combineCaption, countAllHashtags, formatHashtags, parseHashtags } from '@/lib/hashtags';

type HistoryRow = {
  id: number;
  caption_before: string;
  caption_after: string;
  hashtags_before: string;
  hashtags_after: string;
  edited_by_name: string;
  edited_at: string;
};

/**
 * Caption + hashtags for a poster or video: view, copy, and (with permission) edit
 * without re-uploading. Saves go through /api/captions, which re-checks permission,
 * refuses to overwrite a newer change, and records who changed what.
 */
export function CaptionEditor({
  kind,
  id,
  caption: initialCaption,
  hashtags: initialHashtags,
  canEdit,
}: {
  kind: 'poster' | 'video';
  id: string;
  caption: string;
  hashtags: string;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [saved, setSaved] = useState({ caption: initialCaption, hashtags: initialHashtags });
  const [editing, setEditing] = useState(false);
  const [caption, setCaption] = useState(initialCaption);
  const [tags, setTags] = useState<string[]>(parseHashtags(initialHashtags));
  const [tagInput, setTagInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryRow[] | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  const savedTags = parseHashtags(saved.hashtags);
  const pendingTags = parseHashtags(tagInput);
  const allTags = parseHashtags([...tags, ...pendingTags].join(' '));
  const totalTagCount = countAllHashtags(caption, formatHashtags(allTags));
  const tooLong = caption.length > CAPTION_MAX;
  const tooManyTags = totalTagCount > HASHTAGS_MAX;

  function startEdit() {
    setCaption(saved.caption);
    setTags(savedTags);
    setTagInput('');
    setError(null);
    setEditing(true);
  }

  function addTags(text: string) {
    const add = parseHashtags(text);
    if (add.length) setTags((t) => parseHashtags([...t, ...add].join(' ')));
    setTagInput('');
  }

  async function save() {
    setBusy(true);
    setError(null);
    const finalTags = allTags;
    try {
      const res = await fetch('/api/captions', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind, id, caption, hashtags: formatHashtags(finalTags), base: saved }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.status === 409 && body.current) {
        // Someone else saved first: show their version as the new base, keep this draft to re-save.
        setSaved(body.current);
        setError(body.error);
        return;
      }
      if (!res.ok) throw new Error(body.error || `Save failed (${res.status}).`);
      setSaved({ caption: body.caption, hashtags: body.hashtags });
      setTags(parseHashtags(body.hashtags));
      setTagInput('');
      setEditing(false);
      setHistory(null);
      toast(body.unchanged ? 'No changes to save.' : 'Caption and hashtags saved.');
      router.refresh(); // publish panel and other views pick up the new text
    } catch (e) {
      setError((e as Error).message);
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    const text = editing ? combineCaption(caption, formatHashtags(allTags)) : combineCaption(saved.caption, saved.hashtags);
    if (!text) return toast('There is no caption or hashtags to copy yet.', 'info');
    try {
      await navigator.clipboard.writeText(text);
      toast('Caption and hashtags copied.');
    } catch {
      toast('Your browser blocked copying. Select the text and copy it instead.', 'error');
    }
  }

  async function toggleHistory() {
    const next = !showHistory;
    setShowHistory(next);
    if (next && history === null) {
      const res = await fetch(`/api/captions?kind=${kind}&id=${id}`);
      const body = await res.json().catch(() => ({}));
      setHistory(res.ok ? body.history ?? [] : []);
    }
  }

  return (
    <section className="space-y-3" aria-labelledby={`caption-${id}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`caption-${id}`} className="font-semibold text-navy-950">Caption & hashtags</h3>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className="btn-secondary px-2.5 py-1 text-xs" onClick={copy}>
            <ClipboardCopy className="h-3.5 w-3.5" /> Copy caption + hashtags
          </button>
          {canEdit && !editing && (
            <button type="button" className="btn-secondary px-2.5 py-1 text-xs" onClick={startEdit}>
              <Pencil className="h-3.5 w-3.5" /> Edit caption
            </button>
          )}
        </div>
      </div>

      {error && <Alert>{error}</Alert>}

      {!editing ? (
        <div className="space-y-2">
          <p className="whitespace-pre-wrap break-words text-sm text-slate-700">{saved.caption || <span className="text-slate-400">No caption yet.</span>}</p>
          {savedTags.length > 0 ? (
            <ul className="flex flex-wrap gap-1.5" aria-label="Hashtags">
              {savedTags.map((t) => (
                <li key={t} className="rounded-full bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700">{t}</li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-400">No hashtags.</p>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div>
            <label className="label" htmlFor={`cap-${id}`}>Caption</label>
            <textarea
              id={`cap-${id}`}
              className="input min-h-[140px] resize-y"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              disabled={busy}
              placeholder="Write the post caption. Line breaks are kept."
            />
            <p className={cx('mt-1 text-xs', tooLong ? 'text-red-600' : 'text-slate-500')}>
              {caption.length.toLocaleString()} / {CAPTION_MAX.toLocaleString()} characters
            </p>
          </div>
          <div>
            <label className="label" htmlFor={`tags-${id}`}>Hashtags</label>
            <div className="input flex min-h-[42px] flex-wrap items-center gap-1.5">
              {tags.map((t) => (
                <span key={t} className="inline-flex items-center gap-1 rounded-full bg-brand-50 py-0.5 pl-2 pr-1 text-xs font-medium text-brand-700">
                  <button
                    type="button"
                    title="Click to change"
                    onClick={() => {
                      setTags((all) => all.filter((x) => x !== t));
                      setTagInput(t);
                    }}
                    disabled={busy}
                  >
                    {t}
                  </button>
                  <button type="button" className="rounded-full p-0.5 hover:bg-brand-100" aria-label={`Remove ${t}`} onClick={() => setTags((all) => all.filter((x) => x !== t))} disabled={busy}>
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
              <input
                id={`tags-${id}`}
                className="min-w-[8rem] flex-1 border-0 bg-transparent p-0 text-sm outline-none focus:ring-0"
                value={tagInput}
                placeholder={tags.length ? 'Add more…' : '#summer #offer'}
                disabled={busy}
                onChange={(e) => {
                  const v = e.target.value;
                  if (/[\s,]$/.test(v)) addTags(v);
                  else setTagInput(v);
                }}
                onPaste={(e) => {
                  const text = e.clipboardData.getData('text');
                  if (/[\s,]/.test(text.trim())) {
                    e.preventDefault();
                    addTags(tagInput + ' ' + text);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addTags(tagInput);
                  } else if (e.key === 'Backspace' && !tagInput && tags.length) {
                    setTags((all) => all.slice(0, -1));
                  }
                }}
                onBlur={() => tagInput && addTags(tagInput)}
              />
            </div>
            <p className={cx('mt-1 text-xs', tooManyTags ? 'text-red-600' : 'text-slate-500')}>
              {totalTagCount} / {HASHTAGS_MAX} hashtags (including any in the caption) · press Enter, space or comma to add · click a tag to change it
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setEditing(false)} disabled={busy}>
              Cancel
            </button>
            <button type="button" className="btn-primary" onClick={save} disabled={busy || tooLong || tooManyTags}>
              {busy ? <Spinner /> : <Check className="h-4 w-4" />} Save
            </button>
          </div>
          <p className="text-xs text-slate-500">Saving doesn’t change posts already published to Facebook or Instagram. The new text is used the next time you publish.</p>
        </div>
      )}

      <div>
        <button type="button" className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-navy-950" onClick={toggleHistory} aria-expanded={showHistory}>
          <History className="h-3.5 w-3.5" /> {showHistory ? 'Hide edit history' : 'Edit history'}
        </button>
        {showHistory && (
          <div className="mt-2 rounded-lg bg-slate-50 p-3 text-xs">
            {history === null ? (
              <p className="flex items-center gap-2 text-slate-500"><Spinner className="h-3 w-3" /> Loading…</p>
            ) : history.length === 0 ? (
              <p className="text-slate-500">No edits since upload.</p>
            ) : (
              <ol className="space-y-3">
                {history.map((h) => (
                  <li key={h.id}>
                    <p className="font-medium text-navy-950" suppressHydrationWarning>
                      {h.edited_by_name} · {formatDate(h.edited_at, true)}
                    </p>
                    {h.caption_before !== h.caption_after && (
                      <p className="mt-0.5 text-slate-600">
                        Caption: <span className="line-through decoration-slate-400">{trim(h.caption_before) || '(empty)'}</span> → <span>{trim(h.caption_after) || '(empty)'}</span>
                      </p>
                    )}
                    {h.hashtags_before !== h.hashtags_after && (
                      <p className="mt-0.5 text-slate-600">
                        Hashtags: <span className="line-through decoration-slate-400">{h.hashtags_before || '(none)'}</span> → <span>{h.hashtags_after || '(none)'}</span>
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

const trim = (s: string) => (s.length > 140 ? s.slice(0, 140) + '…' : s);
