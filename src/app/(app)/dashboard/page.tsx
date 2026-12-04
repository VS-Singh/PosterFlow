import Link from 'next/link';
import { Images, Clapperboard, AlertTriangle, Gavel, MessageSquare, UploadCloud, Film, Trophy, Send, Scale } from 'lucide-react';
import { requireProfile } from '@/lib/auth';
import { getCurrentVerdicts, getPosters, getTeam } from '@/lib/data';
import { getCurrentVideoVerdicts, getVideos } from '@/lib/videos';
import { getRecentDecisions, getRecentFeedback, getTitles } from '@/lib/dashboard';
import { createClient } from '@/lib/supabase/server';
import { getDriveSettings } from '@/lib/drive';
import { formatDate, timeAgo } from '@/lib/time';
import { PosterCard, PosterGrid } from '@/components/PosterCard';
import { VideoCard } from '@/components/VideoCard';
import { ContentBoard, type BoardState, type ContentType, type GroupFilter } from '@/components/ContentBoard';
import { ActivityList, type ActivityRow } from '@/components/ActivityList';
import { MigrationNotice } from '@/components/MigrationNotice';
import { Alert, Avatar, StatusBadge, VerdictBadge } from '@/components/ui';
import { ACTION_LABELS, type Review } from '@/lib/types';

export const metadata = { title: 'Dashboard' };

type SP = Record<string, string | string[] | undefined>;
const one = (sp: SP, k: string) => (typeof sp[k] === 'string' ? (sp[k] as string) : '');

function toRecord(map: Map<string, Review[]>) {
  return Object.fromEntries(map.entries()) as Record<string, Review[]>;
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<SP> }) {
  const profile = await requireProfile();
  const sp = await searchParams;
  const isAdmin = profile.role === 'admin';
  const canUpload = profile.role === 'designer' || isAdmin;

  // Load ALL posters and videos once; the board filters them instantly in the browser.
  const [posters, team, videoResult] = await Promise.all([getPosters({}), getTeam(), getVideos({})]);
  const videosReady = videoResult.ready;
  const videos = videoResult.videos;
  const [posterVerdicts, videoVerdicts] = await Promise.all([
    getCurrentVerdicts(posters),
    videosReady ? getCurrentVideoVerdicts(videos) : Promise.resolve(new Map<string, Review[]>()),
  ]);

  const include = { posters: true, videos: videosReady };
  const [feedback, decisions] = await Promise.all([getRecentFeedback(6, include), getRecentDecisions(6, include)]);
  const db = await createClient();
  const { data: activity } = await db.from('activity_logs').select('*').order('created_at', { ascending: false }).limit(10);
  const acts = (activity ?? []) as ActivityRow[];
  const titles = await getTitles(
    [...new Set([...feedback, ...decisions].filter((x) => x.asset === 'poster').map((x) => x.assetId).concat(acts.map((a) => a.poster_id).filter(Boolean) as string[]))],
    videosReady ? [...new Set([...feedback, ...decisions].filter((x) => x.asset === 'video').map((x) => x.assetId).concat(acts.map((a) => a.video_id).filter(Boolean) as string[]))] : [],
  );
  const people = new Map(team.map((m) => [m.id, m]));

  let driveWarning: string | null = null;
  if (isAdmin) {
    const s = await getDriveSettings().catch(() => null);
    if (!s?.refresh_token_encrypted) driveWarning = 'Google Drive is not connected, so designers cannot upload yet.';
    else if (!s.folder_id) driveWarning = 'Google Drive is connected but no destination folder is set.';
    else if (!s.last_test_ok) driveWarning = 'Run the Google Drive upload & retrieval test to confirm the integration works.';
  }

  // Board state from the URL (also accepts the older ?asset= parameter).
  const status = one(sp, 'status');
  const typeParam = one(sp, 'type') || one(sp, 'asset');
  const initial: BoardState = {
    group: (['passed', 'failed', 'pending', 'in_review'].includes(status) ? status : 'all') as GroupFilter,
    type: (['posters', 'videos'].includes(typeParam) ? typeParam : 'all') as ContentType,
    q: one(sp, 'q'),
    from: one(sp, 'from'),
    to: one(sp, 'to'),
    designer: one(sp, 'designer'),
  };
  const designers = team
    .filter((m) => m.role === 'designer' || m.role === 'admin' || posters.some((p) => p.designer_id === m.id) || videos.some((v) => v.designer_id === m.id))
    .map((m) => ({ id: m.id, name: m.full_name }));

  const awaitingPosters = posters.filter((p) => p.status === 'reviewed');
  const awaitingVideos = videos.filter((v) => v.status === 'reviewed');
  const overview = [
    { label: 'Total posters', value: posters.length, icon: Images },
    { label: 'Total videos', value: videosReady ? videos.length : '—', icon: Clapperboard },
    { label: 'Awaiting decision', value: awaitingPosters.length + awaitingVideos.length, icon: Scale },
    { label: 'Final Four', value: posters.filter((p) => p.status === 'final_four').length + videos.filter((v) => v.status === 'final_four').length, icon: Trophy },
    { label: 'Published', value: posters.filter((p) => p.status === 'published').length + videos.filter((v) => v.status === 'published').length, icon: Send },
  ];
  const recentUploads = [
    ...posters.map((p) => ({ kind: 'poster' as const, id: p.id, title: p.title, status: p.status, at: p.created_at, by: p.designer_name })),
    ...videos.map((v) => ({ kind: 'video' as const, id: v.id, title: v.title, status: v.status, at: v.created_at, by: v.designer_name })),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 6);
  const hrefFor = (kind: 'poster' | 'video', id: string) => (kind === 'poster' ? `/posters/${id}` : `/videos/${id}`);
  const titleFor = (kind: 'poster' | 'video', id: string) =>
    (kind === 'poster' ? titles.posters.get(id) : titles.videos.get(id)) ?? (kind === 'poster' ? 'a poster' : 'a video');

  return (
    <>
      {/* Overview hero */}
      <section className="relative mb-6 overflow-hidden rounded-3xl bg-navy-900 px-5 py-6 text-white shadow-lift sm:px-7">
        <div className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full bg-brand-500/15 blur-2xl" aria-hidden />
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
          {overview.map(({ label, value, icon: Icon }) => (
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

      {isAdmin && awaitingPosters.length + awaitingVideos.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-1 text-base font-semibold">Awaiting your decision ({awaitingPosters.length + awaitingVideos.length})</h2>
          <p className="mb-3 text-sm text-slate-500">Both reviewers passed these. Give final approval, request changes or reject.</p>
          <div className="space-y-4">
            {awaitingPosters.length > 0 && (
              <PosterGrid>
                {awaitingPosters.slice(0, 5).map((p) => (
                  <PosterCard key={p.id} poster={p} verdicts={posterVerdicts.get(p.id)} />
                ))}
              </PosterGrid>
            )}
            {awaitingVideos.length > 0 && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                {awaitingVideos.slice(0, 4).map((v) => (
                  <VideoCard key={v.id} video={v} verdicts={videoVerdicts.get(v.id)} />
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      <ContentBoard
        posters={posters}
        videos={videos}
        posterVerdicts={toRecord(posterVerdicts)}
        videoVerdicts={toRecord(videoVerdicts)}
        designers={designers}
        videosReady={videosReady}
        canUpload={canUpload}
        initial={initial}
      />

      {/* Recent activity */}
      <div className="mt-10 grid gap-6 lg:grid-cols-2 2xl:grid-cols-4">
        <section>
          <h2 className="mb-3 text-base font-semibold">Recent uploads</h2>
          <div className="card">
            {recentUploads.length === 0 ? (
              <p className="px-4 py-6 text-sm text-slate-500">Nothing uploaded yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {recentUploads.map((u) => (
                  <li key={u.kind + u.id}>
                    <Link href={hrefFor(u.kind, u.id)} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-navy-50 text-navy-700">
                        {u.kind === 'poster' ? <Images className="h-4 w-4" /> : <Clapperboard className="h-4 w-4" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-navy-950">{u.title}</span>
                        <span className="block truncate text-xs text-slate-500">{u.by} · {formatDate(u.at)}</span>
                      </span>
                      <StatusBadge status={u.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section>
          <h2 className="mb-3 text-base font-semibold">Recent team feedback</h2>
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

        <section>
          <h2 className="mb-3 text-base font-semibold">Recent manager decisions</h2>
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

        <section>
          <h2 className="mb-3 text-base font-semibold">{isAdmin ? 'Team activity' : 'Your recent activity'}</h2>
          <div className="card">
            <ActivityList rows={acts} people={people} posterTitles={titles.posters} videoTitles={titles.videos} />
          </div>
        </section>
      </div>
    </>
  );
}
