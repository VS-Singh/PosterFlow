'use client';
import { useState } from 'react';
import Link from 'next/link';
import { Eye, EyeOff } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { api } from '@/lib/api-client';
import { passwordProblem } from '@/lib/login-id';
import { Alert, Spinner } from '@/components/ui';

export function ChangePasswordForm({ forced }: { forced: boolean }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const problem = next ? passwordProblem(next) : null;
  const mismatch = confirm.length > 0 && confirm !== next;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const p = passwordProblem(next);
    if (p) return setError(p);
    if (next !== confirm) return setError('The two new passwords don’t match.');
    setBusy(true);
    try {
      const res = await api<{ signedOut?: boolean }>('/api/account/password', { method: 'POST', json: { currentPassword: current, newPassword: next, confirmPassword: confirm } });
      setDone(true);
      if (res.signedOut) {
        setTimeout(() => window.location.assign('/login'), 1500);
        return;
      }
      setCurrent('');
      setNext('');
      setConfirm('');
      setTimeout(() => window.location.assign('/'), 1200);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    await createClient().auth.signOut();
    window.location.assign('/login');
  }

  if (done) return <Alert tone="success">Password changed. Taking you to PosterFlow…</Alert>;

  const type = show ? 'text' : 'password';
  return (
    <form onSubmit={submit} className="space-y-4">
      {error && <Alert>{error}</Alert>}
      <div>
        <label className="label" htmlFor="cur">{forced ? 'Temporary password' : 'Current password'}</label>
        <input id="cur" className="input" type={type} autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
      </div>
      <div>
        <label className="label" htmlFor="new">New password</label>
        <input id="new" className="input" type={type} autoComplete="new-password" required value={next} onChange={(e) => setNext(e.target.value)} aria-describedby="pw-rules" />
        <p id="pw-rules" className={problem ? 'mt-1 text-xs text-red-600' : 'mt-1 text-xs text-slate-500'}>{problem ?? 'At least 10 characters, with letters and numbers.'}</p>
      </div>
      <div>
        <label className="label" htmlFor="conf">Repeat new password</label>
        <input id="conf" className="input" type={type} autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        {mismatch && <p className="mt-1 text-xs text-red-600">Doesn’t match the new password.</p>}
      </div>
      <button type="button" className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-navy-950" onClick={() => setShow((v) => !v)}>
        {show ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />} {show ? 'Hide passwords' : 'Show passwords'}
      </button>
      <button className="btn-primary w-full" disabled={busy || !!problem || mismatch}>
        {busy && <Spinner />} Save new password
      </button>
      <div className="flex justify-between text-xs">
        {forced ? <span /> : <Link href="/" className="font-medium text-slate-600 hover:text-navy-950">← Back to PosterFlow</Link>}
        <button type="button" onClick={signOut} className="font-medium text-slate-600 hover:text-navy-950">Sign out</button>
      </div>
    </form>
  );
}
