import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { handleApi, ApiError } from '@/lib/auth';
import { logAudit } from '@/lib/access';
import { createAdminClient } from '@/lib/supabase/server';
import { appUrl, requireSuperAdmin } from '@/lib/team';
import { isLoginIdEmail } from '@/lib/login-id';
import type { Profile } from '@/lib/types';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };

/**
 * POST { kind: 'recovery' | 'invite' } → email a password-reset link, or re-send an invitation.
 * The link opens /auth/confirm where the member sets a new password.
 */
export const POST = handleApi(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const actor = await requireSuperAdmin('send password emails');
  const body = await req.json().catch(() => ({}));
  const kind = body.kind === 'invite' ? 'invite' : 'recovery';

  const admin = createAdminClient();
  const { data: member } = await admin.from('profiles').select('*').eq('id', id).maybeSingle();
  if (!member) throw new ApiError(404, 'Team member not found.');
  if (isLoginIdEmail((member as Profile).email)) throw new ApiError(400, 'This account signs in with a login ID and has no email. Set a temporary password instead.');
  if (!(member as Profile).is_active) throw new ApiError(409, 'Reactivate this account before sending a link.');

  const redirectTo = `${appUrl()}/auth/confirm`;
  let error: { message: string } | null = null;
  if (kind === 'invite') {
    ({ error } = await admin.auth.admin.inviteUserByEmail(member.email, { redirectTo }));
  } else {
    // resetPasswordForEmail is the public flow that sends Supabase's recovery email.
    const anon = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      // Implicit flow: the link carries the session in the URL hash, so it works in any browser
      // (PKCE would tie it to a verifier stored on this server request).
      auth: { persistSession: false, autoRefreshToken: false, flowType: 'implicit' },
    });
    ({ error } = await anon.auth.resetPasswordForEmail(member.email, { redirectTo }));
  }
  if (error) {
    const msg = /rate limit/i.test(error.message)
      ? 'Supabase’s email rate limit was reached. Try again later, or configure custom SMTP in Supabase.'
      : /already been registered|already/i.test(error.message) && kind === 'invite'
        ? 'This member has already accepted the invitation. Send a password reset instead.'
        : `Could not send the email: ${error.message}`;
    throw new ApiError(400, msg);
  }
  await logAudit({ actorId: actor.id, action: kind === 'invite' ? 'user.invite_resent' : 'user.password_reset_sent', targetType: 'user', targetId: id, details: { email: member.email } });
  return NextResponse.json({ ok: true, kind });
});
