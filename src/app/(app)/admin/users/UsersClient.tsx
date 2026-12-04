'use client';
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { KeyRound, Mail, MoreHorizontal, Pencil, Search, Trash2, UserPlus } from 'lucide-react';
import { Alert, Avatar, Spinner, cx } from '@/components/ui';
import { ConfirmDialog, Modal } from '@/components/Modal';
import { toast } from '@/components/Toaster';
import { api } from '@/lib/api-client';
import { ROLE_RANK } from '@/lib/permissions';
import { ROLE_LABELS, type Role } from '@/lib/types';
import { timeAgo } from '@/lib/time';

export interface Member {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  avatar_color: string;
  is_active: boolean;
  created_at: string;
  last_sign_in_at: string | null;
  invited_at: string | null;
  pending_invite: boolean;
}

type Actor = { id: string; role: Role };
type Pending = { kind: 'deactivate' | 'remove' | 'reset' | 'resend'; member: Member } | null;

function statusOf(m: Member) {
  if (!m.is_active) return { label: 'Disabled', cls: 'bg-slate-200 text-slate-700' };
  if (m.pending_invite) return { label: 'Invitation pending', cls: 'bg-amber-100 text-amber-800' };
  return { label: 'Active', cls: 'bg-emerald-100 text-emerald-800' };
}

/** Can `actor` manage `m`? Mirrors the server's rule (the server is still the authority). */
function canManage(actor: Actor, m: Member) {
  if (m.id === actor.id) return false;
  if (actor.role === 'super_admin') return true;
  if (m.role === 'super_admin') return false;
  return ROLE_RANK[m.role] < ROLE_RANK[actor.role];
}

export function UsersClient({ members, actor, assignable }: { members: Member[]; actor: Actor; assignable: Role[] }) {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [roleFilter, setRoleFilter] = useState<'' | Role>('');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [editing, setEditing] = useState<Member | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return members.filter(
      (m) => (!roleFilter || m.role === roleFilter) && (!s || m.full_name.toLowerCase().includes(s) || m.email.toLowerCase().includes(s)),
    );
  }, [members, q, roleFilter]);

  async function run(id: string, fn: () => Promise<unknown>, ok: string) {
    setBusyId(id);
    setError(null);
    try {
      await fn();
      toast(ok);
      router.refresh();
      return true;
    } catch (e) {
      setError((e as Error).message);
      toast((e as Error).message, 'error');
      return false;
    } finally {
      setBusyId(null);
    }
  }

  const changeRole = (m: Member, role: Role) =>
    run(m.id, () => api(`/api/team/${m.id}`, { method: 'PATCH', json: { role } }), `${m.full_name} is now ${ROLE_LABELS[role]}.`);

  async function confirmPending() {
    if (!pending) return;
    const { kind, member: m } = pending;
    const done =
      kind === 'deactivate'
        ? await run(m.id, () => api(`/api/team/${m.id}`, { method: 'PATCH', json: { isActive: false } }), `${m.full_name} was deactivated.`)
        : kind === 'remove'
          ? await run(m.id, () => api(`/api/team/${m.id}`, { method: 'DELETE' }), `${m.full_name} was removed.`)
          : kind === 'reset'
            ? await run(m.id, () => api(`/api/team/${m.id}/recovery`, { method: 'POST', json: { kind: 'recovery' } }), `Password reset email sent to ${m.email}.`)
            : await run(m.id, () => api(`/api/team/${m.id}/recovery`, { method: 'POST', json: { kind: 'invite' } }), `Invitation re-sent to ${m.email}.`);
    if (done || kind === 'remove') setPending(null);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <input className="input pl-8" placeholder="Search name or email" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search members" />
        </div>
        <select className="input sm:w-56" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value as Role | '')} aria-label="Filter by role">
          <option value="">All roles</option>
          {(Object.keys(ROLE_LABELS) as Role[]).map((r) => (
            <option key={r} value={r}>{ROLE_LABELS[r]}</option>
          ))}
        </select>
        <button className="btn-primary" onClick={() => setInviteOpen(true)}>
          <UserPlus className="h-4 w-4" /> Invite member
        </button>
      </div>

      {error && <Alert>{error}</Alert>}

      <div className="card overflow-hidden">
        <div className="hidden grid-cols-[minmax(0,2fr)_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_auto] gap-3 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500 md:grid">
          <span>Member</span>
          <span>Role</span>
          <span>Status</span>
          <span>Last login</span>
          <span className="w-9" />
        </div>
        {shown.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">No members match.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {shown.map((m) => {
              const manageable = canManage(actor, m);
              const st = statusOf(m);
              const busy = busyId === m.id;
              const roleOptions = manageable ? Array.from(new Set([m.role, ...assignable])) : [m.role];
              return (
                <li key={m.id} className={cx('grid grid-cols-1 gap-3 px-4 py-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_auto] md:items-center', !m.is_active && 'bg-slate-50/60')}>
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar name={m.full_name} color={m.avatar_color} size={36} />
                    <div className="min-w-0">
                      <p className="truncate font-medium text-navy-950">
                        {m.full_name} {m.id === actor.id && <span className="text-xs font-normal text-slate-400">(you)</span>}
                      </p>
                      <p className="truncate text-sm text-slate-500">{m.email}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      className="input"
                      value={m.role}
                      disabled={!manageable || busy}
                      onChange={(e) => changeRole(m, e.target.value as Role)}
                      aria-label={`Role for ${m.full_name}`}
                    >
                      {roleOptions.map((r) => (
                        <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                      ))}
                    </select>
                    {busy && <Spinner />}
                  </div>
                  <div>
                    <span className={cx('inline-flex rounded-full px-2 py-0.5 text-xs font-medium', st.cls)}>{st.label}</span>
                  </div>
                  <div className="text-sm text-slate-600" suppressHydrationWarning>
                    {m.last_sign_in_at ? timeAgo(m.last_sign_in_at) : <span className="text-slate-400">Never</span>}
                  </div>
                  <RowMenu
                    disabled={!manageable || busy}
                    items={[
                      { label: 'Edit details', icon: Pencil, onClick: () => setEditing(m) },
                      m.pending_invite
                        ? { label: 'Resend invitation', icon: Mail, onClick: () => setPending({ kind: 'resend', member: m }) }
                        : { label: 'Send password reset', icon: KeyRound, onClick: () => setPending({ kind: 'reset', member: m }) },
                      m.is_active
                        ? { label: 'Deactivate', icon: null, onClick: () => setPending({ kind: 'deactivate', member: m }) }
                        : {
                            label: 'Reactivate',
                            icon: null,
                            onClick: () => run(m.id, () => api(`/api/team/${m.id}`, { method: 'PATCH', json: { isActive: true } }), `${m.full_name} was reactivated.`),
                          },
                      { label: 'Remove', icon: Trash2, danger: true, onClick: () => setPending({ kind: 'remove', member: m }) },
                    ]}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <p className="text-xs text-slate-500">
        {actor.role === 'super_admin'
          ? 'As Super Admin you can manage everyone. At least one active Super Admin is always kept.'
          : 'You can manage members whose role is below yours. Super Admin accounts can only be changed by a Super Admin.'}
      </p>

      <InviteModal open={inviteOpen} onClose={() => setInviteOpen(false)} assignable={assignable} onDone={() => router.refresh()} />
      {editing && (
        <EditModal
          member={editing}
          onClose={() => setEditing(null)}
          onSave={async (fullName) => {
            const ok = await run(editing.id, () => api(`/api/team/${editing.id}`, { method: 'PATCH', json: { fullName } }), 'Details saved.');
            if (ok) setEditing(null);
          }}
          busy={busyId === editing.id}
        />
      )}
      <ConfirmDialog
        open={!!pending}
        tone={pending?.kind === 'remove' || pending?.kind === 'deactivate' ? 'danger' : 'primary'}
        busy={!!pending && busyId === pending.member.id}
        title={
          !pending
            ? ''
            : pending.kind === 'deactivate'
              ? `Deactivate ${pending.member.full_name}?`
              : pending.kind === 'remove'
                ? `Remove ${pending.member.full_name}?`
                : pending.kind === 'reset'
                  ? 'Send a password reset email?'
                  : 'Resend the invitation?'
        }
        message={
          !pending ? '' : pending.kind === 'deactivate' ? (
            'They will be signed out and can no longer sign in. Their uploads, reviews and comments stay in place, and you can reactivate them at any time.'
          ) : pending.kind === 'remove' ? (
            <>
              This permanently deletes the account for <strong>{pending.member.email}</strong>. Members who have uploaded, reviewed or commented can’t be removed. Deactivate them
              instead so their history stays attributed.
            </>
          ) : pending.kind === 'reset' ? (
            <>An email with a link to choose a new password will be sent to <strong>{pending.member.email}</strong>.</>
          ) : (
            <>A new invitation email will be sent to <strong>{pending.member.email}</strong>.</>
          )
        }
        confirmLabel={pending?.kind === 'remove' ? 'Remove member' : pending?.kind === 'deactivate' ? 'Deactivate' : 'Send email'}
        onCancel={() => setPending(null)}
        onConfirm={confirmPending}
      />
    </div>
  );
}

type MenuItem = { label: string; icon: React.ComponentType<{ className?: string }> | null; onClick: () => void; danger?: boolean };

function RowMenu({ items, disabled }: { items: MenuItem[]; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative justify-self-start md:justify-self-end">
      <button
        className="btn-secondary px-2"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Member actions"
        title={disabled ? 'You can’t manage this member' : 'Actions'}
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <ul role="menu" className="absolute left-0 z-40 mt-1 w-56 overflow-hidden rounded-xl bg-white py-1 shadow-lg ring-1 ring-slate-200 md:left-auto md:right-0">
            {items.map((it) => (
              <li key={it.label}>
                <button
                  role="menuitem"
                  className={cx('flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50', it.danger ? 'text-red-600' : 'text-slate-700')}
                  onClick={() => {
                    setOpen(false);
                    it.onClick();
                  }}
                >
                  {it.icon ? <it.icon className="h-4 w-4" /> : <span className="w-4" />}
                  {it.label}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function InviteModal({ open, onClose, assignable, onDone }: { open: boolean; onClose: () => void; assignable: Role[]; onDone: () => void }) {
  const blank = { fullName: '', email: '', role: (assignable.includes('designer') ? 'designer' : assignable[0]) as Role, mode: 'invite' as 'invite' | 'password', password: '' };
  const [form, setForm] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/api/team', { method: 'POST', json: form });
      toast(form.mode === 'invite' ? `Invitation sent to ${form.email}.` : `${form.fullName}'s account was created.`);
      setForm(blank);
      onDone();
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Invite a team member" size="sm">
      <form onSubmit={submit} className="space-y-3 p-4">
        {error && <Alert>{error}</Alert>}
        <div>
          <label className="label" htmlFor="inv-name">Full name</label>
          <input id="inv-name" className="input" required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
        </div>
        <div>
          <label className="label" htmlFor="inv-email">Email</label>
          <input id="inv-email" className="input" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </div>
        <div>
          <label className="label" htmlFor="inv-role">Role</label>
          <select id="inv-role" className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
            {assignable.map((r) => (
              <option key={r} value={r}>{ROLE_LABELS[r]}</option>
            ))}
          </select>
        </div>
        <fieldset className="space-y-1.5">
          <legend className="label">How they get access</legend>
          <label className="flex items-start gap-2 text-sm">
            <input type="radio" name="mode" className="mt-0.5" checked={form.mode === 'invite'} onChange={() => setForm({ ...form, mode: 'invite' })} />
            <span>Email an invitation <span className="text-slate-500">(they choose their own password)</span></span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input type="radio" name="mode" className="mt-0.5" checked={form.mode === 'password'} onChange={() => setForm({ ...form, mode: 'password' })} />
            <span>Set an initial password <span className="text-slate-500">(share it with them privately)</span></span>
          </label>
        </fieldset>
        {form.mode === 'password' && (
          <div>
            <label className="label" htmlFor="inv-pw">Initial password</label>
            <input id="inv-pw" className="input" type="password" minLength={8} required autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            <p className="mt-1 text-xs text-slate-500">At least 8 characters.</p>
          </div>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn-primary" disabled={busy}>{busy && <Spinner />} {form.mode === 'invite' ? 'Send invitation' : 'Create account'}</button>
        </div>
      </form>
    </Modal>
  );
}

function EditModal({ member, onClose, onSave, busy }: { member: Member; onClose: () => void; onSave: (fullName: string) => void; busy: boolean }) {
  const [name, setName] = useState(member.full_name);
  return (
    <Modal open onClose={onClose} title={`Edit ${member.full_name}`} size="sm">
      <form
        className="space-y-3 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onSave(name.trim());
        }}
      >
        <div>
          <label className="label" htmlFor="ed-name">Full name</label>
          <input id="ed-name" className="input" required value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label className="label">Email</label>
          <p className="text-sm text-slate-600">{member.email}</p>
          <p className="text-xs text-slate-400">The sign-in email can’t be changed here.</p>
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn-primary" disabled={busy}>{busy && <Spinner />} Save</button>
        </div>
      </form>
    </Modal>
  );
}
