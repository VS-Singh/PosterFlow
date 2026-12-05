import { NextResponse } from 'next/server';
import { handleApi, ApiError } from '@/lib/auth';
import { requirePermission, logAudit } from '@/lib/access';
import { createAdminClient } from '@/lib/supabase/server';
import { logActivity } from '@/lib/workflow';
import { appUrl, assertPassword, authErrorMessage, listMembers, requireSuperAdmin } from '@/lib/team';
import { isLoginIdEmail, toAuthEmail } from '@/lib/login-id';
import { ROLE_LABELS, type Role } from '@/lib/types';

export const runtime = 'nodejs';

const COLORS = ['#4f46e5', '#0ea5e9', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6', '#ec4899', '#14b8a6'];

/** GET → members with status, last sign-in and created date (anyone who can manage the team may view). */
export const GET = handleApi(async (req: Request) => {
  await requirePermission('manage_team');
  const includeDeleted = new URL(req.url).searchParams.get('deleted') === '1';
  return NextResponse.json({ members: await listMembers({ includeDeleted }) });
});

/**
 * POST → add a member (Super Admin only).
 *   { mode: 'password', fullName, login, role, password, confirmPassword }
 *       creates the account directly; the member must replace the password at first sign-in
 *   { mode: 'invite', fullName, login (a real email), role }
 *       sends a Supabase invitation email instead
 * The password is passed straight to Supabase Auth (which stores only a hash). It is never
 * logged, stored by PosterFlow or returned.
 */
export const POST = handleApi(async (req: Request) => {
  const actor = await requireSuperAdmin('create accounts');
  const body = await req.json().catch(() => ({}));
  const mode = body.mode === 'invite' ? 'invite' : 'password';
  const fullName = String(body.fullName ?? '').trim().slice(0, 120);
  const email = toAuthEmail(String(body.login ?? body.email ?? ''));
  const role = body.role as Role;

  if (!fullName) throw new ApiError(400, 'Enter the member’s full name.');
  if (!email) throw new ApiError(400, 'Enter a valid email address or login ID.');
  if (!(role in ROLE_LABELS)) throw new ApiError(400, 'Choose a role.');

  const db = createAdminClient();
  let userId: string;
  if (mode === 'password') {
    const password = assertPassword(body.password);
    if (body.confirmPassword !== undefined && body.confirmPassword !== password) throw new ApiError(400, 'The two passwords don’t match.');
    const { data, error } = await db.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
      app_metadata: { role, must_change_password: true },
    });
    if (error) throw new ApiError(400, authErrorMessage(error.message));
    userId = data.user.id;
  } else {
    if (isLoginIdEmail(email)) throw new ApiError(400, 'Invitations need a real email address. Use “Create account” for a login ID.');
    const { data, error } = await db.auth.admin.inviteUserByEmail(email, { data: { full_name: fullName }, redirectTo: `${appUrl()}/auth/confirm` });
    if (error) throw new ApiError(400, /rate limit/i.test(error.message) ? 'Supabase’s email rate limit was reached. Try again later, or set up custom SMTP in Supabase.' : authErrorMessage(error.message));
    userId = data.user.id;
    await db.auth.admin.updateUserById(userId, { app_metadata: { ...(data.user.app_metadata ?? {}), role } });
  }

  const color = COLORS[Math.floor(Math.random() * COLORS.length)];
  const { error: pErr } = await db.from('profiles').upsert({ id: userId, email, full_name: fullName, role, avatar_color: color, is_active: true });
  if (pErr) throw new Error(pErr.message);

  await logActivity({ actorId: actor.id, action: 'team.member_added', entityType: 'profile', entityId: userId, details: { email, role, mode } });
  await logAudit({ actorId: actor.id, action: mode === 'invite' ? 'user.invited' : 'user.created', targetType: 'user', targetId: userId, details: { email, role, must_change_password: mode === 'password' } });
  return NextResponse.json({ id: userId, mode, login: email }, { status: 201 });
});
