import { ConfirmClient } from './ConfirmClient';

export const metadata = { title: 'Set your password' };

/** Landing page for invitation and password-reset links (public). */
export default function ConfirmPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-sm">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/getsetfix-logo.png" alt="GetSetFix" className="mx-auto mb-6 h-auto w-36 rounded-lg bg-navy-900 p-2" />
        <div className="card p-6">
          <ConfirmClient />
        </div>
      </div>
    </div>
  );
}
