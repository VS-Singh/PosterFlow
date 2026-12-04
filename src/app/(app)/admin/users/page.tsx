import { redirect } from 'next/navigation';
import { getAccess } from '@/lib/access';
import { listMembers } from '@/lib/team';
import { rolesAssignableBy } from '@/lib/permissions';
import { UsersClient } from './UsersClient';

export const metadata = { title: 'Team members · Admin Settings' };

export default async function AdminUsersPage() {
  const access = await getAccess();
  if (!access) redirect('/login');
  if (!access.perms.has('manage_team')) redirect('/admin');
  const members = await listMembers();
  return (
    <UsersClient
      members={members}
      actor={{ id: access.profile.id, role: access.profile.role }}
      assignable={rolesAssignableBy(access.profile.role)}
    />
  );
}
