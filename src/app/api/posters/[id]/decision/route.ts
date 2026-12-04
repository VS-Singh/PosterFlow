import { NextResponse } from 'next/server';
import { handleApi, ApiError } from '@/lib/auth';
import { requirePermission, logAudit } from '@/lib/access';
import { createAdminClient } from '@/lib/supabase/server';
import { getOrCreateOpenBatch, logActivity } from '@/lib/workflow';
import type { ManagerAction, PosterStatus } from '@/lib/types';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };

const MAX_FINAL_FOUR = 4;

/** Manager-only final decisions. */
export const POST = handleApi(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const action = body.action as ManagerAction;
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 4000) : '';
  const valid: ManagerAction[] = ['approve', 'request_changes', 'reject', 'select_final_four', 'unselect_final_four'];
  if (!valid.includes(action)) throw new ApiError(400, 'Unknown manager action.');
  // Approve / Final Four need "approve content"; reject / request changes need "reject content".
  const { profile } = await requirePermission(action === 'reject' || action === 'request_changes' ? 'reject_content' : 'approve_content');
  if ((action === 'request_changes' || action === 'reject') && !note) {
    throw new ApiError(400, action === 'reject' ? 'Please give a reason for rejecting.' : 'Please describe the changes required.');
  }

  const db = createAdminClient();
  const { data: poster } = await db.from('posters').select('*').eq('id', id).maybeSingle();
  if (!poster) throw new ApiError(404, 'Poster not found.');
  const status = poster.status as PosterStatus;
  if (status === 'published') throw new ApiError(409, 'This poster has already been published.');

  const { data: version } = await db
    .from('poster_versions')
    .select('id')
    .eq('poster_id', id)
    .eq('version_number', poster.current_version)
    .single();

  const removeFromQueue = async () => {
    await db.from('publishing_records').delete().eq('poster_id', id).eq('status', 'queued');
  };

  let next: PosterStatus = status;
  let batchId: string | null = poster.batch_id;

  switch (action) {
    case 'approve':
      if (status === 'final_four') throw new ApiError(409, 'Already approved and in the Final Four.');
      if (status === 'manager_approved') throw new ApiError(409, 'This poster is already approved.');
      next = 'manager_approved';
      break;
    case 'request_changes':
      if (status === 'final_four') await removeFromQueue();
      next = 'changes_required';
      batchId = null;
      break;
    case 'reject':
      if (status === 'final_four') await removeFromQueue();
      next = 'rejected';
      batchId = null;
      break;
    case 'select_final_four': {
      if (status === 'final_four') throw new ApiError(409, 'Already in the Final Four.');
      if (status !== 'manager_approved') {
        throw new ApiError(409, 'Only manager-approved posters can be selected. Give it Final Approval first.');
      }
      const batch = await getOrCreateOpenBatch(profile.id);
      const { count } = await db.from('publishing_records').select('id', { count: 'exact', head: true }).eq('batch_id', batch.id);
      if ((count ?? 0) >= MAX_FINAL_FOUR) {
        throw new ApiError(409, `The Final Four for “${batch.name}” is full. Remove a poster before selecting another.`);
      }
      const { error } = await db.from('publishing_records').insert({
        batch_id: batch.id,
        poster_id: id,
        version_id: version!.id,
        selected_by: profile.id,
        platform: poster.platform,
      });
      if (error) throw new ApiError(409, error.message);
      next = 'final_four';
      batchId = batch.id;
      break;
    }
    case 'unselect_final_four':
      if (status !== 'final_four') throw new ApiError(409, 'This poster is not in the Final Four.');
      await removeFromQueue();
      next = 'manager_approved';
      batchId = null;
      break;
  }

  const { error: upErr } = await db.from('posters').update({ status: next, batch_id: batchId }).eq('id', id);
  if (upErr) throw new Error(upErr.message);
  const { data: decision } = await db
    .from('manager_decisions')
    .insert({ poster_id: id, version_id: version?.id ?? null, manager_id: profile.id, action, note })
    .select()
    .single();
  await logActivity({ actorId: profile.id, action: `manager.${action}`, entityType: 'poster', entityId: id, posterId: id, details: { note, from: status, to: next } });
  await logAudit({ actorId: profile.id, action: `content.${action}`, targetType: 'poster', targetId: id, details: { code: poster.code, title: poster.title, from: status, to: next, note } });
  return NextResponse.json({ status: next, decision });
});
