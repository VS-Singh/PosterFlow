import { CheckCircle2, Circle, ShieldCheck, XCircle } from 'lucide-react';
import { requirePagePermission } from '@/lib/access';
import { getDriveSettings, redirectUri } from '@/lib/drive';
import { formatDate } from '@/lib/time';
import { Alert, PageHeader, cx } from '@/components/ui';
import { FolderForm, TestButton, DisconnectButton } from './DriveClient';

export const metadata = { title: 'Google Drive Settings' };

function Step({ n, done, title, children }: { n: number; done: boolean; title: string; children: React.ReactNode }) {
  return (
    <section className="card p-5">
      <div className="mb-3 flex items-center gap-3">
        {done ? <CheckCircle2 className="h-6 w-6 text-emerald-600" /> : <Circle className="h-6 w-6 text-gray-300" />}
        <h2 className="font-semibold">
          <span className="text-gray-400">Step {n} · </span>
          {title}
        </h2>
      </div>
      <div className="pl-9">{children}</div>
    </section>
  );
}

export default async function DriveSettingsPage({ searchParams }: { searchParams: Promise<{ connected?: string; error?: string }> }) {
  await requirePagePermission('manage_integrations');
  const sp = await searchParams;
  const envMissing = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'TOKEN_ENCRYPTION_KEY'].filter((k) => !process.env[k]);
  const s = await getDriveSettings();
  const connected = Boolean(s.refresh_token_encrypted);
  const hasFolder = Boolean(s.folder_id);
  const tested = Boolean(s.last_test_ok);

  return (
    <>
      <PageHeader title="Google Drive Integration" description="Posters are uploaded to a Google Drive folder you control, using the official Drive API with OAuth 2.0." />

      <div className="mb-6 space-y-3">
        {sp.connected && <Alert tone="success">Google account connected. Next, set the destination folder.</Alert>}
        {sp.error && <Alert>{sp.error}</Alert>}
        {envMissing.length > 0 && (
          <Alert tone="warning">
            Missing server environment variables: <code className="font-mono">{envMissing.join(', ')}</code>. Add them (see README) and restart the app before connecting.
          </Alert>
        )}
        <div
          className={cx(
            'flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-medium',
            tested ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-gray-200 bg-white text-gray-700',
          )}
        >
          {tested ? <ShieldCheck className="h-5 w-5" /> : <XCircle className="h-5 w-5 text-gray-400" />}
          {tested
            ? `Integration verified: a real upload and retrieval succeeded on ${formatDate(s.last_test_at!, true)}.`
            : 'Integration not verified yet. Complete all three steps.'}
        </div>
      </div>

      <div className="space-y-4">
        <Step n={1} done={connected} title="Connect a Google account">
          {connected ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-gray-600">
                Connected as <strong className="text-gray-900">{s.connected_email ?? 'unknown account'}</strong>
                {s.connected_at ? ` since ${formatDate(s.connected_at)}` : ''}.
              </p>
              <div className="flex gap-2">
                <a href="/api/drive/connect" className="btn-secondary">Reconnect</a>
                <DisconnectButton />
              </div>
            </div>
          ) : (
            <div className="space-y-3 text-sm text-gray-600">
              <p>
                You will be sent to Google to approve access. PosterFlow requests the Google Drive scope so it can write into a folder you choose.
                The refresh token is encrypted and stored only on the server – it never reaches the browser.
              </p>
              <p className="text-xs text-gray-500">
                Your OAuth client must list this redirect URI: <code className="rounded bg-gray-100 px-1 py-0.5 font-mono">{redirectUri()}</code>
              </p>
              <a href="/api/drive/connect" className={cx('btn-primary', envMissing.length > 0 && 'pointer-events-none opacity-50')}>Connect Google Drive</a>
            </div>
          )}
        </Step>

        <Step n={2} done={hasFolder} title="Choose the destination folder">
          <p className="mb-3 text-sm text-gray-600">
            Paste the folder’s ID or URL. The connected account must have <strong>Editor</strong> access to it. Sharing a folder publicly does{' '}
            <em>not</em> grant API access – PosterFlow verifies access with the Drive API before saving.
          </p>
          {hasFolder && (
            <p className="mb-3 text-sm">
              Current folder: <strong>{s.folder_name}</strong> <code className="ml-1 font-mono text-xs text-gray-500">{s.folder_id}</code>
            </p>
          )}
          {connected ? <FolderForm current={s.folder_id} /> : <p className="text-sm text-gray-400">Connect a Google account first.</p>}
          <p className="mt-3 text-xs text-gray-500">Each poster gets its own sub-folder (e.g. “PF-0012 – Diwali Sale”) that holds every version: v1_…, v2_…</p>
        </Step>

        <Step n={3} done={tested} title="Test upload & retrieval">
          <p className="mb-3 text-sm text-gray-600">
            Uploads a tiny test image into the folder, downloads it back, checks the bytes match, then deletes it.
          </p>
          {s.last_test_at && (
            <p className={cx('mb-3 text-sm', s.last_test_ok ? 'text-emerald-700' : 'text-red-700')}>
              Last test {formatDate(s.last_test_at, true)}: {s.last_test_ok ? 'passed' : 'failed'} – {s.last_test_message}
            </p>
          )}
          <TestButton disabled={!connected || !hasFolder} />
        </Step>
      </div>
    </>
  );
}
