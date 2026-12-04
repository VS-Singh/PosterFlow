import { NextResponse } from 'next/server';
import { requireApiProfile, handleApi, ApiError } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/server';
import { logActivity, recomputeReviewStatus } from '@/lib/workflow';
import type { Verdict } from '@/lib/types';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };

/** Reviewer recommendation (PASS / FAIL / SUGGESTION) on the poster's current version. */
export const POST = handleApi(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const profile = await requireApiProfile(['social_media_manager', 'graphics_reviewer']);
  const body = await req.json().catch(() => ({}));
  const verdict = body.verdict as Verdict;
  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 4000) : '';
  const checklist = typeof body.checklist === 'object' && body.checklist ? body.checklist : {};

  if (!['pass', 'fail', 'suggestion'].includes(verdict)) throw new ApiError(400, 'Choose PASS, FAIL or SUGGESTION.');
  if (verdict === 'fail' && !reason) throw new ApiError(400, 'A reason is required when marking a poster as FAIL.');
  if (verdict === 'suggestion' && !reason) throw new ApiError(400, 'Please describe the improvement you are suggesting.');

  const db = createAdminClient();
  const { data: poster } = await db.from('posters').select('id,status,current_version,title').eq('id', id).maybeSingle();
  if (!poster) throw new ApiError(404, 'Poster not found.');
  if (poster.status === 'published') throw new ApiError(409, 'This poster has already been published.');

  const { data: version } = await db
    .from('poster_versions')
    .select('id,version_number')
    .eq('poster_id', id)
    .eq('version_number', poster.current_version)
    .single();
  if (!version) throw new ApiError(404, 'Current version not found.');

  const { data: review, error } = await db
    .from('reviews')
    .insert({
      poster_id: id,
      version_id: version.id,
      reviewer_id: profile.id,
      reviewer_role: profile.role,
      verdict,
      reason,
      checklist,
    })
    .select()
    .single();
  if (error) throw new Error(error.message);

  const status = await recomputeReviewStatus(id);
  await logActivity({
    actorId: profile.id,
    action: `review.${verdict}`,
    entityType: 'review',
    entityId: review.id,
    posterId: id,
    details: { version: version.version_number, title: poster.title },
  });
  return NextResponse.json({ review, status }, { status: 201 });
});
