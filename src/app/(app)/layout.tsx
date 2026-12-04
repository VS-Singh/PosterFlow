import { redirect } from 'next/navigation';
import { getAccess, permList } from '@/lib/access';
import { Sidebar } from '@/components/Sidebar';
import { Toaster } from '@/components/Toaster';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const access = await getAccess();
  if (!access) redirect('/login');
  const { profile, perms } = access;
  return (
    <div className="min-h-screen">
      <Sidebar name={profile.full_name || profile.email} role={profile.role} color={profile.avatar_color} perms={permList(perms)} />
      <main className="lg:pl-64">
        <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</div>
      </main>
      <Toaster />
    </div>
  );
}
