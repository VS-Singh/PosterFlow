import { NextResponse } from 'next/server';
import { handleApi, ApiError } from '@/lib/auth';
import { requirePermission } from '@/lib/access';
import { createAdminClient } from '@/lib/supabase/server';
import { logActivity } from '@/lib/workflow';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ recordId: string }> };

/** Mark a queued Final Four poster as published. When the whole batch is published, the batch closes. */
export const POST = handleApi(async (req: Request, { params }: Ctx) => {
  const { recordId } = await params;
  const { profile } = await requirePermission('approve_content');
  const body = await req.json().catch(() => ({}));
  const postUrl = typeof body.postUrl === 'string' && body.postUrl.trim() ? body.postUrl.trim().slice(0, 500) : null;
  if (postUrl && !/^https?:\/\//i.test(postUrl)) throw new ApiError(400, 'The post link must start with http:// or https://');

  const db = createAdminClient();
  const { data: record } = await db.from('publishing_records').select('*, posters(status,title)').eq('id', recordId).maybeSingle();
  if (!record) throw new ApiError(404, 'Publishing record not found.');
  if (record.status === 'published') throw new ApiError(409, 'Already published.');
  const posterStatus = (record.posters as { status: string } | null)?.status;
  if (posterStatus !== 'final_four') {
    throw new ApiError(409, 'Only manager-approved posters selected for the Final Four can be published.');
  }

  const now = new Date().toISOString();
  const { error } = await db
    .from('publishing_records')
    .update({ status: 'published', published_by: profile.id, published_at: now, post_url: postUrl })
    .eq('id', recordId);
  if (error) throw new ApiError(409, error.message);
  await db.from('posters').update({ status: 'published' }).eq('id', record.poster_id);

  const { count: remaining } = await db
    .from('publishing_records')
    .select('id', { count: 'exact', head: true })
    .eq('batch_id', record.batch_id)
    .eq('status', 'queued');
  // Videos queued in the same batch also keep it open. If the video tables do not
  // exist yet (migration 0002 not applied) the query errors and count is null → 0.
  const { count: videosRemaining } = await db
    .from('video_publishing_records')
    .select('id', { count: 'exact', head: true })
    .eq('batch_id', record.batch_id)
    .eq('status', 'queued');
  let batchClosed = false;
  if ((remaining ?? 0) + (videosRemaining ?? 0) === 0) {
    await db.from('publishing_batches').update({ status: 'published', published_at: now }).eq('id', record.batch_id);
    batchClosed = true;
  }
  await logActivity({
    actorId: profile.id,
    action: 'poster.published',
    entityType: 'publishing_record',
    entityId: recordId,
    posterId: record.poster_id,
    details: { postUrl, batchClosed },
  });
  return NextResponse.json({ ok: true, batchClosed });
});
