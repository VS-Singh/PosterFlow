import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { ApiError, getCurrentProfile } from './auth';
import { createAdminClient } from './supabase/server';
import { queueMirror } from './mirror-hook';
import { DEFAULT_ROLE_PERMISSIONS, PERMISSIONS, PERMISSION_META, type Permission } from './permissions';
import { isAdminRole, type Profile, type Role } from './types';

const missing = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === 'PGRST205' || e.code === '42P01' || /does not exist|schema cache/i.test(e.message ?? ''));

/**
 * Role defaults from the database, or null when migration 0005 has not run yet.
 * In that "legacy" mode the portal keeps its original behaviour (admin = full access).
 */
const loadRolePermissions = cache(async (): Promise<Map<Role, Set<Permission>> | null> => {
  const { data, error } = await createAdminClient().from('role_permissions').select('role,permission');
  if (missing(error)) return null;
  if (error) throw new Error(`Could not load permissions: ${error.message}`);
  const map = new Map<Role, Set<Permission>>();
  const known = new Set<string>();
  for (const row of data ?? []) {
    known.add(row.permission);
    const set = map.get(row.role as Role) ?? new Set<Permission>();
    set.add(row.permission as Permission);
    map.set(row.role as Role, set);
  }
  // A permission added in code whose migration hasn't run yet has no rows at all:
  // use the built-in defaults for it until the database knows about it.
  for (const p of PERMISSIONS) {
    if (known.has(p)) continue;
    for (const [role, defaults] of Object.entries(DEFAULT_ROLE_PERMISSIONS) as [Role, Permission[]][]) {
      if (!defaults.includes(p)) continue;
      const set = map.get(role) ?? new Set<Permission>();
      set.add(p);
      map.set(role, set);
    }
  }
  return map;
});

async function loadOverrides(userId: string): Promise<{ permission: Permission; granted: boolean }[]> {
  const { data, error } = await createAdminClient().from('user_permission_overrides').select('permission,granted').eq('user_id', userId);
  if (missing(error)) return [];
  if (error) throw new Error(`Could not load permission overrides: ${error.message}`);
  return (data ?? []) as { permission: Permission; granted: boolean }[];
}

/** Effective permissions for any member: role defaults + their individual overrides. */
export async function permissionsFor(profile: Pick<Profile, 'id' | 'role'>): Promise<Set<Permission>> {
  if (profile.role === 'super_admin') return new Set(PERMISSIONS);
  const roleMap = await loadRolePermissions();
  if (!roleMap) {
    // Legacy mode (before 0005): original behaviour.
    if (profile.role === 'admin') return new Set(PERMISSIONS);
    return new Set(DEFAULT_ROLE_PERMISSIONS[profile.role] ?? []);
  }
  const perms = new Set(roleMap.get(profile.role) ?? []);
  for (const o of await loadOverrides(profile.id)) {
    if (o.granted) perms.add(o.permission);
    else perms.delete(o.permission);
  }
  return perms;
}

export const accessMigrated = cache(async () => (await loadRolePermissions()) !== null);

/** Signed-in member + their permissions (cached per request). */
export const getAccess = cache(async (): Promise<{ profile: Profile; perms: Set<Permission> } | null> => {
  const profile = await getCurrentProfile();
  if (!profile) return null;
  return { profile, perms: await permissionsFor(profile) };
});

/** API routes: require ONE of the given permissions. Throws 401/403 with a clear message. */
export async function requirePermission(...anyOf: Permission[]): Promise<{ profile: Profile; perms: Set<Permission> }> {
  const access = await getAccess();
  if (!access) throw new ApiError(401, 'You are not signed in, or your account is inactive.');
  if (!anyOf.some((p) => access.perms.has(p))) {
    throw new ApiError(403, `You don't have permission to ${anyOf.map((p) => PERMISSION_META[p].label.toLowerCase()).join(' or ')}.`);
  }
  return access;
}

/** Pages: redirect home when the permission is missing. */
export async function requirePagePermission(...anyOf: Permission[]) {
  const access = await getAccess();
  if (!access) redirect('/login');
  if (!anyOf.some((p) => access.perms.has(p))) redirect('/?denied=1');
  return access;
}

/** Super Admin / Admin may act on anyone's content; other roles only on their own. */
export function canActOnContent(profile: Pick<Profile, 'id' | 'role'>, ownerId: string) {
  return isAdminRole(profile.role) || profile.id === ownerId;
}

/** Plain array for passing to client components. */
export function permList(perms: Set<Permission>): Permission[] {
  return PERMISSIONS.filter((p) => perms.has(p));
}

/** Writes an audit entry. Never throws: auditing must not break the action itself. */
export async function logAudit(entry: { actorId: string | null; action: string; targetType: string; targetId?: string | null; details?: Record<string, unknown> }) {
  const { error } = await createAdminClient()
    .from('audit_logs')
    .insert({
      actor_id: entry.actorId,
      action: entry.action,
      target_type: entry.targetType,
      target_id: entry.targetId ?? null,
      details: entry.details ?? {},
    });
  if (error && !missing(error)) console.error('[audit] failed to write', error.message);
  if (entry.targetType === 'poster' || entry.targetType === 'video') queueMirror(entry.targetType, entry.targetId);
}
