import { NextResponse } from 'next/server';
import { handleApi, ApiError } from '@/lib/auth';
import { requirePermission, logAudit } from '@/lib/access';
import { createAdminClient } from '@/lib/supabase/server';
import { getOrCreateOpenBatch } from '@/lib/workflow';
import { logVideoActivity } from '@/lib/videos';
import type { ManagerAction, PosterStatus } from '@/lib/types';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };

const MAX_FINAL_VIDEOS = 4;

/** Manager-only final decisions for videos (same rules as posters, separate tables). */
export const POST = handleApi(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const action = body.action as ManagerAction;
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 4000) : '';
  const valid: ManagerAction[] = ['approve', 'request_changes', 'reject', 'select_final_four', 'unselect_final_four'];
  if (!valid.includes(action)) throw new ApiError(400, 'Unknown manager action.');
  const { profile } = await requirePermission(action === 'reject' || action === 'request_changes' ? 'reject_content' : 'approve_content');
  if ((action === 'request_changes' || action === 'reject') && !note) {
    throw new ApiError(400, action === 'reject' ? 'Please give a reason for rejecting.' : 'Please describe the changes required.');
  }

  const db = createAdminClient();
  const { data: video } = await db.from('videos').select('*').eq('id', id).maybeSingle();
  if (!video) throw new ApiError(404, 'Video not found.');
  const status = video.status as PosterStatus;
  if (status === 'published') throw new ApiError(409, 'This video has already been published.');

  const { data: version } = await db.from('video_versions').select('id').eq('video_id', id).eq('version_number', video.current_version).single();
  const removeFromQueue = async () => {
    await db.from('video_publishing_records').delete().eq('video_id', id).eq('status', 'queued');
  };

  let next: PosterStatus = status;
  let batchId: string | null = video.batch_id;

  switch (action) {
    case 'approve':
      if (status === 'final_four') throw new ApiError(409, 'Already approved and selected for publishing.');
      if (status === 'manager_approved') throw new ApiError(409, 'This video is already approved.');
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
      if (status === 'final_four') throw new ApiError(409, 'Already selected.');
      if (status !== 'manager_approved') throw new ApiError(409, 'Only manager-approved videos can be selected. Give it Final Approval first.');
      const batch = await getOrCreateOpenBatch(profile.id);
      const { count } = await db.from('video_publishing_records').select('id', { count: 'exact', head: true }).eq('batch_id', batch.id);
      if ((count ?? 0) >= MAX_FINAL_VIDEOS) throw new ApiError(409, `“${batch.name}” already has ${MAX_FINAL_VIDEOS} videos. Remove one first.`);
      const { error } = await db.from('video_publishing_records').insert({
        batch_id: batch.id,
        video_id: id,
        version_id: version!.id,
        selected_by: profile.id,
        platform: video.platform,
      });
      if (error) throw new ApiError(409, error.message);
      next = 'final_four';
      batchId = batch.id;
      break;
    }
    case 'unselect_final_four':
      if (status !== 'final_four') throw new ApiError(409, 'This video is not selected for publishing.');
      await removeFromQueue();
      next = 'manager_approved';
      batchId = null;
      break;
  }

  const { error: upErr } = await db.from('videos').update({ status: next, batch_id: batchId }).eq('id', id);
  if (upErr) throw new Error(upErr.message);
  const { data: decision } = await db
    .from('video_decisions')
    .insert({ video_id: id, version_id: version?.id ?? null, manager_id: profile.id, action, note })
    .select()
    .single();
  await logVideoActivity({ actorId: profile.id, action: `video.manager.${action}`, entityType: 'video', entityId: id, videoId: id, details: { note, from: status, to: next } });
  await logAudit({ actorId: profile.id, action: `content.${action}`, targetType: 'video', targetId: id, details: { code: video.code, title: video.title, from: status, to: next, note } });
  return NextResponse.json({ status: next, decision });
});
