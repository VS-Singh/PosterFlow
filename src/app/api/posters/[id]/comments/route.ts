import { NextResponse } from 'next/server';
import { requireApiProfile, handleApi, ApiError } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/server';
import { logActivity } from '@/lib/workflow';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };

/** Any team member can comment; replies attach to the top-level comment. */
export const POST = handleApi(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const profile = await requireApiProfile();
  const body = await req.json().catch(() => ({}));
  const text = typeof body.body === 'string' ? body.body.trim() : '';
  if (!text) throw new ApiError(400, 'Comment cannot be empty.');
  if (text.length > 4000) throw new ApiError(400, 'Comments are limited to 4,000 characters.');

  const db = createAdminClient();
  const { data: poster } = await db.from('posters').select('id,current_version').eq('id', id).maybeSingle();
  if (!poster) throw new ApiError(404, 'Poster not found.');

  let parentId: string | null = null;
  if (body.parentId) {
    const { data: parent } = await db.from('comments').select('id,poster_id,parent_id').eq('id', body.parentId).maybeSingle();
    if (!parent || parent.poster_id !== id) throw new ApiError(400, 'The comment you are replying to no longer exists.');
    parentId = parent.parent_id ?? parent.id;
  }

  let versionId: string | null = body.versionId ?? null;
  if (!versionId) {
    const { data: v } = await db.from('poster_versions').select('id').eq('poster_id', id).eq('version_number', poster.current_version).maybeSingle();
    versionId = v?.id ?? null;
  }

  const { data: comment, error } = await db
    .from('comments')
    .insert({ poster_id: id, version_id: versionId, parent_id: parentId, author_id: profile.id, body: text })
    .select()
    .single();
  if (error) throw new Error(error.message);
  await logActivity({ actorId: profile.id, action: parentId ? 'comment.replied' : 'comment.added', entityType: 'comment', entityId: comment.id, posterId: id });
  return NextResponse.json({ comment }, { status: 201 });
});
