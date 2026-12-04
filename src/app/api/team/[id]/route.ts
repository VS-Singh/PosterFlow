import { NextResponse } from 'next/server';
import { requireApiProfile, handleApi, ApiError } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/server';
import { logActivity } from '@/lib/workflow';
import { ROLE_LABELS, type Role } from '@/lib/types';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };

/** Change a member's role, name or active state (admin only). */
export const PATCH = handleApi(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const admin = await requireApiProfile(['admin']);
  const body = await req.json().catch(() => ({}));
  const db = createAdminClient();

  const { data: member } = await db.from('profiles').select('*').eq('id', id).maybeSingle();
  if (!member) throw new ApiError(404, 'Team member not found.');

  const patch: Record<string, unknown> = {};
  if (body.role !== undefined) {
    if (!(body.role in ROLE_LABELS)) throw new ApiError(400, 'Unknown role.');
    if (id === admin.id && body.role !== 'admin') throw new ApiError(400, 'You cannot remove your own admin role.');
    patch.role = body.role as Role;
  }
  if (body.isActive !== undefined) {
    if (id === admin.id && !body.isActive) throw new ApiError(400, 'You cannot deactivate your own account.');
    patch.is_active = Boolean(body.isActive);
  }
  if (typeof body.fullName === 'string' && body.fullName.trim()) patch.full_name = body.fullName.trim().slice(0, 120);
  if (!Object.keys(patch).length) throw new ApiError(400, 'Nothing to update.');

  if (patch.role && member.role === 'admin' && patch.role !== 'admin') {
    const { count } = await db.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'admin').eq('is_active', true);
    if ((count ?? 0) <= 1) throw new ApiError(400, 'At least one active admin is required.');
  }

  const { error } = await db.from('profiles').update(patch).eq('id', id);
  if (error) throw new Error(error.message);

  // Keep auth in sync: role in app_metadata; deactivated users are banned from signing in.
  await db.auth.admin.updateUserById(id, {
    ...(patch.role ? { app_metadata: { role: patch.role } } : {}),
    ...(patch.is_active !== undefined ? { ban_duration: patch.is_active ? 'none' : '876000h' } : {}),
  });

  await logActivity({ actorId: admin.id, action: 'team.member_updated', entityType: 'profile', entityId: id, details: patch });
  return NextResponse.json({ ok: true });
});
