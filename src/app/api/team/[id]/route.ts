import { NextResponse } from 'next/server';
import { handleApi, ApiError } from '@/lib/auth';
import { requirePermission, logAudit } from '@/lib/access';
import { createAdminClient } from '@/lib/supabase/server';
import { logActivity } from '@/lib/workflow';
import { assertCanManage, assertKeepsASuperAdmin } from '@/lib/team';
import { ROLE_LABELS, type Profile, type Role } from '@/lib/types';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };

async function loadMember(id: string): Promise<Profile> {
  const { data } = await createAdminClient().from('profiles').select('*').eq('id', id).maybeSingle();
  if (!data) throw new ApiError(404, 'Team member not found.');
  return data as Profile;
}

/** PATCH → change role, name or active state. */
export const PATCH = handleApi(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { profile: actor } = await requirePermission('manage_team');
  const body = await req.json().catch(() => ({}));
  const db = createAdminClient();
  const member = await loadMember(id);

  const patch: Record<string, unknown> = {};
  if (body.role !== undefined) {
    if (!(body.role in ROLE_LABELS)) throw new ApiError(400, 'Unknown role.');
    if (id === actor.id && body.role !== actor.role) throw new ApiError(400, 'You cannot change your own role.');
    patch.role = body.role as Role;
  }
  if (body.isActive !== undefined) {
    if (id === actor.id && !body.isActive) throw new ApiError(400, 'You cannot deactivate your own account.');
    patch.is_active = Boolean(body.isActive);
  }
  if (typeof body.fullName === 'string' && body.fullName.trim()) patch.full_name = body.fullName.trim().slice(0, 120);
  if (!Object.keys(patch).length) throw new ApiError(400, 'Nothing to update.');

  if (id !== actor.id) assertCanManage(actor, member, patch.role as Role | undefined);
  if ((patch.role && patch.role !== 'super_admin') || patch.is_active === false) await assertKeepsASuperAdmin(member);

  const { error } = await db.from('profiles').update(patch).eq('id', id);
  if (error) throw new Error(error.message);
  // Keep auth in sync: role in app_metadata; deactivated users are banned from signing in.
  await db.auth.admin.updateUserById(id, {
    ...(patch.role ? { app_metadata: { role: patch.role } } : {}),
    ...(patch.is_active !== undefined ? { ban_duration: patch.is_active ? 'none' : '876000h' } : {}),
  });

  await logActivity({ actorId: actor.id, action: 'team.member_updated', entityType: 'profile', entityId: id, details: patch });
  const what = patch.role ? 'user.role_changed' : patch.is_active === false ? 'user.deactivated' : patch.is_active === true ? 'user.reactivated' : 'user.updated';
  await logAudit({ actorId: actor.id, action: what, targetType: 'user', targetId: id, details: { email: member.email, from: { role: member.role, is_active: member.is_active }, to: patch } });
  return NextResponse.json({ ok: true });
});

/**
 * DELETE → remove a member's account. Members who own posters, reviews, comments or
 * other records can't be removed (their work must stay attributed): deactivate them instead.
 */
export const DELETE = handleApi(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { profile: actor } = await requirePermission('manage_team');
  if (id === actor.id) throw new ApiError(400, 'You cannot remove your own account.');
  const member = await loadMember(id);
  assertCanManage(actor, member);
  await assertKeepsASuperAdmin(member);

  const { error } = await createAdminClient().auth.admin.deleteUser(id);
  if (error) {
    // Foreign keys protect content owned by this member.
    throw new ApiError(409, `${member.full_name} has work in PosterFlow (uploads, reviews or comments), so the account can’t be removed. Deactivate it instead.`);
  }
  await logAudit({ actorId: actor.id, action: 'user.removed', targetType: 'user', targetId: id, details: { email: member.email, role: member.role } });
  return NextResponse.json({ ok: true });
});
