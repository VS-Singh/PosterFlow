'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { BadgeCheck, RotateCcw, Ban, Trophy, MinusCircle } from 'lucide-react';
import { Alert, Spinner } from '@/components/ui';
import { ConfirmDialog } from '@/components/Modal';
import { api } from '@/lib/api-client';
import type { ManagerAction, ManagerDecision, PosterStatus } from '@/lib/types';

export function ManagerPanel({
  posterId,
  status,
  finalFourCount,
  apiBase,
  noun = 'poster',
  onDone,
  allow = { approve: true, reject: true },
}: {
  posterId: string;
  status: PosterStatus;
  finalFourCount: number;
  /** Optional API base (e.g. /api/videos/<id>). Defaults to the poster endpoint. */
  apiBase?: string;
  /** Word used in messages: "poster" (default) or "video". */
  noun?: string;
  /** Called with the new status; when given, the page is not reloaded. */
  onDone?: (res: { status: PosterStatus; decision: ManagerDecision | null }) => void;
  /** Which decisions this member may make (the API enforces the same rules). */
  allow?: { approve: boolean; reject: boolean };
}) {
  const Noun = noun.charAt(0).toUpperCase() + noun.slice(1);
  const router = useRouter();
  const [pending, setPending] = useState<ManagerAction | null>(null);
  const [noteFor, setNoteFor] = useState<ManagerAction | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  async function run(action: ManagerAction, withNote = '') {
    setPending(action);
    setError(null);
    setSuccess(null);
    try {
      const res = await api<{ status: PosterStatus; decision: ManagerDecision | null }>(`${apiBase ?? `/api/posters/${posterId}`}/decision`, {
        method: 'POST',
        json: { action, note: withNote },
      });
      setSuccess(
        {
          approve: `${Noun} approved.`,
          request_changes: `Changes requested – the designer has been notified in the ${noun} feed.`,
          reject: `${Noun} rejected. It stays available for reference but can never be published.`,
          select_final_four: 'Added to the Final Four.',
          unselect_final_four: 'Removed from the Final Four.',
        }[action],
      );
      setNoteFor(null);
      setNote('');
      if (onDone) onDone({ status: res.status, decision: res.decision ?? null });
      else router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(null);
    }
  }

  if (status === 'published') {
    return (
      <div className="card p-4">
        <h3 className="font-semibold">Manager decision</h3>
        <p className="mt-1 text-sm text-gray-500">This {noun} has been published. No further decisions are possible.</p>
      </div>
    );
  }

  const needsNote = noteFor === 'request_changes' || noteFor === 'reject';

  return (
    <div className="card border-gray-900/10 p-4 ring-1 ring-gray-900/5">
      <h3 className="font-semibold">Manager decision</h3>
      <p className="mb-3 text-xs text-gray-500">You have final authority. Final Four slots used: {finalFourCount}/4.</p>
      {success && <div className="mb-3"><Alert tone="success">{success}</Alert></div>}
      {error && <div className="mb-3"><Alert>{error}</Alert></div>}

      <div className="grid grid-cols-2 gap-2">
        <button className="btn-primary" disabled={!allow.approve || !!pending || status === 'manager_approved' || status === 'final_four'} onClick={() => run('approve')}>
          {pending === 'approve' ? <Spinner /> : <BadgeCheck className="h-4 w-4" />} Final Approve
        </button>
        {status === 'final_four' ? (
          <button className="btn-secondary" disabled={!allow.approve || !!pending} onClick={() => setConfirmRemove(true)}>
            {pending === 'unselect_final_four' ? <Spinner /> : <MinusCircle className="h-4 w-4" />} Remove from Four
          </button>
        ) : (
          <button
            className="btn-secondary"
            disabled={!allow.approve || !!pending || status !== 'manager_approved' || finalFourCount >= 4}
            title={status !== 'manager_approved' ? `Approve the ${noun} first` : finalFourCount >= 4 ? 'Final Four is full' : ''}
            onClick={() => run('select_final_four')}
          >
            {pending === 'select_final_four' ? <Spinner /> : <Trophy className="h-4 w-4" />} Select for Final Four
          </button>
        )}
        <button className="btn-secondary" disabled={!allow.reject || !!pending || status === 'changes_required'} onClick={() => setNoteFor('request_changes')}>
          <RotateCcw className="h-4 w-4" /> Request Changes
        </button>
        <button className="btn-secondary text-red-700 hover:bg-red-50" disabled={!allow.reject || !!pending || status === 'rejected'} onClick={() => setNoteFor('reject')}>
          <Ban className="h-4 w-4" /> Reject
        </button>
      </div>

      {needsNote && (
        <div className="mt-3 space-y-2">
          <label className="label">{noteFor === 'reject' ? 'Reason for rejection' : 'What needs to change?'}</label>
          <textarea className="input min-h-[80px]" value={note} onChange={(e) => setNote(e.target.value)} autoFocus />
          <div className="flex gap-2">
            <button className={noteFor === 'reject' ? 'btn-danger flex-1' : 'btn-primary flex-1'} disabled={!note.trim() || !!pending} onClick={() => run(noteFor!, note)}>
              {pending && <Spinner />} {noteFor === 'reject' ? 'Confirm rejection' : 'Send change request'}
            </button>
            <button className="btn-ghost" onClick={() => setNoteFor(null)}>Cancel</button>
          </div>
        </div>
      )}
      <ConfirmDialog
        open={confirmRemove}
        title="Remove from the Final Four?"
        message={`This ${noun} will leave the publishing queue and go back to Manager Approved. You can select it again later.`}
        confirmLabel="Remove"
        busy={pending === 'unselect_final_four'}
        onCancel={() => setConfirmRemove(false)}
        onConfirm={async () => {
          await run('unselect_final_four');
          setConfirmRemove(false);
        }}
      />
    </div>
  );
}
