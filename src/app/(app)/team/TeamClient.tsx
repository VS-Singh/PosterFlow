'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { UserPlus } from 'lucide-react';
import { Alert, Avatar, Spinner, cx } from '@/components/ui';
import { ConfirmDialog } from '@/components/Modal';
import { api } from '@/lib/api-client';
import { ROLE_LABELS, type Profile, type Role } from '@/lib/types';

const ROLES = Object.keys(ROLE_LABELS) as Role[];

export function MemberRow({ m, isSelf, stats }: { m: Profile; isSelf: boolean; stats: { uploads: number; reviews: number; comments: number } }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmOff, setConfirmOff] = useState(false);

  async function patch(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/team/${m.id}`, { method: 'PATCH', json: body });
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className={cx('flex flex-col gap-3 p-4 sm:flex-row sm:items-center', !m.is_active && 'opacity-60')}>
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <Avatar name={m.full_name} color={m.avatar_color} size={36} />
        <div className="min-w-0">
          <p className="truncate font-medium">
            {m.full_name} {isSelf && <span className="text-xs text-gray-400">(you)</span>}
            {!m.is_active && <span className="ml-2 rounded bg-gray-200 px-1.5 py-0.5 text-[11px] font-medium text-gray-600">Inactive</span>}
          </p>
          <p className="truncate text-sm text-gray-500">{m.email}</p>
        </div>
      </div>
      <div className="flex gap-4 text-xs text-gray-500">
        <span><strong className="text-gray-900">{stats.uploads}</strong> uploads</span>
        <span><strong className="text-gray-900">{stats.reviews}</strong> reviews</span>
        <span><strong className="text-gray-900">{stats.comments}</strong> comments</span>
      </div>
      <div className="flex items-center gap-2">
        {busy && <Spinner />}
        <select className="input w-52" value={m.role} disabled={busy || isSelf} onChange={(e) => patch({ role: e.target.value })} aria-label="Role">
          {ROLES.map((r) => (
            <option key={r} value={r}>{ROLE_LABELS[r]}</option>
          ))}
        </select>
        <button
          className="btn-secondary"
          disabled={busy || isSelf}
          onClick={() => (m.is_active ? setConfirmOff(true) : patch({ isActive: true }))}
        >
          {m.is_active ? 'Deactivate' : 'Reactivate'}
        </button>
      </div>
      {error && <p className="text-xs text-red-600 sm:basis-full">{error}</p>}
      <ConfirmDialog
        open={confirmOff}
        title={`Deactivate ${m.full_name}?`}
        message="They will be signed out and can no longer sign in. Their uploads, reviews and comments stay in place, and you can reactivate them at any time."
        confirmLabel="Deactivate"
        busy={busy}
        onCancel={() => setConfirmOff(false)}
        onConfirm={async () => {
          await patch({ isActive: false });
          setConfirmOff(false);
        }}
      />
    </li>
  );
}

export function AddMemberForm() {
  const router = useRouter();
  const [form, setForm] = useState({ fullName: '', email: '', role: 'designer' as Role, password: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await api('/api/team', { method: 'POST', json: form });
      setOk(`${form.fullName} was added. Share their email and initial password with them securely.`);
      setForm({ fullName: '', email: '', role: 'designer', password: '' });
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card space-y-3 p-4">
      <h2 className="flex items-center gap-2 font-semibold"><UserPlus className="h-4 w-4" /> Add team member</h2>
      {error && <Alert>{error}</Alert>}
      {ok && <Alert tone="success">{ok}</Alert>}
      <div>
        <label className="label">Full name</label>
        <input className="input" required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
      </div>
      <div>
        <label className="label">Email</label>
        <input className="input" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
      </div>
      <div>
        <label className="label">Role</label>
        <select className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
          {ROLES.map((r) => (
            <option key={r} value={r}>{ROLE_LABELS[r]}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="label">Initial password</label>
        <input className="input" type="password" minLength={8} required autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        <p className="mt-1 text-xs text-gray-400">At least 8 characters. They can change it later via Supabase password reset.</p>
      </div>
      <button className="btn-primary w-full" disabled={busy}>{busy && <Spinner />} Add member</button>
    </form>
  );
}
