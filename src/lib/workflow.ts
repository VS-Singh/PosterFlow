import 'server-only';
import { createAdminClient } from './supabase/server';
import { queueMirror } from './mirror-hook';
import type { PosterStatus, Review } from './types';

/** Statuses after which reviewer activity no longer changes the poster's status. */
const MANAGER_LOCKED: PosterStatus[] = ['manager_approved', 'rejected', 'final_four', 'published'];

/**
 * Workflow: New Upload → Under Review → Changes Required / Reviewed → Manager Approval → Final Four → Published.
 *
 * Reviewer verdicts are recommendations. After each review we derive the
 * status from the LATEST verdict of each reviewer role on the CURRENT version:
 *   - any FAIL or SUGGESTION      → changes_required
 *   - both reviewer roles PASS    → reviewed
 *   - otherwise                   → under_review
 * Once the manager has decided, reviews are still recorded but no longer move the status.
 */
export async function recomputeReviewStatus(posterId: string): Promise<PosterStatus> {
  const db = createAdminClient();
  const { data: poster, error } = await db
    .from('posters')
    .select('id,status,current_version')
    .eq('id', posterId)
    .single();
  if (error || !poster) throw new Error('Poster not found');
  if (MANAGER_LOCKED.includes(poster.status)) return poster.status;

  const { data: version } = await db
    .from('poster_versions')
    .select('id')
    .eq('poster_id', posterId)
    .eq('version_number', poster.current_version)
    .single();
  const { data: reviews } = await db
    .from('reviews')
    .select('*')
    .eq('poster_id', posterId)
    .eq('version_id', version?.id ?? '')
    .order('created_at', { ascending: false });

  const latestByRole = new Map<string, Review>();
  for (const r of (reviews ?? []) as Review[]) if (!latestByRole.has(r.reviewer_role)) latestByRole.set(r.reviewer_role, r);
  const verdicts = [...latestByRole.values()].map((r) => r.verdict);

  let next: PosterStatus;
  if (verdicts.length === 0) next = poster.status === 'new' ? 'new' : 'under_review';
  else if (verdicts.some((v) => v !== 'pass')) next = 'changes_required';
  else if (latestByRole.has('social_media_manager') && latestByRole.has('graphics_reviewer')) next = 'reviewed';
  else next = 'under_review';

  if (next !== poster.status) await db.from('posters').update({ status: next }).eq('id', posterId);
  return next;
}

export async function logActivity(entry: {
  actorId: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  posterId?: string | null;
  details?: Record<string, unknown>;
}) {
  const { error } = await createAdminClient()
    .from('activity_logs')
    .insert({
      actor_id: entry.actorId,
      action: entry.action,
      entity_type: entry.entityType,
      entity_id: entry.entityId ?? null,
      poster_id: entry.posterId ?? null,
      details: entry.details ?? {},
    });
  if (error) console.error('[activity] failed to log', error.message);
  // Downloads and views don't change the record, so they don't need a Drive record refresh.
  if (!/\.(downloaded|viewed)$/.test(entry.action)) queueMirror('poster', entry.posterId);
}

/** Returns the open publishing batch, creating one if none exists. */
export async function getOrCreateOpenBatch(actorId: string) {
  const db = createAdminClient();
  const { data: open } = await db.from('publishing_batches').select('*').eq('status', 'open').maybeSingle();
  if (open) return open;
  const name = `Batch – ${new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}`;
  const { data, error } = await db.from('publishing_batches').insert({ name, created_by: actorId }).select().single();
  if (error) {
    // Lost a race against another request: read the one that was created.
    const { data: again } = await db.from('publishing_batches').select('*').eq('status', 'open').single();
    if (again) return again;
    throw new Error(error.message);
  }
  return data;
}
