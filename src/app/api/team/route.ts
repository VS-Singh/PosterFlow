import { NextResponse } from 'next/server';
import { handleApi, ApiError } from '@/lib/auth';
import { requirePermission, logAudit } from '@/lib/access';
import { createAdminClient } from '@/lib/supabase/server';
import { logActivity } from '@/lib/workflow';
import { appUrl, assertCanManage, listMembers } from '@/lib/team';
import { ROLE_LABELS, type Role } from '@/lib/types';

export const runtime = 'nodejs';

const COLORS = ['#4f46e5', '#0ea5e9', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6', '#ec4899', '#14b8a6'];

/** GET → all members with last sign-in and invitation state (Manage team). */
export const GET = handleApi(async () => {
  await requirePermission('manage_team');
  return NextResponse.json({ members: await listMembers() });
});

/**
 * POST → add a member.
 *   { mode: 'invite', email, fullName, role }            sends a Supabase invitation email
 *   { mode: 'password', email, fullName, role, password } creates the account with an initial password
 */
export const POST = handleApi(async (req: Request) => {
  const { profile: actor } = await requirePermission('manage_team');
  const body = await req.json().catch(() => ({}));
  const mode = body.mode === 'password' ? 'password' : 'invite';
  const email = String(body.email ?? '').trim().toLowerCase();
  const fullName = String(body.fullName ?? '').trim().slice(0, 120);
  const role = body.role as Role;

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError(400, 'Enter a valid email address.');
  if (!fullName) throw new ApiError(400, 'Enter the member’s full name.');
  if (!(role in ROLE_LABELS)) throw new ApiError(400, 'Choose a role.');
  // A new member is treated as a "designer" target for rank checks; the role check is what matters.
  assertCanManage(actor, { id: '', role: 'designer' }, role);

  const db = createAdminClient();
  let userId: string;
  if (mode === 'password') {
    const password = String(body.password ?? '');
    if (password.length < 8) throw new ApiError(400, 'The initial password must be at least 8 characters.');
    const { data, error } = await db.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
      app_metadata: { role },
    });
    if (error) throw new ApiError(400, /already/i.test(error.message) ? 'A user with this email already exists.' : error.message);
    userId = data.user.id;
  } else {
    const { data, error } = await db.auth.admin.inviteUserByEmail(email, {
      data: { full_name: fullName },
      redirectTo: `${appUrl()}/auth/confirm`,
    });
    if (error) {
      const msg = /already/i.test(error.message)
        ? 'A user with this email already exists.'
        : /rate limit/i.test(error.message)
          ? 'Supabase’s email rate limit was reached. Try again later, or configure custom SMTP in Supabase.'
          : `Could not send the invitation: ${error.message}`;
      throw new ApiError(400, msg);
    }
    userId = data.user.id;
    // Invitations can't set app_metadata, so set the role right after.
    await db.auth.admin.updateUserById(userId, { app_metadata: { role } });
  }

  const color = COLORS[Math.floor(Math.random() * COLORS.length)];
  const { error: pErr } = await db.from('profiles').upsert({ id: userId, email, full_name: fullName, role, avatar_color: color, is_active: true });
  if (pErr) throw new Error(pErr.message);

  await logActivity({ actorId: actor.id, action: 'team.member_added', entityType: 'profile', entityId: userId, details: { email, role, mode } });
  await logAudit({ actorId: actor.id, action: mode === 'invite' ? 'user.invited' : 'user.created', targetType: 'user', targetId: userId, details: { email, role } });
  return NextResponse.json({ id: userId, mode }, { status: 201 });
});
