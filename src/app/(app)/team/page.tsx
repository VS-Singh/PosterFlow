import { redirect } from 'next/navigation';

/** Team management moved into Admin Settings; old links keep working. */
export default function TeamPage() {
  redirect('/admin/users');
}
