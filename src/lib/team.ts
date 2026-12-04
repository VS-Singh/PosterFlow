import 'server-only';
import { ApiError } from './auth';
import { createAdminClient } from './supabase/server';
import { ROLE_RANK, rolesAssignableBy } from './permissions';
import type { Profile, Role } from './types';

export interface MemberAccount {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  avatar_color: string;
  is_active: boolean;
  created_at: string;
  last_sign_in_at: string | null;
  invited_at: string | null;
  email_confirmed_at: string | null;
  /** invited but never signed in */
  pending_invite: boolean;
}

/** Profiles joined with auth details (last sign-in, invitation state). Server only. */
export async function listMembers(): Promise<MemberAccount[]> {
  const db = createAdminClient();
  const [{ data: profiles, error }, auth] = await Promise.all([
    db.from('profiles').select('*').order('created_at', { ascending: true }),
    db.auth.admin.listUsers({ page: 1, perPage: 1000 }),
  ]);
  if (error) throw new Error(`Could not load team: ${error.message}`);
  const users = new Map((auth.data?.users ?? []).map((u) => [u.id, u]));
  return ((profiles ?? []) as Profile[]).map((p) => {
    const u = users.get(p.id);
    const invited = u?.invited_at ?? null;
    return {
      id: p.id,
      email: p.email,
      full_name: p.full_name,
      role: p.role,
      avatar_color: p.avatar_color,
      is_active: p.is_active,
      created_at: p.created_at,
      last_sign_in_at: u?.last_sign_in_at ?? null,
      invited_at: invited,
      email_confirmed_at: u?.email_confirmed_at ?? null,
      pending_invite: !!invited && !u?.last_sign_in_at,
    };
  });
}

/**
 * Rules for changing another member:
 *  - Nobody but a Super Admin may change a Super Admin.
 *  - You can only manage members ranked below you (Super Admin manages everyone).
 *  - You can only give roles you're allowed to assign.
 */
export function assertCanManage(actor: Pick<Profile, 'id' | 'role'>, target: Pick<Profile, 'id' | 'role'>, newRole?: Role) {
  if (target.role === 'super_admin' && actor.role !== 'super_admin') {
    throw new ApiError(403, 'Only a Super Admin can change or remove a Super Admin.');
  }
  if (actor.role !== 'super_admin' && actor.id !== target.id && ROLE_RANK[target.role] >= ROLE_RANK[actor.role]) {
    throw new ApiError(403, 'You can only manage members with a lower role than yours.');
  }
  if (newRole && !rolesAssignableBy(actor.role).includes(newRole)) {
    throw new ApiError(403, `Your role can't assign the ${newRole.replace('_', ' ')} role.`);
  }
}

/** Never leave the portal without an active Super Admin. */
export async function assertKeepsASuperAdmin(target: Pick<Profile, 'id' | 'role'>) {
  if (target.role !== 'super_admin') return;
  const { count } = await createAdminClient()
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .eq('role', 'super_admin')
    .eq('is_active', true)
    .neq('id', target.id);
  if ((count ?? 0) === 0) throw new ApiError(400, 'At least one active Super Admin is required.');
}

export const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/$/, '');
