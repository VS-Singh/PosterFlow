import { NextResponse } from 'next/server';
import { handleApi, ApiError } from '@/lib/auth';
import { requirePermission, logAudit } from '@/lib/access';
import { encryptSecret } from '@/lib/crypto';
import { MetaError, decryptPages, getConnection, publicConnection, syncConnection, updateConnection } from '@/lib/meta';

export const runtime = 'nodejs';
export const maxDuration = 60;

/** GET → connection status (no tokens) + Page choices while one must be picked. */
export const GET = handleApi(async () => {
  await requirePermission('manage_integrations');
  const conn = await getConnection();
  const choices =
    conn?.status === 'pending_page' && conn.pending_pages_encrypted
      ? decryptPages(conn.pending_pages_encrypted).map((p) => ({ id: p.id, name: p.name, picture: p.picture, instagram: p.ig?.username ?? null }))
      : [];
  return NextResponse.json({ connection: publicConnection(conn), choices });
});

/**
 * POST { action } →
 *   'select', pageId   choose the Page after connecting (when several were shared)
 *   'sync'             re-check the token and refresh Page / Instagram details ("Connect Instagram")
 *   'disconnect'       forget the Page token and Instagram account
 */
export const POST = handleApi(async (req: Request) => {
  const { profile } = await requirePermission('manage_integrations');
  const body = await req.json().catch(() => ({}));
  const conn = await getConnection();
  if (!conn) throw new ApiError(503, 'Run database migrations 0004 and 0005 first.');

  if (body.action === 'select') {
    if (conn.status !== 'pending_page' || !conn.pending_pages_encrypted) throw new ApiError(409, 'There is no Page choice waiting. Connect Facebook again.');
    const page = decryptPages(conn.pending_pages_encrypted).find((p) => p.id === String(body.pageId));
    if (!page) throw new ApiError(400, 'That Page is not in the list Facebook shared.');
    await updateConnection({
      status: 'connected',
      page_id: page.id,
      page_name: page.name,
      page_picture_url: page.picture,
      page_token_encrypted: encryptSecret(page.access_token),
      ig_user_id: page.ig?.id ?? null,
      ig_username: page.ig?.username ?? null,
      ig_name: page.ig?.name ?? null,
      ig_picture_url: page.ig?.picture ?? null,
      pending_pages_encrypted: null,
      connected_at: new Date().toISOString(),
      last_error: null,
    });
    const fresh = await getConnection();
    if (fresh) await syncConnection(fresh).catch(() => undefined);
    await logAudit({ actorId: profile.id, action: 'integration.meta_connected', targetType: 'integration', targetId: 'meta', details: { page: page.name, instagram: page.ig?.username ?? null } });
    return NextResponse.json({ connection: publicConnection(await getConnection()) });
  }

  if (body.action === 'sync') {
    if (!conn.page_token_encrypted) throw new ApiError(409, 'Connect Facebook first. Instagram is linked through the Facebook Page.');
    try {
      const fresh = await syncConnection(conn);
      await logAudit({ actorId: profile.id, action: 'integration.meta_synced', targetType: 'integration', targetId: 'meta', details: { instagram: fresh.ig_username } });
      return NextResponse.json({
        connection: publicConnection(await getConnection()),
        message: fresh.ig_user_id ? `Instagram @${fresh.ig_username} is connected.` : 'Facebook is connected, but no Instagram Professional account is linked to this Page.',
      });
    } catch (e) {
      throw new ApiError(502, e instanceof MetaError ? e.message : (e as Error).message);
    }
  }

  if (body.action === 'disconnect') {
    await updateConnection({
      status: 'disconnected',
      page_id: null,
      page_name: null,
      page_picture_url: null,
      page_token_encrypted: null,
      ig_user_id: null,
      ig_username: null,
      ig_name: null,
      ig_picture_url: null,
      pending_pages_encrypted: null,
      scopes: [],
      token_expires_at: null,
      connected_at: null,
      last_error: null,
    });
    await logAudit({ actorId: profile.id, action: 'integration.meta_disconnected', targetType: 'integration', targetId: 'meta', details: { page: conn.page_name } });
    return NextResponse.json({ connection: publicConnection(await getConnection()) });
  }

  throw new ApiError(400, 'Unknown action.');
});
