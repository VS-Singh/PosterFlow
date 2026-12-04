import { redirect } from 'next/navigation';
import { getAccess, accessMigrated } from '@/lib/access';
import { AdminTabs } from './AdminTabs';

/** Admin Settings: visible to members who can manage the team, integrations or settings. */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const access = await getAccess();
  if (!access) redirect('/login');
  const { perms, profile } = access;
  if (!perms.has('manage_team') && !perms.has('manage_integrations') && !perms.has('manage_settings')) redirect('/?denied=1');
  const migrated = await accessMigrated();
  const tabs = [
    { href: '/admin', label: 'Overview', show: perms.has('manage_settings') || perms.has('manage_team') },
    { href: '/admin/users', label: 'Team members', show: perms.has('manage_team') },
    { href: '/admin/permissions', label: 'Roles & permissions', show: profile.role === 'super_admin' || perms.has('manage_team') },
    { href: '/admin/integrations', label: 'Integrations', show: perms.has('manage_integrations') },
    { href: '/admin/backups', label: 'Backups & Drive', show: perms.has('manage_settings') },
    { href: '/admin/audit', label: 'Audit log', show: perms.has('manage_settings') },
  ].filter((t) => t.show);

  return (
    <div>
      <div className="mb-5">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-600">Admin Settings</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-navy-950">Portal management</h1>
      </div>
      {!migrated && (
        <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <strong>Access management isn’t set up yet.</strong> Run <code className="font-mono">supabase/migrations/0004_role_values.sql</code>, then{' '}
          <code className="font-mono">0005_access_audit_social.sql</code>, in the Supabase SQL Editor (two separate runs). Until then the portal keeps its original
          rules.
        </div>
      )}
      <AdminTabs tabs={tabs.map(({ href, label }) => ({ href, label }))} />
      {children}
    </div>
  );
}
