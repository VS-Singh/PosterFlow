import { NextResponse } from 'next/server';
import { handleApi, ApiError } from '@/lib/auth';
import { requirePermission, canActOnContent } from '@/lib/access';
import { createAdminClient } from '@/lib/supabase/server';
import { logActivity } from '@/lib/workflow';
import { PLATFORMS } from '@/lib/types';
import { deleteContent } from '@/lib/content-delete';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };

/** Edit poster details (designer who owns it, or admin). */
export const PATCH = handleApi(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { profile } = await requirePermission('edit_content');
  const db = createAdminClient();
  const { data: poster } = await db.from('posters').select('id,designer_id,status').eq('id', id).maybeSingle();
  if (!poster) throw new ApiError(404, 'Poster not found.');
  if (!canActOnContent(profile, poster.designer_id)) throw new ApiError(403, 'You can only edit your own posters.');
  if (poster.status === 'published') throw new ApiError(409, 'Published posters cannot be edited.');

  const body = await req.json().catch(() => ({}));
  const patch: Record<string, string> = {};
  const fields: [string, number][] = [['title', 160], ['description', 2000], ['campaign', 120], ['caption', 2200], ['hashtags', 500]];
  for (const [f, max] of fields) if (typeof body[f] === 'string') patch[f] = body[f].trim().slice(0, max);
  if (patch.title === '') throw new ApiError(400, 'Title cannot be empty.');
  if (typeof body.platform === 'string') {
    if (!PLATFORMS.some((p) => p.value === body.platform)) throw new ApiError(400, 'Unknown platform.');
    patch.platform = body.platform;
  }
  if (!Object.keys(patch).length) throw new ApiError(400, 'Nothing to update.');

  const { error } = await db.from('posters').update(patch).eq('id', id);
  if (error) throw new Error(error.message);
  await logActivity({ actorId: profile.id, action: 'poster.edited', entityType: 'poster', entityId: id, posterId: id, details: { fields: Object.keys(patch) } });
  return NextResponse.json({ ok: true });
});

/** Delete a poster (see lib/content-delete for the rules). */
export const DELETE = handleApi(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { profile } = await requirePermission('delete_content');
  return NextResponse.json({ ok: true, ...(await deleteContent(profile, 'poster', id)) });
});
