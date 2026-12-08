'use client';
import { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Gavel } from 'lucide-react';
import { formatDate } from '@/lib/time';
import { Alert, Avatar, StatusBadge, VerdictBadge, cx } from '@/components/ui';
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
  type Role,
} from '@/lib/types';
import { VersionViewer } from './VersionViewer';
import { SlideViewer, type SlideInfo } from './SlideViewer';
import { CaptionEditor } from '@/components/CaptionEditor';
import { ReviewPanel } from './ReviewPanel';
import { ManagerPanel } from './ManagerPanel';
import { DeleteContentButton } from '@/components/DeleteContentButton';
import { SocialPublishPanel, type SocialPanelProps } from '@/components/SocialPublishPanel';
import type { Permission } from '@/lib/permissions';
import { isAdminRole } from '@/lib/types';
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

type Person = { id: string; full_name: string; avatar_color: string; role: Role };

export interface PosterDetailProps {
  poster: PosterOverview;
  versions: PosterVersion[];
  reviews: Review[];
  decisions: ManagerDecision[];
  comments: Comment[];
  people: Record<string, Person>;
  slides: SlideInfo[];
  finalFourCount: number;
  viewer: { id: string; role: Role; perms: Permission[] };
  /** Social publishing state (null when the Meta tables aren't set up yet). */
  social?: SocialPanelProps | null;
}

/**
 * Poster detail page body. Approve/reject, reviews and comments update this
 * component's state directly, so only the affected parts re-render: the page
 * is NOT reloaded after each action.
 */
export function PosterDetailView(props: PosterDetailProps) {
  const { poster, versions, people, slides, viewer } = props;
  const [status, setStatus] = useState<PosterStatus>(poster.status);
  const [reviews, setReviews] = useState<Review[]>(props.reviews);
  const [decisions, setDecisions] = useState<ManagerDecision[]>(props.decisions);
  const [comments, setComments] = useState<Comment[]>(props.comments);
  const [finalFourCount, setFinalFourCount] = useState(props.finalFourCount);

  const vers = versions;
  const versionNo = Object.fromEntries(vers.map((v) => [v.id, v.version_number]));
  const current = vers.find((v) => v.version_number === poster.current_version);
  const latestByRole = REVIEWER_ROLES.map((role) => ({
    role,
    review: reviews.find((r) => r.reviewer_role === role && r.version_id === current?.id),
  }));

  const isReviewer = REVIEWER_ROLES.includes(viewer.role);
  const can = (p: Permission) => viewer.perms.includes(p);
  const canApprove = can('approve_content');
  const canReject = can('reject_content');
  const ownsOrAdmin = isAdminRole(viewer.role) || poster.designer_id === viewer.id;
  const canRevise = can('upload_posters') && ownsOrAdmin && !['published', 'rejected', 'final_four'].includes(status);
  const canDelete =
    can('delete_content') && ownsOrAdmin && status !== 'final_four' && (isAdminRole(viewer.role) || ['new', 'under_review', 'changes_required'].includes(status));
  const flowIndex = FLOW.findIndex((f) => f.key.includes(status));
  const lastDecision = decisions[0];
  const timeline = [
    ...reviews.map((r) => ({ kind: 'review' as const, at: r.created_at, r })),
    ...decisions.map((d) => ({ kind: 'decision' as const, at: d.created_at, d })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  // Handlers called by the action panels with the server's response.
  const onReviewed = (res: { review: Review; status: PosterStatus }) => {
    setReviews((prev) => [res.review, ...prev]);
    setStatus(res.status);
  };
  const onDecided = (res: { status: PosterStatus; decision: ManagerDecision | null }) => {
    setFinalFourCount((n) => n + (res.status === 'final_four' && status !== 'final_four' ? 1 : res.status !== 'final_four' && status === 'final_four' ? -1 : 0));
    setStatus(res.status);
    if (res.decision) setDecisions((prev) => [res.decision as ManagerDecision, ...prev]);
  };
  const onCommented = (comment: Comment) => setComments((prev) => [...prev, comment]);

  return (
    <>
      <Link href="/posters" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-navy-950">
        <ArrowLeft className="h-4 w-4" /> Back to gallery
      </Link>

      <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-mono font-medium">{poster.code}</span>
            <span>·</span>
            <span>{PLATFORM_LABELS[poster.platform]}</span>
            {poster.campaign && (<><span>·</span><span>{poster.campaign}</span></>)}
          </div>
          <h1 className="break-words text-2xl font-semibold tracking-tight text-navy-950">{poster.title}</h1>
          <p className="mt-1 text-sm text-slate-500">
            by <span className="font-medium text-slate-700">{poster.designer_name}</span> · uploaded {formatDate(poster.created_at, true)}
          </p>
        </div>
        <StatusBadge status={status} className="self-start px-3 py-1 text-sm" />
      </div>

      <div className="card mb-6 overflow-x-auto p-4">
        {status === 'rejected' ? (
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
                      i <= flowIndex ? 'bg-navy-900 text-white' : 'bg-slate-100 text-slate-400',
                      i === flowIndex && 'ring-4 ring-brand-500/20',
                    )}
                  >
                    {i + 1}
                  </span>
                  <span className={cx('text-[11px] font-medium', i <= flowIndex ? 'text-navy-950' : 'text-slate-400')}>
                    {i === 2 && status === 'changes_required' ? 'Changes Required' : i === 2 && status === 'reviewed' ? 'Reviewed' : f.label}
                  </span>
                </div>
                {i < FLOW.length - 1 && <div className={cx('mx-2 h-0.5 flex-1', i < flowIndex ? 'bg-navy-900' : 'bg-slate-200')} />}
              </li>
            ))}
          </ol>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="min-w-0 space-y-6 lg:col-span-3">
          {slides.length > 0 && current ? (
            <SlideViewer
              posterId={poster.id}
              versionId={current.id}
              versionNumber={current.version_number}
              slides={slides}
              title={poster.title}
              campaign={poster.campaign}
              code={poster.code}
            />
          ) : (
            <VersionViewer posterId={poster.id} versions={vers} title={poster.title} />
          )}

          <div className="card space-y-4 p-4 text-sm">
            {poster.description && (
              <div>
                <h3 className="mb-1 font-semibold text-navy-950">Details</h3>
                <p className="text-slate-700">{poster.description}</p>
              </div>
            )}
            <CaptionEditor
              kind="poster"
              id={poster.id}
              caption={poster.caption}
              hashtags={poster.hashtags}
              canEdit={can('edit_captions') || (can('edit_content') && ownsOrAdmin && status !== 'published')}
            />
          </div>

          <CommentThread posterId={poster.id} comments={comments} people={people} versionNumbers={versionNo} onPosted={onCommented} />
        </div>

        <div className="min-w-0 space-y-6 lg:col-span-2">
          <div className="card p-4">
            <h3 className="mb-3 font-semibold text-navy-950">Reviews on v{poster.current_version}</h3>
            <div className="space-y-2">
              {latestByRole.map(({ role, review }) => (
                <div key={role} className="flex items-start justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{ROLE_LABELS[role]}</p>
                    {review ? (
                      <p className="text-xs text-slate-500">{people[review.reviewer_id]?.full_name} · {formatDate(review.created_at, true)}</p>
                    ) : (
                      <p className="text-xs text-slate-400">Not reviewed yet</p>
                    )}
                  </div>
                  {review && <VerdictBadge verdict={review.verdict} />}
                </div>
              ))}
            </div>
          </div>

          {isReviewer && status !== 'published' && (
            <ReviewPanel posterId={poster.id} role={viewer.role} version={poster.current_version} onDone={onReviewed} />
          )}
          {(canApprove || canReject) && (
            <ManagerPanel posterId={poster.id} status={status} finalFourCount={finalFourCount} onDone={onDecided} allow={{ approve: canApprove, reject: canReject }} />
          )}
          {props.social && ['manager_approved', 'final_four', 'published'].includes(status) && (can('publish_facebook') || can('publish_instagram')) && (
            <SocialPublishPanel {...props.social} />
          )}
          {canRevise && <RevisionUpload posterId={poster.id} nextVersion={poster.current_version + 1} />}
          {canDelete && <DeleteContentButton kind="poster" id={poster.id} title={poster.title} />}

          <div className="card p-4">
            <h3 className="mb-3 font-semibold text-navy-950">Feedback & decision history</h3>
            {timeline.length === 0 && <p className="text-sm text-slate-500">No reviews or decisions yet.</p>}
            <ul className="space-y-4">
              {timeline.map((t) =>
                t.kind === 'review' ? (
                  <li key={t.r.id} className="flex gap-3">
                    <Avatar name={people[t.r.reviewer_id]?.full_name ?? '?'} color={people[t.r.reviewer_id]?.avatar_color} size={26} />
                    <div className="min-w-0 flex-1 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{people[t.r.reviewer_id]?.full_name}</span>
                        <VerdictBadge verdict={t.r.verdict} />
                        <span className="text-xs text-slate-400">v{versionNo[t.r.version_id]} · {formatDate(t.r.created_at, true)}</span>
                      </div>
                      {t.r.reason && <p className="mt-1 whitespace-pre-wrap text-slate-700">{t.r.reason}</p>}
                    </div>
                  </li>
                ) : (
                  <li key={t.d.id} className="flex gap-3">
                    <span className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full bg-navy-900 text-brand-500">
                      <Gavel className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0 flex-1 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{people[t.d.manager_id]?.full_name ?? 'Manager'}</span>
                        <span className="rounded-md bg-navy-900 px-1.5 py-0.5 text-[11px] font-semibold text-white">{ACTION_LABELS[t.d.action]}</span>
                        <span className="text-xs text-slate-400">{t.d.version_id ? `v${versionNo[t.d.version_id]} · ` : ''}{formatDate(t.d.created_at, true)}</span>
                      </div>
                      {t.d.note && <p className="mt-1 whitespace-pre-wrap text-slate-700">{t.d.note}</p>}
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
