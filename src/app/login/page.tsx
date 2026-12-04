import { CheckCircle2, Clapperboard, Images, Trophy } from 'lucide-react';
import { LoginForm } from './LoginForm';

export const metadata = { title: 'Sign in' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const configured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="flex flex-col bg-white">
        {/* Brand bar on small screens */}
        <div className="bg-navy-900 px-6 py-4 lg:hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/getsetfix-logo.png" alt="GetSetFix" className="h-auto w-32" />
        </div>
        <div className="flex flex-1 items-center justify-center px-6 py-12">
          <div className="w-full max-w-sm">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-600">GetSetFix PosterFlow</p>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight">Sign in to your team</h1>
            <p className="mt-1 text-sm text-slate-500">Upload, review and approve posters and videos in one place.</p>
            <div className="mt-8">
              {configured ? (
                <LoginForm next={next && next.startsWith('/') && !next.startsWith('//') ? next : '/'} />
              ) : (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                  Supabase is not configured. Copy <code>.env.example</code> to <code>.env.local</code> and fill in your Supabase URL and keys, then
                  restart the server.
                </div>
              )}
            </div>
            <p className="mt-6 text-xs text-slate-400">Accounts are created by your admin. Ask them if you need access.</p>
          </div>
        </div>
      </div>

      <div className="relative hidden overflow-hidden bg-navy-900 lg:block">
        <div className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-brand-500/15 blur-3xl" aria-hidden />
        <div className="pointer-events-none absolute -bottom-32 -left-20 h-80 w-80 rounded-full bg-brand-500/10 blur-3xl" aria-hidden />
        <div className="relative flex h-full flex-col justify-between p-12 text-white">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/getsetfix-logo.png" alt="GetSetFix" className="h-auto w-52" />
          <div>
            <p className="text-3xl font-semibold leading-snug">
              From upload to Final Four,
              <br />
              <span className="text-brand-500">one clear workflow.</span>
            </p>
            <ul className="mt-8 space-y-3 text-sm text-navy-100">
              {[
                [Images, 'Upload posters and videos straight to Google Drive'],
                [CheckCircle2, 'Reviewers mark PASS, FAIL or SUGGESTION'],
                [Trophy, 'The manager approves and picks the Final Four'],
                [Clapperboard, 'Track everything on one dashboard'],
              ].map(([Icon, text], i) => {
                const I = Icon as typeof Images;
                return (
                  <li key={i} className="flex items-center gap-3">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10">
                      <I className="h-4 w-4 text-brand-500" />
                    </span>
                    {text as string}
                  </li>
                );
              })}
            </ul>
          </div>
          <p className="text-xs text-navy-300">New Upload → Under Review → Manager Approval → Final Four → Published</p>
        </div>
      </div>
    </div>
  );
}
