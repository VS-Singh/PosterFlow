'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, ExternalLink, Facebook, Instagram, Loader2, RotateCcw, Send, XCircle } from 'lucide-react';
import { Modal } from './Modal';
import { Alert, Spinner, cx } from './ui';
import { toast } from './Toaster';
import { api } from '@/lib/api-client';
import { formatDate } from '@/lib/time';
import type { SocialHistoryRow, SocialPanelProps } from '@/lib/social';

export type { SocialPanelProps };

type Platform = 'facebook' | 'instagram';
const NAME: Record<Platform, string> = { facebook: 'Facebook', instagram: 'Instagram' };
const IG_CAPTION_MAX = 2200;
const IG_TAGS_MAX = 30;

interface Result {
  platform: Platform;
  status: 'published' | 'failed' | 'draft' | 'publishing';
  id?: string;
  externalUrl?: string;
  externalId?: string;
  error?: string;
}

function join(caption: string, tags: string) {
  return [caption.trim(), tags.trim()].filter(Boolean).join('\n\n');
}

const StatusPill = ({ s }: { s: SocialHistoryRow['status'] }) => (
  <span
    className={cx(
      'rounded-full px-2 py-0.5 text-[11px] font-semibold',
      s === 'published' && 'bg-emerald-100 text-emerald-800',
      s === 'failed' && 'bg-red-100 text-red-800',
      s === 'publishing' && 'bg-brand-50 text-brand-700',
      s === 'draft' && 'bg-slate-100 text-slate-700',
    )}
  >
    {s[0].toUpperCase() + s.slice(1)}
  </span>
);

/**
 * Publish an approved poster/carousel/video to the connected Facebook Page and/or
 * Instagram account. All Meta calls run on the server; this component never sees tokens.
 */
export function SocialPublishPanel(props: SocialPanelProps) {
  const { connection: c, allowed } = props;
  const [open, setOpen] = useState(false);
  const [platforms, setPlatforms] = useState<Platform[]>([]);
  const [step, setStep] = useState<'edit' | 'preview' | 'result'>('edit');
  const [text, setText] = useState<Record<Platform, { caption: string; tags: string }>>({
    facebook: { caption: props.defaultCaption, tags: props.defaultHashtags },
    instagram: { caption: props.defaultCaption, tags: props.defaultHashtags },
  });
  const [checks, setChecks] = useState<Record<Platform, string[]> | null>(null);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Result[]>([]);
  const [history, setHistory] = useState<SocialHistoryRow[]>(props.history);
  const [confirmRepeat, setConfirmRepeat] = useState<string | null>(null);

  // Always start from the latest SAVED caption and hashtags (they can be edited on this page).
  // While the publish dialog is open, the per-platform edits in it are kept as typed.
  useEffect(() => {
    if (open) return;
    setText({
      facebook: { caption: props.defaultCaption, tags: props.defaultHashtags },
      instagram: { caption: props.defaultCaption, tags: props.defaultHashtags },
    });
  }, [open, props.defaultCaption, props.defaultHashtags]);

  const fbReady = c.status === 'connected' && !!c.pageName;
  const igReady = c.status === 'connected' && !!c.igUsername;
  const blocked: Record<Platform, string | null> = {
    facebook: !allowed.facebook ? 'You don’t have permission to publish to Facebook.' : !c.configured ? 'Meta app is not configured yet.' : !fbReady ? 'Facebook Page is not connected.' : props.kind === 'video' && !c.publicMediaReady ? 'Video publishing works on the deployed (https) site only.' : null,
    instagram: !allowed.instagram ? 'You don’t have permission to publish to Instagram.' : !c.configured ? 'Meta app is not configured yet.' : !igReady ? 'No Instagram Professional account is connected.' : !c.publicMediaReady ? 'Instagram publishing works on the deployed (https) site only.' : null,
  };

  // Live caption rules (the server re-checks everything before publishing).
  const live = useMemo(() => {
    const out: Record<Platform, string[]> = { facebook: [], instagram: [] };
    const ig = join(text.instagram.caption, text.instagram.tags);
    if (ig.length > IG_CAPTION_MAX) out.instagram.push(`Caption is ${ig.length} characters; Instagram allows ${IG_CAPTION_MAX}.`);
    const tags = (ig.match(/#[\p{L}\p{N}_]+/gu) ?? []).length;
    if (tags > IG_TAGS_MAX) out.instagram.push(`${tags} hashtags; Instagram allows ${IG_TAGS_MAX}.`);
    return out;
  }, [text]);

  useEffect(() => {
    if (!open) return;
    api<{ checks: Record<Platform, string[]> }>(`/api/social/publish?assetType=${props.assetType}&assetId=${props.assetId}`)
      .then((r) => setChecks(r.checks))
      .catch(() => setChecks(null));
  }, [open, props.assetType, props.assetId]);

  function start(which: Platform[]) {
    setPlatforms(which);
    setStep('edit');
    setResults([]);
    setOpen(true);
  }

  // Server checks were computed with the default caption; caption-length rules use the live text instead.
  const serverIssues = (p: Platform) => (checks?.[p] ?? []).filter((m) => !/caption|hashtag/i.test(m));
  const problems = (p: Platform) => [...serverIssues(p), ...live[p]];
  const canProceed = platforms.length > 0 && platforms.every((p) => !blocked[p] && problems(p).length === 0);

  async function publish(draft = false, allowRepeat = false) {
    setBusy(true);
    setStep('result');
    setResults(platforms.map((p) => ({ platform: p, status: draft ? 'draft' : 'publishing' })));
    try {
      const res = await api<{ results: Result[] }>('/api/social/publish', {
        method: 'POST',
        json: {
          assetType: props.assetType,
          assetId: props.assetId,
          draft,
          allowRepeat,
          targets: platforms.map((p) => ({ platform: p, caption: join(text[p].caption, text[p].tags) })),
        },
      });
      setResults(res.results);
      setHistory((h) => [
        ...res.results.map((r) => ({
          id: r.id!,
          platform: r.platform,
          status: r.status as SocialHistoryRow['status'],
          caption: join(text[r.platform].caption, text[r.platform].tags),
          external_id: r.externalId ?? null,
          external_url: r.externalUrl ?? null,
          error: r.error ?? null,
          attempts: draft ? 0 : 1,
          created_at: new Date().toISOString(),
          published_at: r.status === 'published' ? new Date().toISOString() : null,
        })),
        ...h,
      ]);
      const ok = res.results.filter((r) => r.status === 'published').length;
      if (draft) toast('Saved as draft. Publish it later from Social History.', 'info');
      else if (ok === res.results.length) toast(`Published to ${res.results.map((r) => NAME[r.platform]).join(' and ')}.`);
      else toast('Publishing finished with errors. See details below.', 'error');
    } catch (e) {
      const msg = (e as Error).message;
      if (/Confirm to publish it again/.test(msg)) {
        setConfirmRepeat(msg);
        setStep('preview');
      } else {
        setResults(platforms.map((p) => ({ platform: p, status: 'failed', error: msg })));
      }
    } finally {
      setBusy(false);
    }
  }

  async function retry(id: string, platform: Platform) {
    setResults((rs) => rs.map((r) => (r.id === id ? { ...r, status: 'publishing', error: undefined } : r)));
    try {
      const r = await api<Result>(`/api/social/publications/${id}`, { method: 'POST', json: { caption: join(text[platform].caption, text[platform].tags) } });
      setResults((rs) => rs.map((x) => (x.id === id ? { ...r, platform } : x)));
      setHistory((h) => h.map((x) => (x.id === id ? { ...x, status: r.status as SocialHistoryRow['status'], external_url: r.externalUrl ?? null, error: r.error ?? null, attempts: x.attempts + 1 } : x)));
      toast(r.status === 'published' ? `Published to ${NAME[platform]}.` : `Retry failed: ${r.error}`, r.status === 'published' ? 'success' : 'error');
    } catch (e) {
      setResults((rs) => rs.map((x) => (x.id === id ? { ...x, status: 'failed', error: (e as Error).message } : x)));
    }
  }

  const Btn = ({ which, label, icon: Icon }: { which: Platform[]; label: string; icon: typeof Send }) => {
    const reason = which.map((p) => blocked[p]).find(Boolean);
    return (
      <button className="btn-secondary w-full justify-start" onClick={() => start(which)} disabled={!!reason} title={reason ?? undefined}>
        <Icon className="h-4 w-4" /> {label}
      </button>
    );
  };

  return (
    <div className="card p-4">
      <h3 className="font-semibold text-navy-950">Publish to social media</h3>
      <p className="mb-3 text-xs text-slate-500">
        {props.kind === 'carousel' ? `Carousel · ${props.previews.length} slides, in order` : props.kind === 'video' ? 'Video' : 'Single image'} ·{' '}
        {c.pageName ? `Page: ${c.pageName}` : 'No Page connected'}
        {c.igUsername ? ` · Instagram: @${c.igUsername}` : ''}
      </p>
      {!c.configured || c.status !== 'connected' ? (
        <Alert tone="warning">
          {!c.configured ? 'The Meta app is not configured yet.' : c.status === 'reauth_required' ? 'The Facebook connection expired.' : 'Facebook and Instagram are not connected.'}{' '}
          <Link href="/admin/integrations" className="font-semibold underline">Admin Settings → Integrations</Link>
        </Alert>
      ) : (
        <div className="grid gap-2">
          <Btn which={['facebook']} label="Publish to Facebook" icon={Facebook} />
          <Btn which={['instagram']} label="Publish to Instagram" icon={Instagram} />
          <Btn which={['facebook', 'instagram']} label="Publish to both" icon={Send} />
          {(blocked.facebook || blocked.instagram) && (
            <p className="text-[11px] text-slate-500">
              {[blocked.facebook && `Facebook: ${blocked.facebook}`, blocked.instagram && `Instagram: ${blocked.instagram}`].filter(Boolean).join(' ')}
            </p>
          )}
        </div>
      )}

      {history.length > 0 && (
        <ul className="mt-4 space-y-2 border-t border-slate-100 pt-3">
          {history.slice(0, 5).map((h) => (
            <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="flex items-center gap-2">
                {h.platform === 'facebook' ? <Facebook className="h-3.5 w-3.5 text-[#1877F2]" /> : <Instagram className="h-3.5 w-3.5 text-[#E1306C]" />}
                <StatusPill s={h.status} />
                <span className="text-slate-500">{formatDate(h.published_at ?? h.created_at, true)}</span>
              </span>
              {h.external_url && (
                <a href={h.external_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline">
                  View post <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </li>
          ))}
          <li>
            <Link href="/publishing/history" className="text-xs font-medium text-slate-600 hover:text-navy-950">Full social history →</Link>
          </li>
        </ul>
      )}

      <Modal open={open} onClose={() => !busy && setOpen(false)} title={`Publish “${props.title}” to ${platforms.map((p) => NAME[p]).join(' & ')}`} size="xl">
        <div className="space-y-5 p-4">
          {/* Slides / media in publishing order */}
          <div className="flex gap-2 overflow-x-auto pb-1">
            {props.previews.map((p, i) => (
              <div key={p.slide} className="relative w-24 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt={`Slide ${i + 1}`} className={cx('w-full object-cover', props.kind === 'video' ? 'aspect-video' : 'aspect-[4/5]')} loading="lazy" />
                {props.kind === 'carousel' && (
                  <span className="absolute left-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-navy-900 text-[10px] font-semibold text-white">{i + 1}</span>
                )}
              </div>
            ))}
          </div>

          {step === 'edit' && (
            <>
              <div className={cx('grid gap-4', platforms.length > 1 && 'lg:grid-cols-2')}>
                {platforms.map((p) => (
                  <div key={p} className="space-y-2 rounded-xl border border-slate-200 p-3">
                    <p className="flex items-center gap-2 text-sm font-semibold text-navy-950">
                      {p === 'facebook' ? <Facebook className="h-4 w-4 text-[#1877F2]" /> : <Instagram className="h-4 w-4 text-[#E1306C]" />} {NAME[p]} caption
                    </p>
                    <textarea
                      className="input min-h-[120px]"
                      value={text[p].caption}
                      onChange={(e) => setText((t) => ({ ...t, [p]: { ...t[p], caption: e.target.value } }))}
                      aria-label={`${NAME[p]} caption`}
                    />
                    <label className="label" htmlFor={`tags-${p}`}>Hashtags</label>
                    <input
                      id={`tags-${p}`}
                      className="input"
                      value={text[p].tags}
                      placeholder="#getsetfix #repair"
                      onChange={(e) => setText((t) => ({ ...t, [p]: { ...t[p], tags: e.target.value } }))}
                    />
                    <p className="text-[11px] text-slate-500">
                      {join(text[p].caption, text[p].tags).length.toLocaleString()} characters
                      {p === 'instagram' ? ` · max ${IG_CAPTION_MAX.toLocaleString()} and ${IG_TAGS_MAX} hashtags` : ''}
                    </p>
                    {checks === null ? (
                      <p className="flex items-center gap-1 text-xs text-slate-500"><Loader2 className="h-3 w-3 animate-spin" /> Checking {NAME[p]} requirements…</p>
                    ) : problems(p).length ? (
                      <ul className="space-y-1 rounded-lg bg-red-50 p-2 text-xs text-red-800">
                        {problems(p).map((m) => (
                          <li key={m} className="flex gap-1.5"><XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {m}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="flex items-center gap-1 text-xs text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" /> Meets {NAME[p]} requirements we can check before publishing.</p>
                    )}
                    {blocked[p] && <p className="text-xs text-red-700">{blocked[p]}</p>}
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <button className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
                <button className="btn-secondary" onClick={() => publish(true)} disabled={busy || platforms.some((p) => !!blocked[p])}>Save as draft</button>
                <button className="btn-primary" onClick={() => setStep('preview')} disabled={!canProceed}>Preview</button>
              </div>
            </>
          )}

          {step === 'preview' && (
            <>
              {confirmRepeat && <Alert tone="warning">{confirmRepeat}</Alert>}
              <div className={cx('grid gap-4', platforms.length > 1 && 'lg:grid-cols-2')}>
                {platforms.map((p) => (
                  <div key={p} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                    <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {(p === 'facebook' ? c.pagePicture : c.igPicture) && <img src={(p === 'facebook' ? c.pagePicture : c.igPicture)!} alt="" className="h-7 w-7 rounded-full object-cover" />}
                      <span className="text-sm font-semibold">{p === 'facebook' ? c.pageName : `@${c.igUsername}`}</span>
                      <span className="ml-auto text-[11px] text-slate-400">{NAME[p]} preview</span>
                    </div>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={props.previews[0]?.url} alt="" className="max-h-72 w-full bg-slate-100 object-contain" />
                    {props.previews.length > 1 && <p className="px-3 pt-2 text-[11px] text-slate-500">+ {props.previews.length - 1} more slides, in this order</p>}
                    <p className="whitespace-pre-wrap px-3 py-2 text-sm text-slate-800">{join(text[p].caption, text[p].tags) || <span className="text-slate-400">No caption</span>}</p>
                  </div>
                ))}
              </div>
              <p className="flex items-start gap-1.5 text-xs text-slate-500">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Publishing posts publicly right away. Images are converted to JPEG for the platform; your originals in Drive are not changed.
              </p>
              <div className="flex flex-wrap justify-end gap-2">
                <button className="btn-ghost" onClick={() => { setStep('edit'); setConfirmRepeat(null); }}>Back</button>
                <button className="btn-primary" onClick={() => publish(false, !!confirmRepeat)} disabled={busy}>
                  {busy ? <Spinner /> : <Send className="h-4 w-4" />} {confirmRepeat ? 'Publish again' : 'Publish now'}
                </button>
              </div>
            </>
          )}

          {step === 'result' && (
            <>
              <ul className="space-y-2">
                {results.map((r) => (
                  <li key={r.platform} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200 p-3">
                    <div className="flex min-w-0 items-start gap-2">
                      {r.status === 'publishing' ? (
                        <Loader2 className="mt-0.5 h-4 w-4 animate-spin text-brand-600" />
                      ) : r.status === 'published' ? (
                        <CheckCircle2 className="mt-0.5 h-4 w-4 text-emerald-600" />
                      ) : r.status === 'draft' ? (
                        <CheckCircle2 className="mt-0.5 h-4 w-4 text-slate-500" />
                      ) : (
                        <XCircle className="mt-0.5 h-4 w-4 text-red-600" />
                      )}
                      <div className="min-w-0 text-sm">
                        <p className="font-medium">
                          {NAME[r.platform]} —{' '}
                          {r.status === 'publishing' ? 'publishing… (videos can take a few minutes)' : r.status === 'published' ? 'published' : r.status === 'draft' ? 'saved as draft' : 'failed'}
                        </p>
                        {r.error && <p className="mt-0.5 text-xs text-red-700">{r.error}</p>}
                        {r.externalId && !r.externalUrl && <p className="text-xs text-slate-500">Post ID: {r.externalId}</p>}
                      </div>
                    </div>
                    <div className="flex gap-2">
                      {r.externalUrl && (
                        <a className="btn-secondary px-3 py-1.5 text-xs" href={r.externalUrl} target="_blank" rel="noreferrer">
                          View post <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                      {r.status === 'failed' && r.id && (
                        <button className="btn-secondary px-3 py-1.5 text-xs" onClick={() => retry(r.id!, r.platform)}>
                          <RotateCcw className="h-3.5 w-3.5" /> Retry
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
              <div className="flex justify-end">
                <button className="btn-primary" onClick={() => setOpen(false)} disabled={busy}>Done</button>
              </div>
            </>
          )}
        </div>
      </Modal>
    </div>
  );
}
