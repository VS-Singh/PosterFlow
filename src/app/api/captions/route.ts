import { NextResponse, type NextRequest } from 'next/server';
import { handleApi, ApiError } from '@/lib/auth';
import { getAccess, logAudit } from '@/lib/access';
import { createAdminClient } from '@/lib/supabase/server';
import { logActivity } from '@/lib/workflow';
import { logVideoActivity } from '@/lib/videos';
import { canEditCaption, captionHistory, loadCaptionTarget, type AssetKind } from '@/lib/captions';
import { CAPTION_MAX, HASHTAGS_MAX, formatHashtags, parseHashtags } from '@/lib/hashtags';

export const runtime = 'nodejs';

const kindOf = (v: unknown): AssetKind => {
  if (v === 'poster' || v === 'video') return v;
  throw new ApiError(400, 'Choose a poster or a video.');
};

/** GET ?kind=poster|video&id= → whether you can edit, and the edit history. */
export const GET = handleApi(async (req: NextRequest) => {
  const access = await getAccess();
  if (!access) throw new ApiError(401, 'You are not signed in, or your account is inactive.');
  const kind = kindOf(req.nextUrl.searchParams.get('kind'));
  const id = req.nextUrl.searchParams.get('id') ?? '';
  const item = await loadCaptionTarget(kind, id);
  if (!item) throw new ApiError(404, 'Not found.');
  return NextResponse.json({
    canEdit: canEditCaption(access.profile, access.perms, item),
    caption: item.caption,
    hashtags: item.hashtags,
    history: await captionHistory(kind, id),
  });
});

/**
 * PUT { kind, id, caption, hashtags, base: { caption, hashtags } } → save.
 * `base` is what the editor started from: if someone else saved in the meantime the
 * request is refused (409) instead of silently overwriting their change.
 * Saving never re-publishes or edits posts already on Facebook/Instagram.
 */
export const PUT = handleApi(async (req: Request) => {
  const access = await getAccess();
  if (!access) throw new ApiError(401, 'You are not signed in, or your account is inactive.');
  const body = await req.json().catch(() => ({}));
  const kind = kindOf(body.kind);
  const item = await loadCaptionTarget(kind, String(body.id ?? ''));
  if (!item) throw new ApiError(404, 'Not found.');
  if (!canEditCaption(access.profile, access.perms, item)) {
    throw new ApiError(403, item.status === 'published' ? 'Only members with “Edit captions & hashtags” can change a published item’s caption.' : 'You don’t have permission to edit this caption.');
  }

  if (typeof body.caption !== 'string' || typeof body.hashtags !== 'string') throw new ApiError(400, 'Send both the caption and the hashtags.');
  const caption = body.caption.replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '').trim();
  if (caption.length > CAPTION_MAX) throw new ApiError(400, `Captions can be at most ${CAPTION_MAX.toLocaleString()} characters (Instagram’s limit). This one has ${caption.length.toLocaleString()}.`);
  const tags = parseHashtags(body.hashtags);
  if (tags.length > HASHTAGS_MAX) throw new ApiError(400, `Use at most ${HASHTAGS_MAX} hashtags (Instagram’s limit). This has ${tags.length}.`);
  const hashtags = formatHashtags(tags);

  const base = body.base as { caption?: unknown; hashtags?: unknown } | undefined;
  if (base && (base.caption !== item.caption || base.hashtags !== item.hashtags)) {
    return NextResponse.json(
      { error: 'Someone else changed this caption while you were editing. Their version is now shown: review it and save again.', current: { caption: item.caption, hashtags: item.hashtags } },
      { status: 409 },
    );
  }
  if (caption === item.caption && hashtags === item.hashtags) return NextResponse.json({ ok: true, unchanged: true, caption, hashtags });

  const db = createAdminClient();
  // Only write if the row still has the values we checked (guards against a race between two saves).
  const { data: updated, error } = await db
    .from(kind === 'poster' ? 'posters' : 'videos')
    .update({ caption, hashtags })
    .eq('id', item.id)
    .eq('updated_at', item.updated_at)
    .select('id');
  if (error) throw new Error(error.message);
  if (!updated?.length) throw new ApiError(409, 'Someone else saved a change at the same moment. Reload and try again.');

  const changed = [caption !== item.caption && 'caption', hashtags !== item.hashtags && 'hashtags'].filter(Boolean);
  const { profile } = access;
  const hist = await db.from('caption_history').insert({
    asset_type: kind,
    poster_id: kind === 'poster' ? item.id : null,
    video_id: kind === 'video' ? item.id : null,
    asset_code: item.code,
    caption_before: item.caption,
    caption_after: caption,
    hashtags_before: item.hashtags,
    hashtags_after: hashtags,
    edited_by: profile.id,
  });
  if (hist.error) console.warn('[captions] history not recorded (run migration 0007):', hist.error.message);

  await logAudit({ actorId: profile.id, action: 'content.caption_edited', targetType: kind, targetId: item.id, details: { code: item.code, title: item.title, changed } });
  if (kind === 'poster') await logActivity({ actorId: profile.id, action: 'poster.caption_edited', entityType: 'poster', entityId: item.id, posterId: item.id, details: { changed } });
  else await logVideoActivity({ actorId: profile.id, action: 'video.caption_edited', entityType: 'video', entityId: item.id, videoId: item.id, details: { changed } });

  return NextResponse.json({ ok: true, caption, hashtags, changed });
});
