import Link from 'next/link';
import { MessagesSquare } from 'lucide-react';
import { requireProfile } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { getTeam } from '@/lib/data';
import { formatDate } from '@/lib/time';
import { Avatar, EmptyState, PageHeader, VerdictBadge, cx } from '@/components/ui';
import { ROLE_LABELS, type Comment, type Review } from '@/lib/types';

export const metadata = { title: 'Feedback & Comments' };

const TABS = [
  { key: '', label: 'All feedback' },
  { key: 'fail', label: 'FAIL' },
  { key: 'suggestion', label: 'Suggestions' },
  { key: 'pass', label: 'PASS' },
  { key: 'comments', label: 'Comments' },
];

export default async function FeedbackPage({ searchParams }: { searchParams: Promise<{ type?: string; mine?: string }> }) {
  const profile = await requireProfile();
  const { type = '', mine } = await searchParams;
  const db = await createClient();

  // Designers default to feedback on their own posters.
  const onlyMine = mine === '1' || (mine === undefined && profile.role === 'designer');
  let posterIds: string[] | null = null;
  if (onlyMine) {
    const { data } = await db.from('posters').select('id').eq('designer_id', profile.id);
    posterIds = (data ?? []).map((p) => p.id);
  }

  const wantReviews = type !== 'comments';
  const wantComments = type === '' || type === 'comments';

  let rq = db.from('reviews').select('*').order('created_at', { ascending: false }).limit(150);
  if (['pass', 'fail', 'suggestion'].includes(type)) rq = rq.eq('verdict', type);
  if (posterIds) rq = rq.in('poster_id', posterIds.length ? posterIds : ['00000000-0000-0000-0000-000000000000']);
  let cq = db.from('comments').select('*').order('created_at', { ascending: false }).limit(150);
  if (posterIds) cq = cq.in('poster_id', posterIds.length ? posterIds : ['00000000-0000-0000-0000-000000000000']);

  const [reviews, comments, team] = await Promise.all([
    wantReviews ? rq.then((r) => (r.data ?? []) as Review[]) : Promise.resolve([] as Review[]),
    wantComments ? cq.then((r) => (r.data ?? []) as Comment[]) : Promise.resolve([] as Comment[]),
    getTeam(),
  ]);

  const ids = [...new Set([...reviews.map((r) => r.poster_id), ...comments.map((c) => c.poster_id)])];
  const { data: posters } = ids.length ? await db.from('posters').select('id,title,code,current_version').in('id', ids) : { data: [] };
  const posterMap = new Map((posters ?? []).map((p) => [p.id, p]));
  const people = new Map(team.map((m) => [m.id, m]));

  const feed = [
    ...reviews.map((r) => ({ kind: 'review' as const, at: r.created_at, id: r.id, posterId: r.poster_id, authorId: r.reviewer_id, r })),
    ...comments.map((c) => ({ kind: 'comment' as const, at: c.created_at, id: c.id, posterId: c.poster_id, authorId: c.author_id, c })),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 200);

  const href = (t: string, m?: boolean) => {
    const sp = new URLSearchParams();
    if (t) sp.set('type', t);
    sp.set('mine', (m ?? onlyMine) ? '1' : '0');
    return `/feedback?${sp.toString()}`;
  };

  return (
    <>
      <PageHeader title="Feedback & Comments" description="Every review and comment across the team, newest first." />
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1 rounded-xl bg-gray-100 p-1">
          {TABS.map((t) => (
            <Link key={t.key} href={href(t.key)} className={cx('rounded-lg px-3 py-1.5 text-sm font-medium', type === t.key ? 'bg-white shadow-sm' : 'text-gray-600 hover:text-gray-900')}>
              {t.label}
            </Link>
          ))}
        </div>
        <Link href={href(type, !onlyMine)} className="btn-secondary text-sm">
          {onlyMine ? 'Show all posters' : 'Only my posters'}
        </Link>
      </div>

      {feed.length === 0 ? (
        <EmptyState icon={<MessagesSquare className="h-10 w-10" />} title="No feedback yet">Reviews and comments will show up here.</EmptyState>
      ) : (
        <ul className="card divide-y divide-gray-100">
          {feed.map((f) => {
            const who = people.get(f.authorId);
            const p = posterMap.get(f.posterId);
            return (
              <li key={f.kind + f.id} className="flex gap-3 p-4">
                <Avatar name={who?.full_name ?? '?'} color={who?.avatar_color} size={32} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                    <span className="font-medium">{who?.full_name ?? 'Former member'}</span>
                    {who && <span className="text-xs text-gray-400">{ROLE_LABELS[who.role]}</span>}
                    {f.kind === 'review' ? <VerdictBadge verdict={f.r.verdict} /> : <span className="text-xs text-gray-500">{f.c.parent_id ? 'replied' : 'commented'}</span>}
                    <span className="text-xs text-gray-400">on</span>
                    <Link href={`/posters/${f.posterId}`} className="font-medium hover:underline">
                      {p ? `${p.code} · ${p.title}` : 'a poster'}
                    </Link>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-gray-700">
                    {f.kind === 'review' ? f.r.reason || <span className="text-gray-400">No comment</span> : f.c.body}
                  </p>
                  <p className="mt-1 text-xs text-gray-400">{formatDate(f.at, true)}</p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
