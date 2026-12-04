import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Users, UserCheck, MailQuestion, UserX, ShieldCheck, LogIn } from 'lucide-react';
import { getAccess } from '@/lib/access';
import { listMembers } from '@/lib/team';
import { auditLabel, auditSummary, recentAudit } from '@/lib/audit';
import { timeAgo } from '@/lib/time';
import { Avatar, StatCard } from '@/components/ui';
import { ROLE_LABELS, type Role } from '@/lib/types';

export const metadata = { title: 'Admin Settings' };

export default async function AdminOverview() {
  const access = await getAccess();
  if (!access) redirect('/login');
  if (!access.perms.has('manage_settings') && !access.perms.has('manage_team')) redirect('/admin/integrations');

  const [members, audit] = await Promise.all([listMembers(), recentAudit(12)]);
  const active = members.filter((m) => m.is_active && !m.pending_invite).length;
  const pending = members.filter((m) => m.pending_invite && m.is_active).length;
  const disabled = members.filter((m) => !m.is_active).length;
  const byRole = (Object.keys(ROLE_LABELS) as Role[]).map((r) => ({ role: r, n: members.filter((m) => m.role === r).length }));
  const maxRole = Math.max(1, ...byRole.map((r) => r.n));
  const recentLogins = [...members].filter((m) => m.last_sign_in_at).sort((a, b) => (b.last_sign_in_at ?? '').localeCompare(a.last_sign_in_at ?? '')).slice(0, 8);
  const people = new Map(members.map((m) => [m.id, m]));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Total users" value={members.length} icon={<Users className="h-5 w-5" />} tone="dark" />
        <StatCard label="Active users" value={active} icon={<UserCheck className="h-5 w-5" />} tone="green" />
        <StatCard label="Pending invitations" value={pending} icon={<MailQuestion className="h-5 w-5" />} tone="amber" />
        <StatCard label="Disabled accounts" value={disabled} icon={<UserX className="h-5 w-5" />} tone="red" />
      </div>

      <div className="grid gap-6 md:grid-cols-2 2xl:grid-cols-3">
        <section className="card p-5">
          <h2 className="mb-4 flex items-center gap-2 font-semibold text-navy-950"><ShieldCheck className="h-4 w-4 text-brand-600" /> Role distribution</h2>
          <ul className="space-y-3">
            {byRole.map(({ role, n }) => (
              <li key={role}>
                <div className="mb-1 flex justify-between text-sm">
                  <span className="text-slate-700">{ROLE_LABELS[role]}</span>
                  <span className="font-semibold tabular-nums text-navy-950">{n}</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-100" aria-hidden>
                  <div className="h-full rounded-full bg-navy-800" style={{ width: `${(n / maxRole) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
          {access.perms.has('manage_team') && (
            <Link href="/admin/users" className="btn-secondary mt-4 w-full">Manage team members</Link>
          )}
        </section>

        <section className="card p-5">
          <h2 className="mb-3 flex items-center gap-2 font-semibold text-navy-950"><LogIn className="h-4 w-4 text-brand-600" /> Recent user activity</h2>
          {recentLogins.length === 0 ? (
            <p className="text-sm text-slate-500">No sign-ins recorded yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {recentLogins.map((m) => (
                <li key={m.id} className="flex items-center gap-3 py-2">
                  <Avatar name={m.full_name} color={m.avatar_color} size={28} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{m.full_name}</p>
                    <p className="truncate text-xs text-slate-500">{ROLE_LABELS[m.role]}</p>
                  </div>
                  <span className="shrink-0 text-xs text-slate-500" suppressHydrationWarning>signed in {timeAgo(m.last_sign_in_at!)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card p-5">
          <h2 className="mb-3 font-semibold text-navy-950">Recent administrative actions</h2>
          {audit.length === 0 ? (
            <p className="text-sm text-slate-500">Nothing recorded yet. Approvals, deletions, role changes, account changes and social publishing appear here.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {audit.map((a) => (
                <li key={a.id} className="py-2 text-sm">
                  <p className="font-medium text-navy-950">{auditLabel(a.action)}</p>
                  <p className="truncate text-xs text-slate-500">{auditSummary(a)}</p>
                  <p className="text-[11px] text-slate-400" suppressHydrationWarning>
                    {(a.actor_id && people.get(a.actor_id)?.full_name) || 'Someone'} · {timeAgo(a.created_at)}
                  </p>
                </li>
              ))}
            </ul>
          )}
          {access.perms.has('manage_settings') && (
            <Link href="/admin/audit" className="btn-secondary mt-3 w-full">Open audit log</Link>
          )}
        </section>
      </div>
    </div>
  );
}
