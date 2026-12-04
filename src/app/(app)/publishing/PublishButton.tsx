'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Send } from 'lucide-react';
import { Spinner } from '@/components/ui';
import { api } from '@/lib/api-client';

export function PublishButton({ recordId, endpoint }: { recordId: string; /** Defaults to the poster publishing route. */ endpoint?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function publish() {
    setBusy(true);
    setError(null);
    try {
      await api(endpoint ?? `/api/publishing/${recordId}`, { method: 'POST', json: { postUrl: url } });
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button className="btn-primary w-full text-xs" onClick={() => setOpen(true)}>
        <Send className="h-3.5 w-3.5" /> Mark as published
      </button>
    );
  }
  return (
    <div className="space-y-2">
      <input className="input text-xs" placeholder="Post link (optional)" value={url} onChange={(e) => setUrl(e.target.value)} />
      <div className="flex gap-2">
        <button className="btn-primary flex-1 text-xs" onClick={publish} disabled={busy}>
          {busy && <Spinner />} Confirm
        </button>
        <button className="btn-ghost text-xs" onClick={() => setOpen(false)} disabled={busy}>Cancel</button>
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}
