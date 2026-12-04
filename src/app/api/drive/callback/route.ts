import { NextResponse, type NextRequest } from 'next/server';
import { getAccess, logAudit } from '@/lib/access';
import { exchangeCode, driveErrorMessage, DRIVE_SCOPES } from '@/lib/drive';
import { encryptSecret } from '@/lib/crypto';
import { createAdminClient } from '@/lib/supabase/server';
import { logActivity } from '@/lib/workflow';

export const runtime = 'nodejs';

function back(req: NextRequest, params: Record<string, string>) {
  const url = new URL('/settings/drive', req.nextUrl.origin);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = NextResponse.redirect(url);
  res.cookies.delete({ name: 'pf_oauth_state', path: '/api/drive' });
  return res;
}

/** Google redirects here after consent. Stores the encrypted refresh token server-side. */
export async function GET(req: NextRequest) {
  const access = await getAccess();
  if (!access || !access.perms.has('manage_integrations')) {
    return back(req, { error: 'Only a signed-in member with “Manage integrations” permission can connect Google Drive.' });
  }
  const profile = access.profile;

  const sp = req.nextUrl.searchParams;
  if (sp.get('error')) return back(req, { error: `Google returned: ${sp.get('error')}` });

  const state = sp.get('state');
  const expected = req.cookies.get('pf_oauth_state')?.value;
  if (!state || !expected || state !== expected) {
    return back(req, { error: 'The authorization request expired or was tampered with. Please try again.' });
  }
  const code = sp.get('code');
  if (!code) return back(req, { error: 'Google did not return an authorization code.' });

  try {
    const { tokens, email } = await exchangeCode(code);
    if (!tokens.refresh_token) {
      return back(req, {
        error:
          'Google did not return a refresh token. Remove PosterFlow from https://myaccount.google.com/permissions and connect again.',
      });
    }
    const granted = tokens.scope ?? '';
    if (!granted.includes('https://www.googleapis.com/auth/drive')) {
      return back(req, { error: 'Drive access was not granted. Please tick the Google Drive permission on the consent screen.' });
    }
    const { error } = await createAdminClient()
      .from('drive_settings')
      .update({
        refresh_token_encrypted: encryptSecret(tokens.refresh_token),
        connected_email: email,
        scope: granted || DRIVE_SCOPES.join(' '),
        connected_by: profile.id,
        connected_at: new Date().toISOString(),
        last_test_at: null,
        last_test_ok: null,
        last_test_message: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', 1);
    if (error) throw new Error(error.message);
    await logActivity({ actorId: profile.id, action: 'drive.connected', entityType: 'settings', details: { email } });
    await logAudit({ actorId: profile.id, action: 'integration.drive_connected', targetType: 'integration', targetId: 'google_drive', details: { email } });
    return back(req, { connected: '1' });
  } catch (e) {
    return back(req, { error: `Could not complete Google authorization: ${driveErrorMessage(e)}` });
  }
}
