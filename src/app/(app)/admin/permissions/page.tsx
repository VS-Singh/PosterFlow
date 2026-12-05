import { redirect } from 'next/navigation';
import { getAccess } from '@/lib/access';
import { createAdminClient } from '@/lib/supabase/server';
import { DEFAULT_ROLE_PERMISSIONS, type Permission } from '@/lib/permissions';
import type { Profile, Role } from '@/lib/types';
import { PermissionsClient } from './PermissionsClient';

export const metadata = { title: 'Roles & permissions · Admin Settings' };

export default async function PermissionsPage() {
  const access = await getAccess();
  if (!access) redirect('/login');
  const isSuper = access.profile.role === 'super_admin';
  if (!isSuper && !access.perms.has('manage_team')) redirect('/admin');

  const db = createAdminClient();
  const [{ data: rp, error }, { data: ov }, { data: people }] = await Promise.all([
    db.from('role_permissions').select('role,permission'),
    db.from('user_permission_overrides').select('user_id,permission,granted'),
    db.from('profiles').select('*').order('full_name'),
  ]);
  const migrated = !error;
  const roles: Record<string, Permission[]> = {};
  if (migrated) for (const r of (rp ?? []) as { role: Role; permission: Permission }[]) (roles[r.role] ??= []).push(r.permission);
  else Object.assign(roles, DEFAULT_ROLE_PERMISSIONS);

  return (
    <PermissionsClient
      editable={isSuper && migrated}
      migrated={migrated}
      roles={roles as Record<Role, Permission[]>}
      overrides={(ov ?? []) as { user_id: string; permission: Permission; granted: boolean }[]}
      people={((people ?? []) as Pick<Profile, 'id' | 'full_name' | 'email' | 'role' | 'is_active'>[]).filter((p) => p.role !== 'super_admin' && !(p as { deleted_at?: string | null }).deleted_at)}
    />
  );
}
