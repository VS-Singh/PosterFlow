'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, XCircle, FlaskConical, Unplug, FolderCheck } from 'lucide-react';
import { Alert, Spinner } from '@/components/ui';
import { ConfirmDialog } from '@/components/Modal';
import { api } from '@/lib/api-client';

export function FolderForm({ current }: { current: string | null }) {
  const router = useRouter();
  const [value, setValue] = useState(current ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const res = await api<{ folder: { id: string; name: string } }>('/api/drive/folder', { method: 'POST', json: { folderId: value } });
      setOk(`Folder “${res.folder.name}” verified and saved. Now run the connection test.`);
      setValue(res.folder.id);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-2">
      <label className="label" htmlFor="folder">Destination folder ID or URL</label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          id="folder"
          className="input font-mono text-xs"
          placeholder="https://drive.google.com/drive/folders/1AbC…  or  1AbC…"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          required
        />
        <button className="btn-primary shrink-0" disabled={busy}>
          {busy ? <Spinner /> : <FolderCheck className="h-4 w-4" />} Verify & save
        </button>
      </div>
      {error && <Alert>{error}</Alert>}
      {ok && <Alert tone="success">{ok}</Alert>}
    </form>
  );
}

export function TestButton({ disabled }: { disabled: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string; steps: string[] } | null>(null);

  async function run() {
    setBusy(true);
    setResult(null);
    try {
      const res = await fetch('/api/drive/test', { method: 'POST' });
      const data = await res.json().catch(() => ({ ok: false, message: `Request failed (${res.status})`, steps: [] }));
      setResult({ ok: !!data.ok, message: data.message ?? data.error ?? 'Unknown result', steps: data.steps ?? [] });
      router.refresh();
    } catch {
      setResult({ ok: false, message: 'Could not reach the server.', steps: [] });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <button className="btn-primary" onClick={run} disabled={busy || disabled}>
        {busy ? <Spinner /> : <FlaskConical className="h-4 w-4" />} {busy ? 'Testing upload & retrieval…' : 'Run upload & retrieval test'}
      </button>
      {result && (
        <div className={`rounded-lg border p-3 text-sm ${result.ok ? 'border-emerald-200 bg-emerald-50' : 'border-red-200 bg-red-50'}`}>
          <p className={`flex items-center gap-2 font-medium ${result.ok ? 'text-emerald-800' : 'text-red-800'}`}>
            {result.ok ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />} {result.message}
          </p>
          {result.steps.length > 0 && (
            <ol className="mt-2 list-decimal space-y-0.5 pl-6 text-xs text-gray-700">
              {result.steps.map((s) => <li key={s}>{s}</li>)}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}

export function DisconnectButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  return (
    <div>
      <button
        className="btn-secondary text-red-700 hover:bg-red-50"
        disabled={busy}
        onClick={() => setAsking(true)}
      >
        {busy ? <Spinner /> : <Unplug className="h-4 w-4" />} Disconnect
      </button>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
      <ConfirmDialog
        open={asking}
        title="Disconnect Google Drive?"
        message="Poster and video uploads, previews and downloads will stop until Drive is reconnected. Files already in Drive are not deleted."
        confirmLabel="Disconnect"
        busy={busy}
        onCancel={() => setAsking(false)}
        onConfirm={async () => {
          setBusy(true);
          try {
            await api('/api/drive/disconnect', { method: 'POST' });
            setAsking(false);
            router.refresh();
          } catch (e) {
            setAsking(false);
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      />
    </div>
  );
}
