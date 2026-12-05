import { NextResponse } from 'next/server';
import { createClient as createPlainClient } from '@supabase/supabase-js';
import { handleApi, ApiError } from '@/lib/auth';
import { logAudit } from '@/lib/access';
import { createClient } from '@/lib/supabase/server';
import { assertPassword, authErrorMessage, setAppMetadata } from '@/lib/team';

export const runtime = 'nodejs';

/**
 * POST { currentPassword, newPassword, confirmPassword } → change your own password.
 * Also clears the "must change temporary password" flag. The current password is checked
 * against Supabase Auth first, so a stolen session alone can't change the password.
 */
export const POST = handleApi(async (req: Request) => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user?.email) throw new ApiError(401, 'You are not signed in.');

  const body = await req.json().catch(() => ({}));
  const current = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const next = assertPassword(body.newPassword);
  if (body.confirmPassword !== undefined && body.confirmPassword !== next) throw new ApiError(400, 'The two new passwords don’t match.');
  if (!current) throw new ApiError(400, 'Enter your current password.');
  if (current === next) throw new ApiError(400, 'Choose a password different from your current one.');

  // Verify the current password with a throwaway client (no cookies, no stored session).
  const check = createPlainClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error: signInErr } = await check.auth.signInWithPassword({ email: user.email, password: current });
  if (signInErr) throw new ApiError(400, /invalid login/i.test(signInErr.message) ? 'Your current password is incorrect.' : authErrorMessage(signInErr.message));
  // End only this verification session ('local'); the default ('global') would also sign the
  // member out of the browser they are using.
  await check.auth.signOut({ scope: 'local' }).catch(() => undefined);

  // Change it through the member's own session so they stay signed in on this device.
  // (An admin-level password change makes Supabase end every session, which would
  // send them straight back to the sign-in page.)
  let signedOut = false;
  const { error: upErr } = await supabase.auth.updateUser({ password: next });
  if (upErr) {
    if (/weak|short|characters|pwned|leaked|same/i.test(upErr.message)) throw new ApiError(400, authErrorMessage(upErr.message));
    // e.g. Supabase requires re-authentication for older sessions: fall back to the admin API.
    try {
      await setAppMetadata(user.id, {}, { password: next });
      signedOut = true;
    } catch (e) {
      throw e instanceof ApiError ? new ApiError(e.status, authErrorMessage(e.message)) : e;
    }
  }
  // Clear the temporary-password flag (server-only metadata; doesn't affect sessions).
  if (user.app_metadata?.must_change_password === true) await setAppMetadata(user.id, { must_change_password: false });

  await logAudit({ actorId: user.id, action: 'user.password_changed', targetType: 'user', targetId: user.id, details: { email: user.email, was_temporary: user.app_metadata?.must_change_password === true } });
  return NextResponse.json({ ok: true, signedOut });
});
