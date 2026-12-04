import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Gavel } from 'lucide-react';
import { redirect } from 'next/navigation';
import { getAccess } from '@/lib/access';
import { loadSocialPanel } from '@/lib/social';
import { SocialPublishPanel } from '@/components/SocialPublishPanel';
import { DeleteContentButton } from '@/components/DeleteContentButton';
import { createClient } from '@/lib/supabase/server';
import { getTeam } from '@/lib/data';
import { formatDate } from '@/lib/time';
import { VIDEO_MAX_BYTES, videoTablesReady } from '@/lib/videos';
import { Alert, Avatar, StatusBadge, VerdictBadge } from '@/components/ui';
import { MigrationNotice } from '@/components/MigrationNotice';
import {
  ACTION_LABELS,
  PLATFORM_LABELS,
  REVIEWER_ROLES,
  ROLE_LABELS,
  type Comment,
  type ManagerAction,
  type Review,
  type VideoOverview,
  type VideoVersion,
  isAdminRole,
} from '@/lib/types';
import { ReviewPanel } from '../../posters/[id]/ReviewPanel';
import { ManagerPanel } from '../../posters/[id]/ManagerPanel';
import { CommentThread } from '../../posters/[id]/CommentThread';
import { VideoPlayer } from './VideoPlayer';
import { VideoRevisionUpload } from './VideoRevisionUpload';

interface VideoReviewRow extends Omit<Review, 'poster_id'> {
  video_id: string;
}
interface VideoDecisionRow {
  id: string;
  video_id: string;
  version_id: string | null;
  manager_id: string;
  action: ManagerAction;
  note: string;
  created_at: string;
}

export default async function VideoDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const access = await getAccess();
  if (!access) redirect('/login');
  const { profile, perms } = access;
  if (!(await videoTablesReady())) return <MigrationNotice isAdmin={isAdminRole(profile.role)} />;
  const db = await createClient();

  const { data: video } = await db.from('video_overview').select('*').eq('id', id).maybeSingle<VideoOverview>();
  if (!video) notFound();

  const [{ data: versions }, { data: reviews }, { data: comments }, { data: decisions }, team, { data: openBatch }] = await Promise.all([
    db.from('video_versions').select('*').eq('video_id', id).order('version_number'),
    db.from('video_reviews').select('*').eq('video_id', id).order('created_at', { ascending: false }),
    db.from('video_comments').select('*').eq('video_id', id).order('created_at'),
    db.from('video_decisions').select('*').eq('video_id', id).order('created_at', { ascending: false }),
    getTeam(),
    db.from('publishing_batches').select('id').eq('status', 'open').maybeSingle(),
  ]);
  let selectedCount = 0;
  if (openBatch) {
    const { count } = await db.from('video_publishing_records').select('id', { count: 'exact', head: true }).eq('batch_id', openBatch.id);
    selectedCount = count ?? 0;
  }

  const vers = (versions ?? []) as VideoVersion[];
  const revs = (reviews ?? []) as VideoReviewRow[];
  const decs = (decisions ?? []) as VideoDecisionRow[];
  // CommentThread expects poster-shaped comments; map video_id → poster_id (display only).
  const cmts = ((comments ?? []) as (Omit<Comment, 'poster_id'> & { video_id: string })[]).map((c) => ({ ...c, poster_id: c.video_id }));
  const people = Object.fromEntries(team.map((m) => [m.id, { id: m.id, full_name: m.full_name, avatar_color: m.avatar_color, role: m.role }]));
  const versionNo = Object.fromEntries(vers.map((v) => [v.id, v.version_number]));
  const current = vers.find((v) => v.version_number === video.current_version);
  const latestByRole = REVIEWER_ROLES.map((role) => ({ role, review: revs.find((r) => r.reviewer_role === role && r.version_id === current?.id) }));

  const isReviewer = REVIEWER_ROLES.includes(profile.role);
  const canApprove = perms.has('approve_content');
  const canReject = perms.has('reject_content');
  const ownsOrAdmin = isAdminRole(profile.role) || video.designer_id === profile.id;
  const canRevise = perms.has('upload_videos') && ownsOrAdmin && !['published', 'rejected', 'final_four'].includes(video.status);
  const canDelete =
    perms.has('delete_content') && ownsOrAdmin && video.status !== 'final_four' && (isAdminRole(profile.role) || ['new', 'under_review', 'changes_required'].includes(video.status));
  const social = ['manager_approved', 'final_four', 'published'].includes(video.status) ? await loadSocialPanel('video', video.id, perms).catch(() => null) : null;
  const lastDecision = decs[0];
  const timeline = [
    ...revs.map((r) => ({ kind: 'review' as const, at: r.created_at, r })),
    ...decs.map((d) => ({ kind: 'decision' as const, at: d.created_at, d })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  return (
    <>
      <Link href="/videos" className="mb-4 inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-900">
        <ArrowLeft className="h-4 w-4" /> Back to Video Gallery
      </Link>

      <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-gray-500">
            <span className="font-mono font-medium">{video.code}</span>
            <span>·</span>
            <span>{PLATFORM_LABELS[video.platform]}</span>
            {video.campaign && (<><span>·</span><span>{video.campaign}</span></>)}
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">{video.title}</h1>
          <p className="mt-1 text-sm text-gray-500">
            uploaded by <span className="font-medium text-gray-700">{video.designer_name}</span> · {formatDate(video.created_at, true)}
          </p>
        </div>
        <StatusBadge status={video.status} className="self-start px-3 py-1 text-sm" />
      </div>

      {video.status === 'rejected' && (
        <div className="mb-6">
          <Alert>
            Rejected by the manager{lastDecision?.action === 'reject' && lastDecision.note ? `: “${lastDecision.note}”` : '.'} This video is kept for reference and cannot be published.
          </Alert>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-3">
          <VideoPlayer videoId={video.id} versions={vers} title={video.title} />

          <div className="card space-y-3 p-4 text-sm">
            <h3 className="font-semibold">Details</h3>
            {video.description && <p className="text-gray-700">{video.description}</p>}
            <dl className="grid gap-3 sm:grid-cols-2">
              <div>
                <dt className="label">Caption / social copy</dt>
                <dd className="whitespace-pre-wrap text-gray-700">{video.caption || <span className="text-gray-400">—</span>}</dd>
              </div>
              <div>
                <dt className="label">Hashtags</dt>
                <dd className="text-gray-700">{video.hashtags || <span className="text-gray-400">—</span>}</dd>
              </div>
            </dl>
          </div>

          <CommentThread posterId={video.id} apiBase={`/api/videos/${video.id}`} comments={cmts} people={people} versionNumbers={versionNo} />
        </div>

        <div className="space-y-6 lg:col-span-2">
          <div className="card p-4">
            <h3 className="mb-3 font-semibold">Reviews on v{video.current_version}</h3>
            <div className="space-y-2">
              {latestByRole.map(({ role, review }) => (
                <div key={role} className="flex items-start justify-between gap-3 rounded-lg bg-gray-50 px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{ROLE_LABELS[role]}</p>
                    {review ? (
                      <p className="text-xs text-gray-500">{people[review.reviewer_id]?.full_name} · {formatDate(review.created_at, true)}</p>
                    ) : (
                      <p className="text-xs text-gray-400">Not reviewed yet</p>
                    )}
                  </div>
                  {review && <VerdictBadge verdict={review.verdict} />}
                </div>
              ))}
            </div>
          </div>

          {isReviewer && video.status !== 'published' && (
            <ReviewPanel posterId={video.id} apiBase={`/api/videos/${video.id}`} role={profile.role} version={video.current_version} />
          )}
          {(canApprove || canReject) && (
            <ManagerPanel
              posterId={video.id}
              apiBase={`/api/videos/${video.id}`}
              noun="video"
              status={video.status}
              finalFourCount={selectedCount}
              allow={{ approve: canApprove, reject: canReject }}
            />
          )}
          {social && <SocialPublishPanel {...social} />}
          {canRevise && <VideoRevisionUpload videoId={video.id} nextVersion={video.current_version + 1} maxBytes={VIDEO_MAX_BYTES} />}
          {canDelete && <DeleteContentButton kind="video" id={video.id} title={video.title} />}

          <div className="card p-4">
            <h3 className="mb-3 font-semibold">Feedback & decision history</h3>
            {timeline.length === 0 && <p className="text-sm text-gray-500">No reviews or decisions yet.</p>}
            <ul className="space-y-4">
              {timeline.map((t) =>
                t.kind === 'review' ? (
                  <li key={t.r.id} className="flex gap-3">
                    <Avatar name={people[t.r.reviewer_id]?.full_name ?? '?'} color={people[t.r.reviewer_id]?.avatar_color} size={26} />
                    <div className="min-w-0 flex-1 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{people[t.r.reviewer_id]?.full_name}</span>
                        <VerdictBadge verdict={t.r.verdict} />
                        <span className="text-xs text-gray-400">v{versionNo[t.r.version_id]} · {formatDate(t.r.created_at, true)}</span>
                      </div>
                      {t.r.reason && <p className="mt-1 whitespace-pre-wrap text-gray-700">{t.r.reason}</p>}
                    </div>
                  </li>
                ) : (
                  <li key={t.d.id} className="flex gap-3">
                    <span className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full bg-gray-900 text-white">
                      <Gavel className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0 flex-1 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{people[t.d.manager_id]?.full_name ?? 'Manager'}</span>
                        <span className="rounded-md bg-gray-900 px-1.5 py-0.5 text-[11px] font-semibold text-white">{ACTION_LABELS[t.d.action]}</span>
                        <span className="text-xs text-gray-400">{t.d.version_id ? `v${versionNo[t.d.version_id]} · ` : ''}{formatDate(t.d.created_at, true)}</span>
                      </div>
                      {t.d.note && <p className="mt-1 whitespace-pre-wrap text-gray-700">{t.d.note}</p>}
                    </div>
                  </li>
                ),
              )}
            </ul>
          </div>
        </div>
      </div>
    </>
  );
}
