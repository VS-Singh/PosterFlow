import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getAccess } from '@/lib/access';
import { auditLabel, auditSummary, recentAudit } from '@/lib/audit';
import { createAdminClient } from '@/lib/supabase/server';
import { formatDate } from '@/lib/time';
import { Avatar, cx } from '@/components/ui';

export const metadata = { title: 'Audit log · Admin Settings' };

const CATEGORIES = [
  { key: '', label: 'Everything' },
  { key: 'user.', label: 'Accounts' },
  { key: 'permission.', label: 'Permissions' },
  { key: 'content.', label: 'Content' },
  { key: 'social.', label: 'Social publishing' },
  { key: 'integration.', label: 'Integrations' },
  { key: 'maintenance.', label: 'Backups' },
];

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ c?: string; n?: string }> }) {
  const access = await getAccess();
  if (!access) redirect('/login');
  if (!access.perms.has('manage_settings')) redirect('/admin');
  const sp = await searchParams;
  const cat = CATEGORIES.find((c) => c.key === sp.c)?.key ?? '';
  const limit = Math.min(1000, Math.max(50, Number(sp.n) || 100));

  const [rows, { data: people }] = await Promise.all([
    recentAudit(limit, cat ? { action: cat } : undefined),
    createAdminClient().from('profiles').select('id,full_name,avatar_color'),
  ]);
  const who = new Map((people ?? []).map((p) => [p.id as string, p as { full_name: string; avatar_color: string }]));
  const qs = (o: Record<string, string | number>) => '?' + new URLSearchParams(Object.entries({ c: cat, ...o }).filter(([, v]) => v !== '').map(([k, v]) => [k, String(v)])).toString();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Audit categories">
        {CATEGORIES.map((c) => (
          <Link
            key={c.key}
            href={'?' + new URLSearchParams(c.key ? { c: c.key } : {}).toString()}
            className={cx('rounded-full px-3 py-1 text-sm ring-1', c.key === cat ? 'bg-navy-900 text-white ring-navy-900' : 'bg-white text-slate-600 ring-slate-200 hover:text-navy-950')}
          >
            {c.label}
          </Link>
        ))}
      </div>

      <div className="card overflow-hidden">
        {rows.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">No entries yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {rows.map((r) => {
              const actor = r.actor_id ? who.get(r.actor_id) : undefined;
              return (
                <li key={r.id} className="flex items-start gap-3 px-4 py-3">
                  <Avatar name={actor?.full_name ?? 'System'} color={actor?.avatar_color} size={30} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm">
                      <span className="font-medium text-navy-950">{actor?.full_name ?? 'System'}</span> <span className="text-slate-600">· {auditLabel(r.action)}</span>
                    </p>
                    {auditSummary(r) && <p className="break-words text-xs text-slate-500">{auditSummary(r)}</p>}
                  </div>
                  <time className="shrink-0 text-xs text-slate-400" dateTime={r.created_at}>{formatDate(r.created_at, true)}</time>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {rows.length >= limit && limit < 1000 && (
        <div className="text-center">
          <Link href={qs({ n: limit + 100 })} className="btn-secondary" scroll={false}>Show more</Link>
        </div>
      )}
      <p className="text-xs text-slate-500">The audit log can’t be edited or deleted from PosterFlow.</p>
    </div>
  );
}
