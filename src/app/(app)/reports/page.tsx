import { requirePagePermission } from '@/lib/access';
import { createClient } from '@/lib/supabase/server';
import { getTeam } from '@/lib/data';
import { dayKey, monthKey } from '@/lib/time';
import { ActivityList, type ActivityRow } from '@/components/ActivityList';
import { PageHeader } from '@/components/ui';
import { CREATOR_ROLES, ROLE_LABELS } from '@/lib/types';

export const metadata = { title: 'Reports & Activity' };

export default async function ReportsPage() {
  await requirePagePermission('view_reports');
  const db = await createClient();
  const since = new Date(Date.now() - 365 * 86400000).toISOString();

  const [team, { data: posters }, { data: reviews }, { data: decisions }, { data: published }, { data: activity }] = await Promise.all([
    getTeam(),
    db.from('posters').select('id,title,designer_id,created_at,status').gte('created_at', since),
    db.from('reviews').select('reviewer_id,verdict,created_at').gte('created_at', since),
    db.from('manager_decisions').select('action,created_at').gte('created_at', since),
    db.from('publishing_records').select('published_at').eq('status', 'published').gte('published_at', since),
    db.from('activity_logs').select('*').order('created_at', { ascending: false }).limit(100),
  ]);

  // ---- Daily uploads, last 30 days ----
  const days: string[] = [];
  for (let i = 29; i >= 0; i--) days.push(dayKey(new Date(Date.now() - i * 86400000)));
  const perDay = new Map(days.map((d) => [d, 0]));
  for (const p of posters ?? []) {
    const k = dayKey(p.created_at);
    if (perDay.has(k)) perDay.set(k, perDay.get(k)! + 1);
  }
  const maxDay = Math.max(1, ...perDay.values());
  const today = days[days.length - 1];
  const todayCount = perDay.get(today) ?? 0;
  const last30 = [...perDay.values()].reduce((a, b) => a + b, 0);

  // ---- Monthly summary ----
  type Month = { uploads: number; reviews: number; pass: number; fail: number; suggestion: number; approved: number; rejected: number; published: number };
  const months = new Map<string, Month>();
  const m = (k: string) => {
    if (!months.has(k)) months.set(k, { uploads: 0, reviews: 0, pass: 0, fail: 0, suggestion: 0, approved: 0, rejected: 0, published: 0 });
    return months.get(k)!;
  };
  for (const p of posters ?? []) m(monthKey(p.created_at)).uploads++;
  for (const r of reviews ?? []) {
    const row = m(monthKey(r.created_at));
    row.reviews++;
    row[r.verdict as 'pass' | 'fail' | 'suggestion']++;
  }
  for (const d of decisions ?? []) {
    if (d.action === 'approve') m(monthKey(d.created_at)).approved++;
    if (d.action === 'reject') m(monthKey(d.created_at)).rejected++;
  }
  for (const p of published ?? []) if (p.published_at) m(monthKey(p.published_at)).published++;
  const monthRows = [...months.entries()].sort((a, b) => b[0].localeCompare(a[0]));

  // ---- Per member ----
  const people = new Map(team.map((t) => [t.id, t]));
  const titles = new Map((posters ?? []).map((p) => [p.id, p.title]));
  const memberRows = team.map((t) => ({
    t,
    uploads: (posters ?? []).filter((p) => p.designer_id === t.id).length,
    uploadsToday: (posters ?? []).filter((p) => p.designer_id === t.id && dayKey(p.created_at) === today).length,
    reviews: (reviews ?? []).filter((r) => r.reviewer_id === t.id).length,
  }));

  const fmtMonth = (k: string) => new Date(k + '-01T12:00:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

  return (
    <>
      <PageHeader title="Reports & Activity History" description="Daily and monthly performance of the poster pipeline." />

      <div className="mb-6 grid gap-6 lg:grid-cols-3">
        <section className="card p-5 lg:col-span-2">
          <div className="mb-4 flex items-end justify-between">
            <div>
              <h2 className="font-semibold">Posters uploaded per day</h2>
              <p className="text-xs text-gray-500">Last 30 days · {last30} total</p>
            </div>
            <div className="text-right">
              <p className="text-xs text-gray-500">Today</p>
              <p className="text-2xl font-semibold tabular-nums">{todayCount}</p>
            </div>
          </div>
          <div className="relative">
            <div className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-gray-200" />
            <span className="absolute -top-2 right-0 bg-white pl-1 text-[10px] text-gray-400">{maxDay}</span>
            <div className="flex h-44 items-end gap-[2px] border-b border-gray-300" role="img" aria-label="Bar chart of posters uploaded per day for the last 30 days">
              {days.map((d) => {
                const v = perDay.get(d) ?? 0;
                return (
                  <div key={d} className="group relative flex h-full flex-1 items-end" title={`${d}: ${v} poster${v === 1 ? '' : 's'}`}>
                    <div
                      className="w-full rounded-t bg-indigo-600 transition-colors group-hover:bg-indigo-800"
                      style={{ height: v ? `${(v / maxDay) * 100}%` : 0, minHeight: v ? 4 : 0 }}
                    />
                    <span className="pointer-events-none absolute -top-7 left-1/2 z-10 hidden -translate-x-1/2 whitespace-nowrap rounded bg-gray-900 px-1.5 py-0.5 text-[11px] text-white group-hover:block">
                      {d.slice(5)} · {v}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="mt-1 flex justify-between text-[10px] text-gray-400">
              <span>{days[0].slice(5)}</span>
              <span>{days[15].slice(5)}</span>
              <span>Today</span>
            </div>
          </div>
        </section>

        <section className="card p-5">
          <h2 className="mb-3 font-semibold">Team today</h2>
          <ul className="space-y-2 text-sm">
            {memberRows.map(({ t, uploadsToday, uploads, reviews: rv }) => (
              <li key={t.id} className="flex items-center justify-between gap-2">
                <span className="truncate">
                  {t.full_name} <span className="text-xs text-gray-400">· {ROLE_LABELS[t.role]}</span>
                </span>
                <span className="shrink-0 text-xs text-gray-600 tabular-nums">
                  {CREATOR_ROLES.includes(t.role) ? `${uploadsToday} today · ${uploads} total` : `${rv} reviews`}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="card mb-6 overflow-x-auto">
        <h2 className="px-5 pt-5 font-semibold">Monthly summary</h2>
        <table className="mt-3 w-full min-w-[720px] text-sm">
          <thead className="border-y border-gray-100 bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
            <tr>
              {['Month', 'Uploads', 'Reviews', 'PASS', 'FAIL', 'Suggestions', 'Approved', 'Rejected', 'Published'].map((h) => (
                <th key={h} className={`px-5 py-2 font-medium ${h === 'Month' ? '' : 'text-right'}`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {monthRows.length === 0 && (
              <tr><td colSpan={9} className="px-5 py-6 text-gray-500">No data yet.</td></tr>
            )}
            {monthRows.map(([k, r]) => (
              <tr key={k}>
                <td className="px-5 py-2 font-medium">{fmtMonth(k)}</td>
                {[r.uploads, r.reviews, r.pass, r.fail, r.suggestion, r.approved, r.rejected, r.published].map((v, i) => (
                  <td key={i} className="px-5 py-2 text-right tabular-nums">{v}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h2 className="px-5 pt-5 font-semibold">Activity history</h2>
        <p className="px-5 text-xs text-gray-500">Latest 100 events</p>
        <ActivityList rows={(activity ?? []) as ActivityRow[]} people={people} posterTitles={titles} />
      </section>
    </>
  );
}
