import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { displayLogin } from '@/lib/login-id';
import { ChangePasswordForm } from './ChangePasswordForm';

export const metadata = { title: 'Change password' };
export const dynamic = 'force-dynamic';

/** Change your own password. Members with a temporary password are sent here until they do. */
export default async function ChangePasswordPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login?next=%2Faccount%2Fpassword');
  const forced = user.app_metadata?.must_change_password === true;

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-sm">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/getsetfix-logo.png" alt="GetSetFix" className="mx-auto mb-6 h-auto w-36 rounded-lg bg-navy-900 p-2" />
        <div className="card p-6">
          <h1 className="text-lg font-semibold text-navy-950">{forced ? 'Choose your own password' : 'Change your password'}</h1>
          <p className="mt-1 text-sm text-slate-500">
            {forced
              ? 'You signed in with a temporary password from your admin. Replace it to continue to PosterFlow.'
              : 'Enter your current password, then your new one.'}{' '}
            <span className="text-slate-700">Signed in as <strong>{displayLogin(user.email ?? '')}</strong>.</span>
          </p>
          <div className="mt-5">
            <ChangePasswordForm forced={forced} />
          </div>
        </div>
      </div>
    </div>
  );
}
