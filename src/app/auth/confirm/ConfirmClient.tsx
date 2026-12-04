'use client';
import { useEffect, useMemo, useState } from 'react';
import { createBrowserClient } from '@supabase/ssr';
import type { EmailOtpType } from '@supabase/supabase-js';
import { Alert, Spinner } from '@/components/ui';

type Phase = 'checking' | 'ready' | 'saving' | 'done' | 'invalid';

/**
 * Reads the session from an invitation / recovery link and lets the person choose a password.
 * Supports both link styles Supabase can send:
 *   #access_token=…&refresh_token=…&type=invite|recovery   (default templates)
 *   ?token_hash=…&type=invite|recovery                       (custom templates)
 */
export function ConfirmClient() {
  const supabase = useMemo(
    () =>
      createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
        auth: { detectSessionInUrl: false },
      }),
    [],
  );
  const [phase, setPhase] = useState<Phase>('checking');
  const [kind, setKind] = useState<'invite' | 'recovery'>('invite');
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');

  useEffect(() => {
    (async () => {
      const hash = new URLSearchParams(window.location.hash.slice(1));
      const query = new URLSearchParams(window.location.search);
      const type = hash.get('type') || query.get('type');
      setKind(type === 'recovery' ? 'recovery' : 'invite');

      const linkError = hash.get('error_description') || query.get('error_description');
      if (linkError) {
        setError(linkError.replace(/\+/g, ' '));
        setPhase('invalid');
        return;
      }
      let failure: string | null = null;
      if (hash.get('access_token') && hash.get('refresh_token')) {
        const { error } = await supabase.auth.setSession({ access_token: hash.get('access_token')!, refresh_token: hash.get('refresh_token')! });
        failure = error?.message ?? null;
      } else if (query.get('token_hash') && type) {
        const { error } = await supabase.auth.verifyOtp({ token_hash: query.get('token_hash')!, type: type as EmailOtpType });
        failure = error?.message ?? null;
      } else {
        failure = 'This link is incomplete.';
      }
      // Remove tokens from the address bar and history.
      window.history.replaceState(null, '', window.location.pathname);
      if (failure) {
        setError(failure);
        setPhase('invalid');
        return;
      }
      const { data } = await supabase.auth.getUser();
      setEmail(data.user?.email ?? '');
      setPhase('ready');
    })();
  }, [supabase]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (pw.length < 8) return setError('Use at least 8 characters.');
    if (pw !== pw2) return setError('The two passwords don’t match.');
    setPhase('saving');
    const { error } = await supabase.auth.updateUser({ password: pw });
    if (error) {
      setError(error.message);
      setPhase('ready');
      return;
    }
    setPhase('done');
    setTimeout(() => window.location.assign('/'), 1200);
  }

  if (phase === 'checking') {
    return (
      <p className="flex items-center justify-center gap-2 py-6 text-sm text-slate-500">
        <Spinner /> Checking your link…
      </p>
    );
  }
  if (phase === 'invalid') {
    return (
      <div className="space-y-4">
        <h1 className="text-lg font-semibold text-navy-950">This link can’t be used</h1>
        <Alert>{error ?? 'The link is invalid.'}</Alert>
        <p className="text-sm text-slate-600">Links work once and expire after a while. Ask your PosterFlow admin to send a new invitation or password reset.</p>
        <a href="/login" className="btn-secondary w-full">Go to sign in</a>
      </div>
    );
  }
  if (phase === 'done') {
    return (
      <div className="space-y-3 text-center">
        <h1 className="text-lg font-semibold text-navy-950">Password saved</h1>
        <p className="text-sm text-slate-600">Taking you to PosterFlow…</p>
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold text-navy-950">{kind === 'recovery' ? 'Choose a new password' : 'Welcome to PosterFlow'}</h1>
        <p className="mt-1 text-sm text-slate-500">
          {kind === 'recovery' ? 'Set a new password for ' : 'Set a password to finish creating your account '}
          {email && <strong className="text-slate-700">{email}</strong>}.
        </p>
      </div>
      {error && <Alert>{error}</Alert>}
      <div>
        <label className="label" htmlFor="pw">New password</label>
        <input id="pw" className="input" type="password" autoComplete="new-password" minLength={8} required value={pw} onChange={(e) => setPw(e.target.value)} />
      </div>
      <div>
        <label className="label" htmlFor="pw2">Repeat password</label>
        <input id="pw2" className="input" type="password" autoComplete="new-password" minLength={8} required value={pw2} onChange={(e) => setPw2(e.target.value)} />
      </div>
      <button className="btn-primary w-full" disabled={phase === 'saving'}>
        {phase === 'saving' && <Spinner />} Save password
      </button>
    </form>
  );
}
