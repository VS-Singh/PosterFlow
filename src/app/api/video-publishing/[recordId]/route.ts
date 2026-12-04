import { NextResponse } from 'next/server';
import { handleApi, ApiError } from '@/lib/auth';
import { requirePermission } from '@/lib/access';
import { createAdminClient } from '@/lib/supabase/server';
import { logVideoActivity } from '@/lib/videos';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ recordId: string }> };

/**
 * Mark a queued video as published. The batch closes only when every queued
 * poster AND video in it has been published.
 */
export const POST = handleApi(async (req: Request, { params }: Ctx) => {
  const { recordId } = await params;
  const { profile } = await requirePermission('approve_content');
  const body = await req.json().catch(() => ({}));
  const postUrl = typeof body.postUrl === 'string' && body.postUrl.trim() ? body.postUrl.trim().slice(0, 500) : null;
  if (postUrl && !/^https?:\/\//i.test(postUrl)) throw new ApiError(400, 'The post link must start with http:// or https://');

  const db = createAdminClient();
  const { data: record } = await db.from('video_publishing_records').select('*, videos(status,title)').eq('id', recordId).maybeSingle();
  if (!record) throw new ApiError(404, 'Publishing record not found.');
  if (record.status === 'published') throw new ApiError(409, 'Already published.');
  if ((record.videos as { status: string } | null)?.status !== 'final_four') {
    throw new ApiError(409, 'Only manager-approved videos selected for publishing can be published.');
  }

  const now = new Date().toISOString();
  const { error } = await db
    .from('video_publishing_records')
    .update({ status: 'published', published_by: profile.id, published_at: now, post_url: postUrl })
    .eq('id', recordId);
  if (error) throw new ApiError(409, error.message);
  await db.from('videos').update({ status: 'published' }).eq('id', record.video_id);

  const [{ count: posterQueued }, { count: videoQueued }] = await Promise.all([
    db.from('publishing_records').select('id', { count: 'exact', head: true }).eq('batch_id', record.batch_id).eq('status', 'queued'),
    db.from('video_publishing_records').select('id', { count: 'exact', head: true }).eq('batch_id', record.batch_id).eq('status', 'queued'),
  ]);
  let batchClosed = false;
  if ((posterQueued ?? 0) + (videoQueued ?? 0) === 0) {
    await db.from('publishing_batches').update({ status: 'published', published_at: now }).eq('id', record.batch_id);
    batchClosed = true;
  }
  await logVideoActivity({ actorId: profile.id, action: 'video.published', entityType: 'video_publishing_record', entityId: recordId, videoId: record.video_id, details: { postUrl, batchClosed } });
  return NextResponse.json({ ok: true, batchClosed });
});
