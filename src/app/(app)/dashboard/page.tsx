import Link from 'next/link';
import { Images, Clapperboard, AlertTriangle, Gavel, MessageSquare, UploadCloud, Film, Trophy, Send, Scale } from 'lucide-react';
import { redirect } from 'next/navigation';
import { getAccess } from '@/lib/access';
import { getCurrentVerdicts, getTeam } from '@/lib/data';
import { getCurrentVideoVerdicts, videoTablesReady } from '@/lib/videos';
import { listContent, overviewCounts, PAGE_SIZE, type ContentFilters } from '@/lib/content';
import { getRecentDecisions, getRecentFeedback, getTitles } from '@/lib/dashboard';
import { createClient } from '@/lib/supabase/server';
import { getDriveSettings } from '@/lib/drive';
import { timeAgo } from '@/lib/time';
import { ContentBoard, type BoardState, type ContentType, type GroupFilter } from '@/components/ContentBoard';
import { PosterCard, PosterGrid } from '@/components/PosterCard';
import { VideoCard } from '@/components/VideoCard';
import { ActivityList, type ActivityRow } from '@/components/ActivityList';
import { MigrationNotice } from '@/components/MigrationNotice';
import { Alert, Avatar, VerdictBadge } from '@/components/ui';
import { ACTION_LABELS, CREATOR_ROLES, isAdminRole, type PosterOverview, type Review, type VideoOverview } from '@/lib/types';

export const metadata = { title: 'Dashboard' };

type SP = Record<string, string | string[] | undefined>;
const one = (sp: SP, k: string) => (typeof sp[k] === 'string' ? (sp[k] as string) : '');

export default async function DashboardPage({ searchParams }: { searchParams: Promise<SP> }) {
  const access = await getAccess();
  if (!access) redirect('/login');
  const { profile, perms } = access;
  const sp = await searchParams;
  const isAdmin = isAdminRole(profile.role);
  const canUpload = perms.has('upload_posters');
  const canDecide = perms.has('approve_content') || perms.has('reject_content');
  const canIntegrations = perms.has('manage_integrations');
  const videosReady = await videoTablesReady();

  // Initial board state comes from the URL, so a shared link opens the same view.
  const status = one(sp, 'status');
  const typeParam = one(sp, 'type') || one(sp, 'asset');
  const initialState: BoardState = {
    group: (['passed', 'failed', 'pending', 'in_review'].includes(status) ? status : 'all') as GroupFilter,
    type: (['posters', 'videos'].includes(typeParam) ? typeParam : 'all') as ContentType,
    q: one(sp, 'q'),
    from: /^\d{4}-\d{2}-\d{2}$/.test(one(sp, 'from')) ? one(sp, 'from') : '',
    to: /^\d{4}-\d{2}-\d{2}$/.test(one(sp, 'to')) ? one(sp, 'to') : '',
    designer: /^[0-9a-f-]{36}$/i.test(one(sp, 'designer')) ? one(sp, 'designer') : '',
  };
  const filters: ContentFilters = { ...initialState };

  // Everything below runs together: none of it depends on the other results.
  const db = await createClient();
  const [team, overview, board, awaitingP, awaitingV, feedback, decisions, { data: activity }, driveSettings] = await Promise.all([
    getTeam(),
    overviewCounts(),
    listContent(filters, 1),
    db.from('poster_overview').select('*').eq('status', 'reviewed').order('created_at', { ascending: false }).limit(5),
    videosReady ? db.from('video_overview').select('*').eq('status', 'reviewed').order('created_at', { ascending: false }).limit(4) : Promise.resolve({ data: [] as VideoOverview[] }),
    getRecentFeedback(6, { posters: true, videos: videosReady }),
    getRecentDecisions(6, { posters: true, videos: videosReady }),
    db.from('activity_logs').select('*').order('created_at', { ascending: false }).limit(10),
    canIntegrations ? getDriveSettings().catch(() => null) : Promise.resolve(null),
  ]);
  const acts = (activity ?? []) as ActivityRow[];
  const awaitingPosters = (awaitingP.data ?? []) as PosterOverview[];
  const awaitingVideos = (awaitingV.data ?? []) as VideoOverview[];
  const [awaitingVerdicts, awaitingPosterVerdicts] = await Promise.all([
    getCurrentVideoVerdicts(awaitingVideos).then((m) => Object.fromEntries(m.entries()) as Record<string, Review[]>),
    getCurrentVerdicts(awaitingPosters).then((m) => Object.fromEntries(m.entries()) as Record<string, Review[]>),
  ]);

  const titles = await getTitles(
    [...new Set([...feedback, ...decisions].filter((x) => x.asset === 'poster').map((x) => x.assetId).concat(acts.map((a) => a.poster_id).filter(Boolean) as string[]))],
    videosReady ? [...new Set([...feedback, ...decisions].filter((x) => x.asset === 'video').map((x) => x.assetId).concat(acts.map((a) => a.video_id).filter(Boolean) as string[]))] : [],
  );
  const people = new Map(team.map((m) => [m.id, m]));

  let driveWarning: string | null = null;
  if (canIntegrations) {
    if (!driveSettings?.refresh_token_encrypted) driveWarning = 'Google Drive is not connected, so designers cannot upload yet.';
    else if (!driveSettings.folder_id) driveWarning = 'Google Drive is connected but no destination folder is set.';
    else if (!driveSettings.last_test_ok) driveWarning = 'Run the Google Drive upload & retrieval test to confirm the integration works.';
  }

  const overviewCards = [
    { label: 'Total posters', value: overview.totalPosters, icon: Images },
    { label: 'Total videos', value: videosReady ? overview.totalVideos : '—', icon: Clapperboard },
    { label: 'Awaiting decision', value: overview.awaiting, icon: Scale },
    { label: 'Final Four', value: overview.finalFour, icon: Trophy },
    { label: 'Published', value: overview.published, icon: Send },
  ];
  const designers = team
    .filter((m) => CREATOR_ROLES.includes(m.role))
    .map((m) => ({ id: m.id, name: m.full_name }));
  const hrefFor = (kind: 'poster' | 'video', id: string) => (kind === 'poster' ? `/posters/${id}` : `/videos/${id}`);
  const titleFor = (kind: 'poster' | 'video', id: string) =>
    (kind === 'poster' ? titles.posters.get(id) : titles.videos.get(id)) ?? (kind === 'poster' ? 'a poster' : 'a video');

  return (
    <>
      <section className="relative mb-6 overflow-hidden rounded-3xl bg-navy-900 px-5 py-6 text-white shadow-lift sm:px-7">
        <div className="relative flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-500">{isAdmin ? 'Manager dashboard' : 'Dashboard'}</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
              Welcome back, {profile.full_name.split(' ')[0] || 'there'}
            </h1>
            <p className="mt-1 text-sm text-navy-200">Here’s where every GetSetFix poster and video stands today.</p>
          </div>
          {canUpload && (
            <div className="flex flex-wrap gap-2">
              <Link href="/upload" className="btn-accent">
                <UploadCloud className="h-4 w-4" /> Upload posters
              </Link>
              <Link href="/videos/upload" className="btn border border-white/20 text-white hover:bg-white/10">
                <Film className="h-4 w-4" /> Upload videos
              </Link>
            </div>
          )}
        </div>
        <dl className="relative mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {overviewCards.map(({ label, value, icon: Icon }) => (
            <div key={label} className="rounded-2xl bg-white/[0.06] px-4 py-3 ring-1 ring-white/10">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-navy-200">
                <Icon className="h-3.5 w-3.5 text-brand-500" /> {label}
              </dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      {driveWarning && (
        <div className="mb-6">
          <Alert tone="warning">
            <span className="inline-flex flex-wrap items-center gap-2">
              <AlertTriangle className="h-4 w-4" /> {driveWarning}
              <Link href="/settings/drive" className="font-semibold underline">Open Drive settings</Link>
            </span>
          </Alert>
        </div>
      )}
      {!videosReady && (
        <div className="mb-6">
          <MigrationNotice isAdmin={isAdmin} />
        </div>
      )}

      {canDecide && awaitingPosters.length + awaitingVideos.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-1 text-base font-semibold text-navy-950">Awaiting your decision ({overview.awaiting})</h2>
          <p className="mb-3 text-sm text-slate-500">Both reviewers passed these. Give final approval, request changes or reject.</p>
          <div className="space-y-4">
            {awaitingPosters.length > 0 && (
              <PosterGrid>
                {awaitingPosters.map((p) => (
                  <PosterCard key={p.id} poster={p} verdicts={awaitingPosterVerdicts[p.id]} />
                ))}
              </PosterGrid>
            )}
            {awaitingVideos.length > 0 && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                {awaitingVideos.map((v) => (
                  <VideoCard key={v.id} video={v} verdicts={awaitingVerdicts[v.id]} />
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      <ContentBoard
        initialData={board}
        initialState={initialState}
        designers={designers}
        videosReady={videosReady}
        canUpload={canUpload}
      />
      <p className="mt-2 text-xs text-slate-400">{PAGE_SIZE} items per page.</p>

      {/* Recent activity */}
      <div className="mt-10 grid gap-6 lg:grid-cols-2 2xl:grid-cols-4">
        <section className="min-w-0">
          <h2 className="mb-3 text-base font-semibold text-navy-950">Recent team feedback</h2>
          <div className="card">
            {feedback.length === 0 ? (
              <p className="px-4 py-6 text-sm text-slate-500">No reviews or comments yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {feedback.map((f) => {
                  const who = people.get(f.authorId);
                  return (
                    <li key={f.key} className="flex gap-3 px-4 py-3">
                      <Avatar name={who?.full_name ?? '?'} color={who?.avatar_color} size={26} />
                      <div className="min-w-0 flex-1 text-sm">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-medium">{who?.full_name ?? 'Former member'}</span>
                          {f.kind === 'review' && f.verdict ? <VerdictBadge verdict={f.verdict} /> : <MessageSquare className="h-3.5 w-3.5 text-slate-400" />}
                        </div>
                        <Link href={hrefFor(f.asset, f.assetId)} className="block truncate text-xs font-medium text-navy-800 hover:underline">
                          {f.asset === 'video' ? 'Video · ' : ''}{titleFor(f.asset, f.assetId)}
                        </Link>
                        {f.text && <p className="line-clamp-2 text-xs text-slate-500">{f.text}</p>}
                        <p className="text-[11px] text-slate-400" suppressHydrationWarning>{timeAgo(f.at)}</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>

        <section className="min-w-0">
          <h2 className="mb-3 text-base font-semibold text-navy-950">Recent manager decisions</h2>
          <div className="card">
            {decisions.length === 0 ? (
              <p className="px-4 py-6 text-sm text-slate-500">No manager decisions yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {decisions.map((d) => (
                  <li key={d.key} className="flex gap-3 px-4 py-3">
                    <span className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full bg-navy-900 text-brand-500">
                      <Gavel className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0 flex-1 text-sm">
                      <span className="rounded-md bg-navy-900 px-1.5 py-0.5 text-[11px] font-semibold text-white">{ACTION_LABELS[d.action]}</span>
                      <Link href={hrefFor(d.asset, d.assetId)} className="mt-1 block truncate text-xs font-medium text-navy-800 hover:underline">
                        {d.asset === 'video' ? 'Video · ' : ''}{titleFor(d.asset, d.assetId)}
                      </Link>
                      {d.note && <p className="line-clamp-2 text-xs text-slate-500">{d.note}</p>}
                      <p className="text-[11px] text-slate-400" suppressHydrationWarning>
                        {people.get(d.managerId)?.full_name ?? 'Manager'} · {timeAgo(d.at)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="min-w-0">
          <h2 className="mb-3 text-base font-semibold text-navy-950">{isAdmin ? 'Team activity' : 'Your recent activity'}</h2>
          <div className="card">
            <ActivityList rows={acts} people={people} posterTitles={titles.posters} videoTitles={titles.videos} />
          </div>
        </section>
      </div>
    </>
  );
}
