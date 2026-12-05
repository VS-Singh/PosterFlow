import { NextResponse } from 'next/server';
import { handleApi, ApiError } from '@/lib/auth';
import { logAudit } from '@/lib/access';
import { assertNotDeleted, assertPassword, authErrorMessage, loadMember, requireSuperAdmin, setAppMetadata } from '@/lib/team';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };

/**
 * POST { password, confirmPassword } → set a temporary password (Super Admin only).
 * The member must replace it at their next sign-in; until then any open session of
 * theirs can only reach the change-password page, which asks for the current password.
 * The password goes straight to Supabase Auth (stored only as a hash) and is never logged.
 */
export const POST = handleApi(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const actor = await requireSuperAdmin('reset passwords');
  if (id === actor.id) throw new ApiError(400, 'Change your own password from your account page instead.');
  const member = await loadMember(id);
  assertNotDeleted(member);
  const body = await req.json().catch(() => ({}));
  const password = assertPassword(body.password);
  if (body.confirmPassword !== undefined && body.confirmPassword !== password) throw new ApiError(400, 'The two passwords don’t match.');

  try {
    await setAppMetadata(id, { must_change_password: true }, { password });
  } catch (e) {
    throw e instanceof ApiError ? new ApiError(e.status, authErrorMessage(e.message)) : e;
  }
  await logAudit({ actorId: actor.id, action: 'user.password_reset', targetType: 'user', targetId: id, details: { email: member.email, must_change_password: true } });
  return NextResponse.json({ ok: true });
});
