import { NextResponse } from 'next/server';
import { handleApi, ApiError } from '@/lib/auth';
import { getAccess, logAudit } from '@/lib/access';
import { createAdminClient } from '@/lib/supabase/server';
import { runPublication } from '@/lib/social-publish';

export const runtime = 'nodejs';
export const maxDuration = 300;
type Ctx = { params: Promise<{ id: string }> };

/**
 * POST { caption? } → publish a draft, or retry a failed publication.
 * The caption can be corrected before retrying.
 */
export const POST = handleApi(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const access = await getAccess();
  if (!access) throw new ApiError(401, 'You are not signed in, or your account is inactive.');
  const db = createAdminClient();
  const { data: pub } = await db.from('social_publications').select('*').eq('id', id).maybeSingle();
  if (!pub) throw new ApiError(404, 'Publishing record not found.');
  const perm = pub.platform === 'facebook' ? 'publish_facebook' : 'publish_instagram';
  if (!access.perms.has(perm)) throw new ApiError(403, `You don't have permission to publish to ${pub.platform === 'facebook' ? 'Facebook' : 'Instagram'}.`);
  if (pub.status === 'published') throw new ApiError(409, 'This was already published.');
  if (pub.status === 'publishing' && Date.now() - new Date(pub.updated_at).getTime() < 10 * 60_000) throw new ApiError(409, 'This is being published right now.');

  const body = await req.json().catch(() => ({}));
  if (typeof body.caption === 'string') await db.from('social_publications').update({ caption: body.caption.slice(0, 70000) }).eq('id', id);

  const r = await runPublication(id);
  await logAudit({
    actorId: access.profile.id,
    action: r.status === 'published' ? 'social.published' : 'social.publish_failed',
    targetType: pub.asset_type,
    targetId: pub.poster_id ?? pub.video_id,
    details: { platform: pub.platform, code: pub.asset_code, publication: id, retry: pub.status === 'failed', error: r.error ?? null },
  });
  return NextResponse.json({ id, platform: pub.platform, ...r });
});
