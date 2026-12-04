import { NextResponse } from 'next/server';
import { requireApiProfile, handleApi, ApiError } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/server';
import { logVideoActivity } from '@/lib/videos';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };

/** Any active team member can comment on a video; replies attach to the top-level comment. */
export const POST = handleApi(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const profile = await requireApiProfile();
  const body = await req.json().catch(() => ({}));
  const text = typeof body.body === 'string' ? body.body.trim() : '';
  if (!text) throw new ApiError(400, 'Comment cannot be empty.');
  if (text.length > 4000) throw new ApiError(400, 'Comments are limited to 4,000 characters.');

  const db = createAdminClient();
  const { data: video } = await db.from('videos').select('id,current_version').eq('id', id).maybeSingle();
  if (!video) throw new ApiError(404, 'Video not found.');

  let parentId: string | null = null;
  if (body.parentId) {
    const { data: parent } = await db.from('video_comments').select('id,video_id,parent_id').eq('id', body.parentId).maybeSingle();
    if (!parent || parent.video_id !== id) throw new ApiError(400, 'The comment you are replying to no longer exists.');
    parentId = parent.parent_id ?? parent.id;
  }
  const { data: v } = await db.from('video_versions').select('id').eq('video_id', id).eq('version_number', video.current_version).maybeSingle();

  const { data: comment, error } = await db
    .from('video_comments')
    .insert({ video_id: id, version_id: v?.id ?? null, parent_id: parentId, author_id: profile.id, body: text })
    .select()
    .single();
  if (error) throw new Error(error.message);
  await logVideoActivity({ actorId: profile.id, action: parentId ? 'video.comment.replied' : 'video.comment.added', entityType: 'video_comment', entityId: comment.id, videoId: id });
  return NextResponse.json({ comment }, { status: 201 });
});
