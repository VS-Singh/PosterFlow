import { notFound } from 'next/navigation';
import { redirect } from 'next/navigation';
import { getAccess, permList } from '@/lib/access';
import { loadSocialPanel } from '@/lib/social';
import { createClient } from '@/lib/supabase/server';
import { getTeam } from '@/lib/data';
import type { Comment, ManagerDecision, PosterOverview, PosterVersion, Review } from '@/lib/types';
import { PosterDetailView } from './PosterDetailView';

export default async function PosterDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const access = await getAccess();
  if (!access) redirect('/login');
  const { profile, perms } = access;
  const db = await createClient();

  const { data: poster } = await db.from('poster_overview').select('*').eq('id', id).maybeSingle<PosterOverview>();
  if (!poster) notFound();

  const [{ data: versions }, { data: reviews }, { data: comments }, { data: decisions }, team, { data: openBatch }] = await Promise.all([
    db.from('poster_versions').select('*').eq('poster_id', id).order('version_number'),
    db.from('reviews').select('*').eq('poster_id', id).order('created_at', { ascending: false }),
    db.from('comments').select('*').eq('poster_id', id).order('created_at'),
    db.from('manager_decisions').select('*').eq('poster_id', id).order('created_at', { ascending: false }),
    getTeam(),
    db.from('publishing_batches').select('id').eq('status', 'open').maybeSingle(),
  ]);

  // Final Four count and slides are independent of the lists above, so they run together too.
  const vers = (versions ?? []) as PosterVersion[];
  const current = vers.find((v) => v.version_number === poster.current_version);
  const [countRes, slideRes] = await Promise.all([
    openBatch
      ? db.from('publishing_records').select('id', { count: 'exact', head: true }).eq('batch_id', openBatch.id)
      : Promise.resolve({ count: 0 }),
    current
      ? db.from('poster_slides').select('slide_number,file_name').eq('version_id', current.id).order('slide_number')
      : Promise.resolve({ data: [] as { slide_number: number; file_name: string }[] }),
  ]);

  const people = Object.fromEntries(team.map((m) => [m.id, { id: m.id, full_name: m.full_name, avatar_color: m.avatar_color, role: m.role }]));

  return (
    <PosterDetailView
      poster={poster}
      versions={vers}
      reviews={(reviews ?? []) as Review[]}
      decisions={(decisions ?? []) as ManagerDecision[]}
      comments={(comments ?? []) as Comment[]}
      people={people}
      slides={(slideRes.data ?? []) as { slide_number: number; file_name: string }[]}
      finalFourCount={countRes.count ?? 0}
      viewer={{ id: profile.id, role: profile.role, perms: permList(perms) }}
      social={await loadSocialPanel('poster', poster.id, perms).catch(() => null)}
    />
  );
}
