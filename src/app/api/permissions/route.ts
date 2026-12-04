import { NextResponse } from 'next/server';
import { handleApi, ApiError } from '@/lib/auth';
import { getAccess, logAudit } from '@/lib/access';
import { createAdminClient } from '@/lib/supabase/server';
import { PERMISSIONS, type Permission } from '@/lib/permissions';
import { ROLE_LABELS, type Role } from '@/lib/types';

export const runtime = 'nodejs';

const isPerm = (p: unknown): p is Permission => typeof p === 'string' && (PERMISSIONS as readonly string[]).includes(p);

async function requireSuperAdmin() {
  const access = await getAccess();
  if (!access) throw new ApiError(401, 'You are not signed in, or your account is inactive.');
  if (access.profile.role !== 'super_admin') throw new ApiError(403, 'Only a Super Admin can change permissions.');
  return access.profile;
}

/** GET → role defaults and per-user overrides (Super Admin only). */
export const GET = handleApi(async () => {
  await requireSuperAdmin();
  const db = createAdminClient();
  const [{ data: roles, error }, { data: overrides }] = await Promise.all([
    db.from('role_permissions').select('role,permission'),
    db.from('user_permission_overrides').select('user_id,permission,granted'),
  ]);
  if (error) throw new ApiError(503, 'Permissions are not set up yet. Run migrations 0004 and 0005 in Supabase.');
  return NextResponse.json({ roles, overrides });
});

/**
 * PUT → change one permission.
 *   { scope: 'role', role, permission, granted }       change a role default (not super_admin)
 *   { scope: 'user', userId, permission, granted|null } set or clear (null) a personal override
 */
export const PUT = handleApi(async (req: Request) => {
  const actor = await requireSuperAdmin();
  const body = await req.json().catch(() => ({}));
  if (!isPerm(body.permission)) throw new ApiError(400, 'Unknown permission.');
  const db = createAdminClient();

  if (body.scope === 'role') {
    const role = body.role as Role;
    if (!(role in ROLE_LABELS)) throw new ApiError(400, 'Unknown role.');
    if (role === 'super_admin') throw new ApiError(400, 'Super Admin always has every permission.');
    const { error } = body.granted
      ? await db.from('role_permissions').upsert({ role, permission: body.permission })
      : await db.from('role_permissions').delete().eq('role', role).eq('permission', body.permission);
    if (error) throw new Error(error.message);
    await logAudit({ actorId: actor.id, action: body.granted ? 'permission.role_granted' : 'permission.role_revoked', targetType: 'role', targetId: role, details: { permission: body.permission } });
    return NextResponse.json({ ok: true });
  }

  if (body.scope === 'user') {
    const userId = String(body.userId ?? '');
    const { data: member } = await db.from('profiles').select('id,email,role').eq('id', userId).maybeSingle();
    if (!member) throw new ApiError(404, 'Team member not found.');
    if (member.role === 'super_admin') throw new ApiError(400, 'Super Admin always has every permission.');
    const { error } =
      body.granted === null
        ? await db.from('user_permission_overrides').delete().eq('user_id', userId).eq('permission', body.permission)
        : await db.from('user_permission_overrides').upsert({ user_id: userId, permission: body.permission, granted: !!body.granted, updated_by: actor.id, updated_at: new Date().toISOString() });
    if (error) throw new Error(error.message);
    await logAudit({
      actorId: actor.id,
      action: body.granted === null ? 'permission.user_reset' : body.granted ? 'permission.user_granted' : 'permission.user_revoked',
      targetType: 'user',
      targetId: userId,
      details: { email: member.email, permission: body.permission },
    });
    return NextResponse.json({ ok: true });
  }

  throw new ApiError(400, 'Choose role or user.');
});
