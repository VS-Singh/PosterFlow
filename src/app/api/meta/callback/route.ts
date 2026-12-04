import { NextResponse, type NextRequest } from 'next/server';
import { getAccess, logAudit } from '@/lib/access';
import { encryptSecret } from '@/lib/crypto';
import { MetaError, encryptPages, exchangeCodeForUserToken, listPages, metaConfig, syncConnection, updateConnection, getConnection } from '@/lib/meta';

export const runtime = 'nodejs';
export const maxDuration = 60;

function back(req: NextRequest, params: Record<string, string>) {
  const url = new URL('/admin/integrations', req.nextUrl.origin);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = NextResponse.redirect(url);
  res.cookies.delete({ name: 'pf_meta_state', path: '/api/meta' });
  return res;
}

/**
 * Meta redirects here after the person approves. We exchange the code for a
 * long-lived user token, list their Pages, and keep everything encrypted server-side.
 * One Page → connected straight away; several → the admin picks one.
 */
export async function GET(req: NextRequest) {
  const access = await getAccess();
  if (!access || !access.perms.has('manage_integrations')) {
    return back(req, { error: 'Only a signed-in member with “Manage integrations” permission can connect Facebook.' });
  }
  const sp = req.nextUrl.searchParams;
  if (sp.get('error')) return back(req, { error: `Facebook returned: ${sp.get('error_description') || sp.get('error_reason') || sp.get('error')}` });
  const state = sp.get('state');
  const expected = req.cookies.get('pf_meta_state')?.value;
  if (!state || !expected || state !== expected) return back(req, { error: 'The Facebook sign-in expired or was tampered with. Please try again.' });
  const code = sp.get('code');
  if (!code || !metaConfig().configured) return back(req, { error: 'Facebook did not return an authorization code.' });

  try {
    const userToken = await exchangeCodeForUserToken(code);
    const pages = (await listPages(userToken)).filter((p) => p.access_token);
    if (!pages.length) {
      return back(req, {
        error: 'No Facebook Pages were shared with PosterFlow. Reconnect and tick the GetSetFix Page, or check you are an admin of the Page.',
      });
    }
    const actor = access.profile;
    if (pages.length === 1) {
      const p = pages[0];
      await updateConnection({
        status: 'connected',
        page_id: p.id,
        page_name: p.name,
        page_picture_url: p.picture,
        page_token_encrypted: encryptSecret(p.access_token),
        ig_user_id: p.ig?.id ?? null,
        ig_username: p.ig?.username ?? null,
        ig_name: p.ig?.name ?? null,
        ig_picture_url: p.ig?.picture ?? null,
        pending_pages_encrypted: null,
        connected_by: actor.id,
        connected_at: new Date().toISOString(),
        last_error: null,
      });
      const conn = await getConnection();
      if (conn) await syncConnection(conn).catch(() => undefined);
      await logAudit({ actorId: actor.id, action: 'integration.meta_connected', targetType: 'integration', targetId: 'meta', details: { page: p.name, instagram: p.ig?.username ?? null } });
      return back(req, { connected: '1' });
    }
    await updateConnection({ status: 'pending_page', pending_pages_encrypted: encryptPages(pages), connected_by: actor.id, last_error: null });
    return back(req, { choose: '1' });
  } catch (e) {
    const msg = e instanceof MetaError ? e.message : (e as Error).message;
    return back(req, { error: `Could not complete the Facebook connection: ${msg}` });
  }
}
