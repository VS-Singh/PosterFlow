import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Gavel } from 'lucide-react';
import { requireProfile } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { getTeam } from '@/lib/data';
import { formatDate } from '@/lib/time';
import { Avatar, StatusBadge, VerdictBadge, Alert, cx } from '@/components/ui';
import {
  ACTION_LABELS,
  PLATFORM_LABELS,
  REVIEWER_ROLES,
  ROLE_LABELS,
  type Comment,
  type ManagerDecision,
  type PosterOverview,
  type PosterStatus,
  type PosterVersion,
  type Review,
} from '@/lib/types';
import { VersionViewer } from './VersionViewer';
import { SlideViewer } from './SlideViewer';
import { ReviewPanel } from './ReviewPanel';
import { ManagerPanel } from './ManagerPanel';
import { RevisionUpload } from './RevisionUpload';
import { CommentThread } from './CommentThread';

const FLOW: { key: PosterStatus[]; label: string }[] = [
  { key: ['new'], label: 'New Upload' },
  { key: ['under_review'], label: 'Under Review' },
  { key: ['changes_required', 'reviewed'], label: 'Changes / Reviewed' },
  { key: ['manager_approved'], label: 'Manager Approval' },
  { key: ['final_four'], label: 'Final Four' },
  { key: ['published'], label: 'Published' },
];

export default async function PosterDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const profile = await requireProfile();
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
  let finalFourCount = 0;
  if (openBatch) {
    const { count } = await db.from('publishing_records').select('id', { count: 'exact', head: true }).eq('batch_id', openBatch.id);
    finalFourCount = count ?? 0;
  }

  const vers = (versions ?? []) as PosterVersion[];
  const revs = (reviews ?? []) as Review[];
  const decs = (decisions ?? []) as ManagerDecision[];
  const people = Object.fromEntries(team.map((m) => [m.id, { id: m.id, full_name: m.full_name, avatar_color: m.avatar_color, role: m.role }]));
  const versionNo = Object.fromEntries(vers.map((v) => [v.id, v.version_number]));
  const current = vers.find((v) => v.version_number === poster.current_version);

  // Carousel slides for the current version (none for single-image posts).
  let slides: { slide_number: number; file_name: string }[] = [];
  if (current) {
    const { data: slideRows } = await db
      .from('poster_slides')
      .select('slide_number,file_name')
      .eq('version_id', current.id)
      .order('slide_number');
    slides = (slideRows ?? []) as typeof slides;
  }

  const latestByRole = REVIEWER_ROLES.map((role) => ({
    role,
    review: revs.find((r) => r.reviewer_role === role && r.version_id === current?.id),
  }));

  const isReviewer = REVIEWER_ROLES.includes(profile.role);
  const isAdmin = profile.role === 'admin';
  const canRevise =
    (isAdmin || (profile.role === 'designer' && poster.designer_id === profile.id)) &&
    !['published', 'rejected', 'final_four'].includes(poster.status);
  const flowIndex = FLOW.findIndex((f) => f.key.includes(poster.status));
  const lastDecision = decs[0];

  const timeline = [
    ...revs.map((r) => ({ kind: 'review' as const, at: r.created_at, r })),
    ...decs.map((d) => ({ kind: 'decision' as const, at: d.created_at, d })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  return (
    <>
      <Link href="/posters" className="mb-4 inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-900">
        <ArrowLeft className="h-4 w-4" /> Back to gallery
      </Link>

      <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-gray-500">
            <span className="font-mono font-medium">{poster.code}</span>
            <span>·</span>
            <span>{PLATFORM_LABELS[poster.platform]}</span>
            {poster.campaign && (<><span>·</span><span>{poster.campaign}</span></>)}
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">{poster.title}</h1>
          <p className="mt-1 text-sm text-gray-500">
            by <span className="font-medium text-gray-700">{poster.designer_name}</span> · uploaded {formatDate(poster.created_at, true)}
          </p>
        </div>
        <StatusBadge status={poster.status} className="self-start px-3 py-1 text-sm" />
      </div>

      {/* Workflow progress */}
      <div className="card mb-6 overflow-x-auto p-4">
        {poster.status === 'rejected' ? (
          <Alert tone="error">
            Rejected by the manager{lastDecision?.action === 'reject' && lastDecision.note ? `: “${lastDecision.note}”` : '.'} This poster is kept for reference and cannot be published.
          </Alert>
        ) : (
          <ol className="flex min-w-[640px] items-center">
            {FLOW.map((f, i) => (
              <li key={f.label} className="flex flex-1 items-center">
                <div className="flex flex-col items-center gap-1 text-center">
                  <span
                    className={cx(
                      'flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold',
                      i < flowIndex ? 'bg-gray-900 text-white' : i === flowIndex ? 'bg-gray-900 text-white ring-4 ring-gray-200' : 'bg-gray-100 text-gray-400',
                    )}
                  >
                    {i + 1}
                  </span>
                  <span className={cx('text-[11px] font-medium', i <= flowIndex ? 'text-gray-900' : 'text-gray-400')}>
                    {i === 2 && poster.status === 'changes_required' ? 'Changes Required' : i === 2 && poster.status === 'reviewed' ? 'Reviewed' : f.label}
                  </span>
                </div>
                {i < FLOW.length - 1 && <div className={cx('mx-2 h-0.5 flex-1', i < flowIndex ? 'bg-gray-900' : 'bg-gray-200')} />}
              </li>
            ))}
          </ol>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-3">
          {slides.length > 0 && current ? (
            <SlideViewer posterId={poster.id} versionId={current.id} slides={slides} title={poster.title} />
          ) : (
            <VersionViewer posterId={poster.id} versions={vers} title={poster.title} />
          )}

          <div className="card space-y-3 p-4 text-sm">
            <h3 className="font-semibold">Details</h3>
            {poster.description && <p className="text-gray-700">{poster.description}</p>}
            <dl className="grid gap-3 sm:grid-cols-2">
              <div>
                <dt className="label">Caption</dt>
                <dd className="whitespace-pre-wrap text-gray-700">{poster.caption || <span className="text-gray-400">—</span>}</dd>
              </div>
              <div>
                <dt className="label">Hashtags</dt>
                <dd className="text-gray-700">{poster.hashtags || <span className="text-gray-400">—</span>}</dd>
              </div>
            </dl>
          </div>

          <CommentThread posterId={poster.id} comments={(comments ?? []) as Comment[]} people={people} versionNumbers={versionNo} />
        </div>

        <div className="space-y-6 lg:col-span-2">
          {/* Reviewer summary on current version */}
          <div className="card p-4">
            <h3 className="mb-3 font-semibold">Reviews on v{poster.current_version}</h3>
            <div className="space-y-2">
              {latestByRole.map(({ role, review }) => (
                <div key={role} className="flex items-start justify-between gap-3 rounded-lg bg-gray-50 px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{ROLE_LABELS[role]}</p>
                    {review ? (
                      <p className="text-xs text-gray-500">
                        {people[review.reviewer_id]?.full_name} · {formatDate(review.created_at, true)}
                      </p>
                    ) : (
                      <p className="text-xs text-gray-400">Not reviewed yet</p>
                    )}
                  </div>
                  {review && <VerdictBadge verdict={review.verdict} />}
                </div>
              ))}
            </div>
          </div>

          {isReviewer && poster.status !== 'published' && <ReviewPanel posterId={poster.id} role={profile.role} version={poster.current_version} />}
          {isAdmin && <ManagerPanel posterId={poster.id} status={poster.status} finalFourCount={finalFourCount} />}
          {canRevise && <RevisionUpload posterId={poster.id} nextVersion={poster.current_version + 1} />}

          {/* Feedback & decision history */}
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
