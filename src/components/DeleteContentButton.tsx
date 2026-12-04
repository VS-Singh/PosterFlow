'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Trash2 } from 'lucide-react';
import { ConfirmDialog } from './Modal';
import { toast } from './Toaster';
import { api } from '@/lib/api-client';

/** Delete a poster or video, with confirmation. The API enforces who may delete what. */
export function DeleteContentButton({ kind, id, title }: { kind: 'poster' | 'video'; id: string; title: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    try {
      const res = await api<{ code: string; driveTrashed: boolean }>(`/api/${kind}s/${id}`, { method: 'DELETE' });
      toast(`${res.code} deleted.${res.driveTrashed ? ' Its Drive folder is in the Drive trash for 30 days.' : ''}`);
      router.replace(kind === 'poster' ? '/posters' : '/videos');
      router.refresh();
    } catch (e) {
      toast((e as Error).message, 'error');
      setBusy(false);
      setOpen(false);
    }
  }

  return (
    <div className="card p-4">
      <h3 className="font-semibold text-navy-950">Delete {kind}</h3>
      <p className="mb-3 text-xs text-slate-500">Removes it from PosterFlow with its reviews and comments. Its Google Drive folder goes to the Drive trash.</p>
      <button className="btn-secondary w-full text-red-700 hover:bg-red-50" onClick={() => setOpen(true)} disabled={busy}>
        <Trash2 className="h-4 w-4" /> Delete {kind}
      </button>
      <ConfirmDialog
        open={open}
        title={`Delete “${title}”?`}
        message={`This deletes the ${kind}, all its versions, reviews and comments from PosterFlow. Its Google Drive folder is moved to the Drive trash, where it can be restored for 30 days. This is recorded in the audit log.`}
        confirmLabel={busy ? 'Deleting…' : 'Delete permanently'}
        busy={busy}
        onConfirm={run}
        onCancel={() => setOpen(false)}
      />
    </div>
  );
}
