'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Spinner, cx } from './ui';
import { ConfirmDialog } from './Modal';
import { toast } from './Toaster';
import { api } from '@/lib/api-client';

/**
 * Small button that POSTs JSON, shows loading + inline error, then refreshes the page.
 * Pass `confirm` to ask before running a destructive action.
 */
export function ActionButton({
  url,
  body,
  children,
  className = 'btn-secondary',
  disabled,
  title,
  confirm,
  successMessage,
}: {
  url: string;
  body: unknown;
  children: React.ReactNode;
  className?: string;
  disabled?: boolean;
  title?: string;
  confirm?: { title: string; message: React.ReactNode; confirmLabel?: string };
  successMessage?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  async function run() {
    setBusy(true);
    setError(null);
    try {
      await api(url, { method: 'POST', json: body });
      setAsking(false);
      if (successMessage) toast(successMessage);
      router.refresh();
    } catch (e) {
      setAsking(false);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="w-full">
      <button className={cx(className, 'w-full')} disabled={busy || disabled} title={title} onClick={() => (confirm ? setAsking(true) : run())}>
        {busy && <Spinner />} {children}
      </button>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
      {confirm && (
        <ConfirmDialog
          open={asking}
          title={confirm.title}
          message={confirm.message}
          confirmLabel={busy ? 'Working…' : confirm.confirmLabel}
          busy={busy}
          onConfirm={run}
          onCancel={() => setAsking(false)}
        />
      )}
    </div>
  );
}
