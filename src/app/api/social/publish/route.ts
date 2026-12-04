import { NextResponse } from 'next/server';
import { handleApi, ApiError } from '@/lib/auth';
import { getAccess, logAudit } from '@/lib/access';
import { createAdminClient } from '@/lib/supabase/server';
import { getConnection, publicConnection } from '@/lib/meta';
import { APPROVED_STATUSES, loadAssetMedia, precheck, type Platform } from '@/lib/social-media';
import { runPublication } from '@/lib/social-publish';
import type { Permission } from '@/lib/permissions';

export const runtime = 'nodejs';
export const maxDuration = 300;

const PERM: Record<Platform, Permission> = { facebook: 'publish_facebook', instagram: 'publish_instagram' };

/** GET ?assetType=&assetId= → checks per platform before publishing (no Meta calls). */
export const GET = handleApi(async (req: Request) => {
  const access = await getAccess();
  if (!access) throw new ApiError(401, 'You are not signed in.');
  const url = new URL(req.url);
  const assetType = url.searchParams.get('assetType') === 'video' ? 'video' : 'poster';
  const media = await loadAssetMedia(assetType, String(url.searchParams.get('assetId')));
  if (!media) throw new ApiError(404, 'Content not found.');
  const conn = await getConnection();
  const caption = [media.caption, media.hashtags].filter(Boolean).join('\n\n');
  return NextResponse.json({
    connection: publicConnection(conn),
    media: { kind: media.kind, items: media.items.map((i) => ({ slide: i.slide, mime: i.mime, sizeBytes: i.sizeBytes, width: i.width, height: i.height })), title: media.title, code: media.code },
    defaultCaption: caption,
    checks: { facebook: precheck(media, 'facebook', caption), instagram: precheck(media, 'instagram', caption) },
    allowed: { facebook: access.perms.has('publish_facebook'), instagram: access.perms.has('publish_instagram') },
  });
});

/**
 * POST { assetType, assetId, targets: [{ platform, caption }], draft?: boolean, allowRepeat?: boolean }
 * Creates one history record per platform and publishes it now (or saves a draft).
 * Each platform is independent: one failing doesn't stop the other.
 */
export const POST = handleApi(async (req: Request) => {
  const access = await getAccess();
  if (!access) throw new ApiError(401, 'You are not signed in, or your account is inactive.');
  const { profile, perms } = access;
  const body = await req.json().catch(() => ({}));
  const assetType = body.assetType === 'video' ? 'video' : 'poster';
  const assetId = String(body.assetId ?? '');
  const targets: { platform: Platform; caption: string }[] = Array.isArray(body.targets) ? body.targets : [];
  if (!targets.length) throw new ApiError(400, 'Choose Facebook, Instagram or both.');

  for (const t of targets) {
    if (t.platform !== 'facebook' && t.platform !== 'instagram') throw new ApiError(400, 'Unknown platform.');
    if (!perms.has(PERM[t.platform])) throw new ApiError(403, `You don't have permission to publish to ${t.platform === 'facebook' ? 'Facebook' : 'Instagram'}.`);
    t.caption = String(t.caption ?? '').slice(0, 70000);
  }

  const media = await loadAssetMedia(assetType, assetId);
  if (!media) throw new ApiError(404, 'Content not found.');
  if (!APPROVED_STATUSES.includes(media.status)) throw new ApiError(409, 'Only content approved by a Manager/Admin can be published.');

  const db = createAdminClient();
  const assetCol = assetType === 'poster' ? 'poster_id' : 'video_id';
  for (const t of targets) {
    const { data: existing, error } = await db
      .from('social_publications')
      .select('id,status,published_at,updated_at')
      .eq(assetCol, assetId)
      .eq('platform', t.platform)
      .in('status', ['publishing', 'published'])
      .order('created_at', { ascending: false })
      .limit(1);
    if (error) throw new ApiError(503, 'Publishing history is not set up yet. Run database migrations 0004 and 0005.');
    const last = existing?.[0];
    if (last?.status === 'publishing' && Date.now() - new Date(last.updated_at).getTime() < 10 * 60_000) {
      throw new ApiError(409, `This is already being published to ${t.platform === 'facebook' ? 'Facebook' : 'Instagram'}. Wait for it to finish.`);
    }
    if (last?.status === 'published' && !body.allowRepeat) {
      throw new ApiError(409, `Already published to ${t.platform === 'facebook' ? 'Facebook' : 'Instagram'}. Confirm to publish it again.`);
    }
  }

  const results = [];
  for (const t of targets) {
    const { data: row, error } = await db
      .from('social_publications')
      .insert({
        asset_type: assetType,
        [assetCol]: assetId,
        asset_title: media.title,
        asset_code: media.code,
        version_number: media.versionNumber,
        platform: t.platform,
        status: 'draft',
        media_kind: media.kind,
        media_count: media.items.length,
        caption: t.caption,
        created_by: profile.id,
      })
      .select('id')
      .single();
    if (error) throw new Error(error.message);
    if (body.draft) {
      results.push({ id: row.id, platform: t.platform, status: 'draft' as const });
      continue;
    }
    const r = await runPublication(row.id);
    await logAudit({
      actorId: profile.id,
      action: r.status === 'published' ? 'social.published' : 'social.publish_failed',
      targetType: assetType,
      targetId: assetId,
      details: { platform: t.platform, code: media.code, publication: row.id, external: r.externalId ?? null, error: r.error ?? null },
    });
    results.push({ id: row.id, platform: t.platform, ...r });
  }
  return NextResponse.json({ results });
});
