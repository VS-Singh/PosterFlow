import Link from 'next/link';
import { redirect } from 'next/navigation';
import { CheckCircle2, HardDrive, XCircle } from 'lucide-react';
import { getAccess } from '@/lib/access';
import { getDriveSettings } from '@/lib/drive';
import { decryptPages, getConnection, publicConnection } from '@/lib/meta';
import { formatDate } from '@/lib/time';
import { Alert } from '@/components/ui';
import { MetaIntegration } from './MetaIntegration';

export const metadata = { title: 'Integrations · Admin Settings' };

export default async function IntegrationsPage({ searchParams }: { searchParams: Promise<{ connected?: string; choose?: string; error?: string }> }) {
  const access = await getAccess();
  if (!access) redirect('/login');
  if (!access.perms.has('manage_integrations')) redirect('/admin');
  const sp = await searchParams;

  const [conn, drive] = await Promise.all([getConnection(), getDriveSettings().catch(() => null)]);
  const choices =
    conn?.status === 'pending_page' && conn.pending_pages_encrypted
      ? (() => {
          try {
            return decryptPages(conn.pending_pages_encrypted).map((p) => ({ id: p.id, name: p.name, picture: p.picture, instagram: p.ig?.username ?? null }));
          } catch {
            return [];
          }
        })()
      : [];
  const driveConnected = !!drive?.refresh_token_encrypted;

  return (
    <div className="space-y-6">
      {sp.error && <Alert>{sp.error}</Alert>}
      {sp.connected && <Alert tone="success">Facebook connected. Check the account details below.</Alert>}

      <MetaIntegration initial={publicConnection(conn)} initialChoices={choices} />

      <section className="card p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700"><HardDrive className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold text-navy-950">Google Drive</h2>
            {driveConnected ? (
              <p className="flex flex-wrap items-center gap-x-2 text-sm text-slate-600">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Connected{drive?.connected_email ? ` as ${drive.connected_email}` : ''}
                {drive?.folder_name && <span>· Folder: {drive.folder_name}</span>}
                {drive?.last_test_at && <span className="text-slate-400">· Last tested {formatDate(drive.last_test_at)}</span>}
              </p>
            ) : (
              <p className="flex items-center gap-2 text-sm text-slate-600"><XCircle className="h-4 w-4 text-red-500" /> Not connected. Uploads need Google Drive.</p>
            )}
          </div>
          <Link href="/settings/drive" className="btn-secondary">Manage Google Drive</Link>
        </div>
      </section>
    </div>
  );
}
