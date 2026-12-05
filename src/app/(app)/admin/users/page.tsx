import { redirect } from 'next/navigation';
import { getAccess } from '@/lib/access';
import { listMembers } from '@/lib/team';
import { ASSIGNABLE_ROLES } from '@/lib/permissions';
import { UsersClient } from './UsersClient';

export const metadata = { title: 'Team members · Admin Settings' };

export default async function AdminUsersPage() {
  const access = await getAccess();
  if (!access) redirect('/login');
  if (!access.perms.has('manage_team')) redirect('/admin');
  const members = await listMembers({ includeDeleted: true });
  return (
    <UsersClient
      members={members}
      actor={{ id: access.profile.id, role: access.profile.role }}
      canManage={access.profile.role === 'super_admin'}
      roles={ASSIGNABLE_ROLES}
    />
  );
}
