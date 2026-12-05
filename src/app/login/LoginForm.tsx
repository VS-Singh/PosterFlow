'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { Alert, Spinner } from '@/components/ui';
import { toAuthEmail } from '@/lib/login-id';

export function LoginForm({ next }: { next: string }) {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const authEmail = toAuthEmail(email);
    if (!authEmail) {
      setLoading(false);
      setError('Enter your email address or login ID.');
      return;
    }
    const { error } = await createClient().auth.signInWithPassword({ email: authEmail, password });
    if (error) {
      setLoading(false);
      setError(
        /invalid login/i.test(error.message)
          ? 'Incorrect email/login ID or password.'
          : /banned/i.test(error.message)
            ? 'Your account has been deactivated. Contact your admin.'
            : error.message,
      );
      return;
    }
    router.replace(next);
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {error && <Alert>{error}</Alert>}
      <div>
        <label className="label" htmlFor="email">Email or login ID</label>
        <input id="email" type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} required className="input" value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      <div>
        <label className="label" htmlFor="password">Password</label>
        <input id="password" type="password" autoComplete="current-password" required className="input" value={password} onChange={(e) => setPassword(e.target.value)} />
      </div>
      <button type="submit" className="btn-primary w-full py-2.5" disabled={loading}>
        {loading && <Spinner />} {loading ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  );
}
