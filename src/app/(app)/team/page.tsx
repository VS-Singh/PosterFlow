import { requireProfile } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { getTeam } from '@/lib/data';
import { PageHeader } from '@/components/ui';
import { ROLE_LABELS, type Role } from '@/lib/types';
import { AddMemberForm, MemberRow } from './TeamClient';

export const metadata = { title: 'Team Management' };

export default async function TeamPage() {
  const me = await requireProfile(['admin']);
  const db = await createClient();
  const [team, { data: posters }, { data: reviews }, { data: comments }, { data: roles }] = await Promise.all([
    getTeam(),
    db.from('posters').select('designer_id'),
    db.from('reviews').select('reviewer_id'),
    db.from('comments').select('author_id'),
    db.from('roles').select('*'),
  ]);
  const tally = (rows: Record<string, string>[] | null, key: string) => {
    const m = new Map<string, number>();
    for (const r of rows ?? []) m.set(r[key], (m.get(r[key]) ?? 0) + 1);
    return m;
  };
  const up = tally(posters, 'designer_id');
  const rv = tally(reviews, 'reviewer_id');
  const cm = tally(comments, 'author_id');

  return (
    <>
      <PageHeader title="Team Management" description={`${team.filter((m) => m.is_active).length} active members. Manage roles and access.`} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <ul className="card divide-y divide-gray-100">
            {team.map((m) => (
              <MemberRow key={m.id} m={m} isSelf={m.id === me.id} stats={{ uploads: up.get(m.id) ?? 0, reviews: rv.get(m.id) ?? 0, comments: cm.get(m.id) ?? 0 }} />
            ))}
          </ul>
          <div className="card p-4">
            <h2 className="mb-3 font-semibold">Roles & permissions</h2>
            <dl className="grid gap-3 sm:grid-cols-2">
              {(roles ?? []).map((r: { key: Role; description: string }) => (
                <div key={r.key} className="rounded-lg bg-gray-50 p-3">
                  <dt className="text-sm font-medium">{ROLE_LABELS[r.key]}</dt>
                  <dd className="mt-0.5 text-xs text-gray-500">{r.description}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
        <AddMemberForm />
      </div>
    </>
  );
}
