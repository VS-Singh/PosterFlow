'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, XCircle, Lightbulb } from 'lucide-react';
import { Alert, Spinner, cx } from '@/components/ui';
import { api } from '@/lib/api-client';
import type { PosterStatus, Review, Role, Verdict } from '@/lib/types';

const CHECKLISTS: Record<string, string[]> = {
  social_media_manager: ['Caption', 'Content accuracy', 'Hashtags', 'Platform suitability'],
  graphics_reviewer: ['Typography', 'Alignment', 'Colours', 'Image quality', 'Brand consistency'],
};

export function ReviewPanel({
  posterId,
  role,
  version,
  apiBase,
  onDone,
}: {
  posterId: string;
  role: Role;
  version: number;
  /** Optional API base (e.g. /api/videos/<id>). Defaults to the poster endpoint. */
  apiBase?: string;
  /** Called with the saved review; when given, the page is not reloaded. */
  onDone?: (res: { review: Review; status: PosterStatus }) => void;
}) {
  const router = useRouter();
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [reason, setReason] = useState('');
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const items = CHECKLISTS[role] ?? [];

  async function submit() {
    if (!verdict) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ review: Review; status: PosterStatus }>(`${apiBase ?? `/api/posters/${posterId}`}/reviews`, {
        method: 'POST',
        json: { verdict, reason, checklist: checks },
      });
      setDone(`Your ${verdict.toUpperCase()} review for version ${version} was saved.`);
      setVerdict(null);
      setReason('');
      setChecks({});
      if (onDone) onDone(res);
      else router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const options: { v: Verdict; label: string; icon: typeof CheckCircle2; cls: string }[] = [
    { v: 'pass', label: 'PASS', icon: CheckCircle2, cls: 'border-emerald-500 bg-emerald-50 text-emerald-700' },
    { v: 'fail', label: 'FAIL', icon: XCircle, cls: 'border-red-500 bg-red-50 text-red-700' },
    { v: 'suggestion', label: 'SUGGESTION', icon: Lightbulb, cls: 'border-amber-500 bg-amber-50 text-amber-800' },
  ];

  return (
    <div className="card p-4">
      <h3 className="font-semibold">Your review · v{version}</h3>
      <p className="mb-3 text-xs text-gray-500">Reviewer verdicts are recommendations. The manager makes the final decision.</p>
      {done && <div className="mb-3"><Alert tone="success">{done}</Alert></div>}
      {error && <div className="mb-3"><Alert>{error}</Alert></div>}

      {items.length > 0 && (
        <div className="mb-3 grid grid-cols-2 gap-1.5">
          {items.map((i) => (
            <label key={i} className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" className="h-4 w-4 rounded border-gray-300" checked={!!checks[i]} onChange={(e) => setChecks({ ...checks, [i]: e.target.checked })} />
              {i}
            </label>
          ))}
        </div>
      )}

      <div className="grid grid-cols-3 gap-2">
        {options.map(({ v, label, icon: Icon, cls }) => (
          <button
            key={v}
            type="button"
            onClick={() => setVerdict(v)}
            className={cx('flex flex-col items-center gap-1 rounded-xl border-2 px-2 py-3 text-xs font-semibold transition', verdict === v ? cls : 'border-gray-200 text-gray-600 hover:border-gray-300')}
          >
            <Icon className="h-5 w-5" /> {label}
          </button>
        ))}
      </div>

      {verdict && (
        <div className="mt-3 space-y-2">
          <label className="label">
            {verdict === 'pass' ? 'Comment (optional)' : verdict === 'fail' ? 'Reason for FAIL (required)' : 'Suggested improvements (required)'}
          </label>
          <textarea
            className="input min-h-[90px]"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={verdict === 'fail' ? 'Explain why this design should not go ahead…' : verdict === 'suggestion' ? 'Describe what should be improved…' : 'Looks good because…'}
          />
          <button className="btn-primary w-full" onClick={submit} disabled={busy || (verdict !== 'pass' && !reason.trim())}>
            {busy && <Spinner />} Submit {verdict.toUpperCase()}
          </button>
        </div>
      )}
    </div>
  );
}
