'use client';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Ban, Check, Copy, Eye, EyeOff, KeyRound, Mail, MoreHorizontal, Pencil, RotateCcw, Search, ShieldCheck, Trash2, UserPlus, UserRound, Wand2 } from 'lucide-react';
import { Alert, Avatar, Spinner, cx } from '@/components/ui';
import { ConfirmDialog, Modal } from '@/components/Modal';
import { toast } from '@/components/Toaster';
import { api } from '@/lib/api-client';
import { PERMISSION_META, type Permission } from '@/lib/permissions';
import { ROLE_LABELS, type Role } from '@/lib/types';
import { formatDate, timeAgo } from '@/lib/time';
import { LOGIN_ID_HELP, displayLogin, generateTempPassword, isLoginIdEmail, passwordProblem, toAuthEmail } from '@/lib/login-id';
import type { MemberAccount, MemberStatus } from '@/lib/team';

type Actor = { id: string; role: Role };
type Dialog =
  | { kind: 'create' }
  | { kind: 'profile' | 'edit' | 'role' | 'password'; member: MemberAccount }
  | { kind: 'deactivate' | 'reactivate' | 'delete' | 'email-reset' | 'resend'; member: MemberAccount }
  | { kind: 'credentials'; login: string; password: string; name: string; reason: 'created' | 'reset' }
  | null;

const STATUS: Record<MemberStatus, { label: string; cls: string }> = {
  active: { label: 'Active', cls: 'bg-emerald-100 text-emerald-800' },
  pending: { label: 'Invitation pending', cls: 'bg-amber-100 text-amber-800' },
  disabled: { label: 'Deactivated', cls: 'bg-slate-200 text-slate-700' },
  deleted: { label: 'Deleted', cls: 'bg-red-100 text-red-700' },
};

export function UsersClient({ members, actor, canManage, roles }: { members: MemberAccount[]; actor: Actor; canManage: boolean; roles: Role[] }) {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [roleFilter, setRoleFilter] = useState<'' | Role>('');
  const [showDeleted, setShowDeleted] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);

  const deletedCount = members.filter((m) => m.status === 'deleted').length;
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return members.filter(
      (m) =>
        (showDeleted || m.status !== 'deleted') &&
        (!roleFilter || m.role === roleFilter) &&
        (!s || m.full_name.toLowerCase().includes(s) || m.email.toLowerCase().includes(s)),
    );
  }, [members, q, roleFilter, showDeleted]);

  /** Runs an action; returns true on success. Errors are shown as toasts (and returned to dialogs). */
  async function run(fn: () => Promise<unknown>, ok: string): Promise<true | string> {
    setBusy(true);
    try {
      await fn();
      toast(ok);
      router.refresh();
      return true;
    } catch (e) {
      const msg = (e as Error).message;
      toast(msg, 'error');
      return msg;
    } finally {
      setBusy(false);
    }
  }

  const close = () => setDialog(null);
  const member = dialog && 'member' in dialog ? dialog.member : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <input className="input pl-8" placeholder="Search name, email or login ID" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search members" />
        </div>
        <select className="input lg:w-52" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value as Role | '')} aria-label="Filter by role">
          <option value="">All roles</option>
          {roles.map((r) => (
            <option key={r} value={r}>{ROLE_LABELS[r]}</option>
          ))}
        </select>
        {deletedCount > 0 && (
          <label className="flex items-center gap-2 whitespace-nowrap text-sm text-slate-600">
            <input type="checkbox" checked={showDeleted} onChange={(e) => setShowDeleted(e.target.checked)} /> Show deleted ({deletedCount})
          </label>
        )}
        {canManage && (
          <button className="btn-primary" onClick={() => setDialog({ kind: 'create' })}>
            <UserPlus className="h-4 w-4" /> Add member
          </button>
        )}
      </div>

      {!canManage && <Alert tone="info">You can view the team. Creating, editing, resetting passwords, deactivating and deleting accounts is reserved for Super Admins.</Alert>}

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                <th className="px-4 py-2.5">Name</th>
                <th className="px-3 py-2.5">Email / Login ID</th>
                <th className="px-3 py-2.5">Role</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5">Last login</th>
                <th className="px-3 py-2.5">Created</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-slate-500">No members match.</td>
                </tr>
              ) : (
                shown.map((m) => {
                  const st = STATUS[m.status];
                  const isSelf = m.id === actor.id;
                  return (
                    <tr key={m.id} className={cx(m.status === 'deleted' && 'bg-red-50/40 text-slate-500', m.status === 'disabled' && 'bg-slate-50/60')}>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <Avatar name={m.full_name} color={m.avatar_color} size={32} />
                          <span className="font-medium text-navy-950">
                            {m.full_name} {isSelf && <span className="text-xs font-normal text-slate-400">(you)</span>}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="break-all">{displayLogin(m.email)}</span>
                        {isLoginIdEmail(m.email) && <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium uppercase text-slate-500">ID</span>}
                      </td>
                      <td className="px-3 py-2.5">{ROLE_LABELS[m.role]}</td>
                      <td className="px-3 py-2.5">
                        <span className={cx('inline-flex rounded-full px-2 py-0.5 text-xs font-medium', st.cls)}>{st.label}</span>
                        {m.must_change_password && m.status === 'active' && <span className="mt-0.5 block text-[11px] text-amber-700">Temporary password</span>}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-slate-600" suppressHydrationWarning>
                        {m.last_sign_in_at ? timeAgo(m.last_sign_in_at) : <span className="text-slate-400">Never</span>}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">{formatDate(m.created_at)}</td>
                      <td className="px-4 py-2.5 text-right">
                        <RowMenu items={menuFor(m, isSelf, canManage, setDialog)} />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ---- dialogs ---- */}
      {dialog?.kind === 'create' && (
        <CreateDialog
          roles={roles}
          busy={busy}
          onClose={close}
          onCreate={async (body) => {
            const res = await run(() => api('/api/team', { method: 'POST', json: body }), body.mode === 'invite' ? `Invitation sent to ${body.login}.` : `${body.fullName}'s account was created.`);
            if (res === true) {
              if (body.mode === 'password') setDialog({ kind: 'credentials', login: displayLogin(toAuthEmail(body.login) ?? body.login), password: body.password!, name: body.fullName, reason: 'created' });
              else close();
            }
            return res;
          }}
        />
      )}
      {dialog?.kind === 'credentials' && <CredentialsDialog {...dialog} onClose={close} />}
      {dialog?.kind === 'profile' && member && <ProfileDialog member={member} onClose={close} />}
      {dialog?.kind === 'edit' && member && (
        <EditDialog
          member={member}
          busy={busy}
          onClose={close}
          onSave={async (fullName, login) => {
            const res = await run(() => api(`/api/team/${member.id}`, { method: 'PATCH', json: { fullName, login } }), 'Details saved.');
            if (res === true) close();
            return res;
          }}
        />
      )}
      {dialog?.kind === 'role' && member && (
        <RoleDialog
          member={member}
          roles={roles}
          busy={busy}
          onClose={close}
          onSave={async (role) => {
            const res = await run(() => api(`/api/team/${member.id}`, { method: 'PATCH', json: { role } }), `${member.full_name} is now ${ROLE_LABELS[role]}.`);
            if (res === true) close();
            return res;
          }}
        />
      )}
      {dialog?.kind === 'password' && member && (
        <PasswordDialog
          member={member}
          busy={busy}
          onClose={close}
          onEmailLink={() => setDialog({ kind: 'email-reset', member })}
          onSave={async (password) => {
            const res = await run(() => api(`/api/team/${member.id}/password`, { method: 'POST', json: { password, confirmPassword: password } }), 'Temporary password set.');
            if (res === true) setDialog({ kind: 'credentials', login: displayLogin(member.email), password, name: member.full_name, reason: 'reset' });
            return res;
          }}
        />
      )}
      <ConfirmDialog
        open={dialog?.kind === 'deactivate'}
        title={`Deactivate ${member?.full_name ?? ''}?`}
        message="They are signed out and can no longer sign in. Their uploads, reviews, comments and approvals stay in place. You can reactivate the account at any time."
        confirmLabel="Deactivate"
        busy={busy}
        onCancel={close}
        onConfirm={async () => {
          if ((await run(() => api(`/api/team/${member!.id}`, { method: 'PATCH', json: { isActive: false } }), `${member!.full_name} was deactivated.`)) === true) close();
        }}
      />
      <ConfirmDialog
        open={dialog?.kind === 'reactivate'}
        tone="primary"
        title={`Reactivate ${member?.full_name ?? ''}?`}
        message="They can sign in again with their existing password and role."
        confirmLabel="Reactivate"
        busy={busy}
        onCancel={close}
        onConfirm={async () => {
          if ((await run(() => api(`/api/team/${member!.id}`, { method: 'PATCH', json: { isActive: true } }), `${member!.full_name} was reactivated.`)) === true) close();
        }}
      />
      <ConfirmDialog
        open={dialog?.kind === 'email-reset' || dialog?.kind === 'resend'}
        tone="primary"
        title={dialog?.kind === 'resend' ? 'Resend the invitation?' : 'Email a password reset link?'}
        message={<>An email will be sent to <strong>{member?.email}</strong>.</>}
        confirmLabel="Send email"
        busy={busy}
        onCancel={close}
        onConfirm={async () => {
          const kind = dialog?.kind === 'resend' ? 'invite' : 'recovery';
          if ((await run(() => api(`/api/team/${member!.id}/recovery`, { method: 'POST', json: { kind } }), `Email sent to ${member!.email}.`)) === true) close();
        }}
      />
      {dialog?.kind === 'delete' && member && (
        <DeleteDialog
          member={member}
          busy={busy}
          onClose={close}
          onDelete={async () => {
            const res = await run(() => api(`/api/team/${member.id}`, { method: 'DELETE' }), `${member.full_name}'s account was deleted.`);
            if (res === true) close();
            return res;
          }}
        />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ menu

type MenuItem = { label: string; icon: React.ComponentType<{ className?: string }>; onClick: () => void; danger?: boolean };

function menuFor(m: MemberAccount, isSelf: boolean, canManage: boolean, open: (d: Dialog) => void): MenuItem[] {
  const items: MenuItem[] = [{ label: 'View profile', icon: UserRound, onClick: () => open({ kind: 'profile', member: m }) }];
  if (!canManage || m.status === 'deleted') return items;
  items.push({ label: 'Edit name & login', icon: Pencil, onClick: () => open({ kind: 'edit', member: m }) });
  if (!isSelf) {
    items.push({ label: 'Change role', icon: ShieldCheck, onClick: () => open({ kind: 'role', member: m }) });
    items.push({ label: 'Reset password', icon: KeyRound, onClick: () => open({ kind: 'password', member: m }) });
    if (m.pending_invite) items.push({ label: 'Resend invitation', icon: Mail, onClick: () => open({ kind: 'resend', member: m }) });
    items.push(
      m.is_active
        ? { label: 'Deactivate', icon: Ban, onClick: () => open({ kind: 'deactivate', member: m }) }
        : { label: 'Reactivate', icon: RotateCcw, onClick: () => open({ kind: 'reactivate', member: m }) },
    );
    items.push({ label: 'Delete account', icon: Trash2, danger: true, onClick: () => open({ kind: 'delete', member: m }) });
  }
  return items;
}

function RowMenu({ items }: { items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative inline-block text-left">
      <button className="btn-secondary px-2" onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open} aria-label="Member actions">
        <MoreHorizontal className="h-4 w-4" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <ul role="menu" className="absolute right-0 z-40 mt-1 w-52 overflow-hidden rounded-xl bg-white py-1 text-left shadow-lg ring-1 ring-slate-200">
            {items.map((it) => (
              <li key={it.label}>
                <button
                  role="menuitem"
                  className={cx('flex w-full items-center gap-2 px-3 py-2 text-sm hover:bg-slate-50', it.danger ? 'text-red-600' : 'text-slate-700')}
                  onClick={() => {
                    setOpen(false);
                    it.onClick();
                  }}
                >
                  <it.icon className="h-4 w-4" /> {it.label}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ password field

function PasswordFields({ password, setPassword, confirm, setConfirm }: { password: string; setPassword: (v: string) => void; confirm: string; setConfirm: (v: string) => void }) {
  const [show, setShow] = useState(false);
  const problem = password ? passwordProblem(password) : null;
  const mismatch = confirm.length > 0 && confirm !== password;
  return (
    <div className="space-y-3">
      <div>
        <div className="mb-1 flex items-center justify-between">
          <label className="label mb-0" htmlFor="tmp-pw">Temporary password</label>
          <button
            type="button"
            className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline"
            onClick={() => {
              const p = generateTempPassword();
              setPassword(p);
              setConfirm(p);
              setShow(true);
            }}
          >
            <Wand2 className="h-3.5 w-3.5" /> Generate
          </button>
        </div>
        <div className="relative">
          <input id="tmp-pw" className="input pr-9 font-mono" type={show ? 'text' : 'password'} autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          <button type="button" className="absolute right-2 top-2 text-slate-400 hover:text-navy-950" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide password' : 'Show password'}>
            {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        <p className={problem ? 'mt-1 text-xs text-red-600' : 'mt-1 text-xs text-slate-500'}>{problem ?? 'At least 10 characters, with letters and numbers.'}</p>
      </div>
      <div>
        <label className="label" htmlFor="tmp-pw2">Confirm password</label>
        <input id="tmp-pw2" className="input font-mono" type={show ? 'text' : 'password'} autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        {mismatch && <p className="mt-1 text-xs text-red-600">Doesn’t match.</p>}
      </div>
      <p className="text-xs text-slate-500">They must replace it with their own password the first time they sign in. PosterFlow never stores or logs it.</p>
    </div>
  );
}

// ------------------------------------------------------------------ dialogs

type CreateBody = { mode: 'password' | 'invite'; fullName: string; login: string; role: Role; password?: string; confirmPassword?: string };

function CreateDialog({ roles, busy, onClose, onCreate }: { roles: Role[]; busy: boolean; onClose: () => void; onCreate: (b: CreateBody) => Promise<true | string> }) {
  const [mode, setMode] = useState<'password' | 'invite'>('password');
  const [fullName, setFullName] = useState('');
  const [login, setLogin] = useState('');
  const [role, setRole] = useState<Role>('designer');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const loginOk = !!toAuthEmail(login);
  const valid = fullName.trim() && loginOk && (mode === 'invite' ? login.includes('@') : !passwordProblem(password) && password === confirm);

  return (
    <Modal open onClose={busy ? () => undefined : onClose} title="Add a team member" size="sm">
      <form
        className="space-y-3 p-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setError(null);
          const res = await onCreate({ mode, fullName: fullName.trim(), login: login.trim(), role, ...(mode === 'password' ? { password, confirmPassword: confirm } : {}) });
          if (res !== true) setError(res);
        }}
      >
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 text-sm" role="tablist">
          {(['password', 'invite'] as const).map((m) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m} className={cx('rounded-md py-1.5 font-medium', mode === m ? 'bg-white shadow-sm' : 'text-slate-600')} onClick={() => setMode(m)}>
              {m === 'password' ? 'Create account' : 'Email invitation'}
            </button>
          ))}
        </div>
        {error && <Alert>{error}</Alert>}
        <div>
          <label className="label" htmlFor="c-name">Full name</label>
          <input id="c-name" className="input" required value={fullName} onChange={(e) => setFullName(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="c-login">{mode === 'invite' ? 'Email' : 'Login ID or email'}</label>
          <input id="c-login" className="input" required autoCapitalize="none" spellCheck={false} value={login} onChange={(e) => setLogin(e.target.value)} />
          <p className={login && !loginOk ? 'mt-1 text-xs text-red-600' : 'mt-1 text-xs text-slate-500'}>{mode === 'invite' ? 'They receive an email to set their own password.' : LOGIN_ID_HELP}</p>
        </div>
        <div>
          <label className="label" htmlFor="c-role">Role</label>
          <select id="c-role" className="input" value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {roles.map((r) => (
              <option key={r} value={r}>{ROLE_LABELS[r]}</option>
            ))}
          </select>
        </div>
        {mode === 'password' && <PasswordFields password={password} setPassword={setPassword} confirm={confirm} setConfirm={setConfirm} />}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn-primary" disabled={busy || !valid}>{busy && <Spinner />} {mode === 'invite' ? 'Send invitation' : 'Create account'}</button>
        </div>
      </form>
    </Modal>
  );
}

function CredentialsDialog({ login, password, name, reason, onClose }: { login: string; password: string; name: string; reason: 'created' | 'reset'; onClose: () => void }) {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (label: string, v: string) => navigator.clipboard.writeText(v).then(() => setCopied(label));
  const signInUrl = typeof window !== 'undefined' ? `${window.location.origin}/login` : '/login';
  return (
    <Modal open onClose={onClose} title={reason === 'created' ? 'Account created' : 'Temporary password set'} size="sm">
      <div className="space-y-4 p-4">
        <Alert tone="warning">
          This is the only time the password is shown. Give it to {name} privately (in person or a direct message), not in a group chat or email thread.
        </Alert>
        {[
          ['Sign-in page', signInUrl],
          ['Login', login],
          ['Temporary password', password],
        ].map(([label, value]) => (
          <div key={label}>
            <p className="label">{label}</p>
            <div className="flex items-center gap-2 rounded-lg bg-slate-100 px-3 py-2">
              <span className="min-w-0 flex-1 break-all font-mono text-sm">{value}</span>
              <button className="text-slate-500 hover:text-navy-950" onClick={() => copy(label, value)} aria-label={`Copy ${label}`}>
                {copied === label ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
              </button>
            </div>
          </div>
        ))}
        <p className="text-xs text-slate-500">At their first sign-in, PosterFlow asks them to choose their own password before anything else.</p>
        <div className="flex justify-end">
          <button className="btn-primary" onClick={onClose}>Done</button>
        </div>
      </div>
    </Modal>
  );
}

type ProfileData = {
  member: { full_name: string; email: string; role: Role; is_active: boolean; created_at: string; deleted_at: string | null };
  auth: { last_sign_in_at: string | null; created_at: string; must_change_password: boolean };
  work: { posters: number; videos: number; reviews: number; comments: number; decisions: number };
  permissions: Permission[];
};

function ProfileDialog({ member, onClose }: { member: MemberAccount; onClose: () => void }) {
  const [data, setData] = useState<ProfileData | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    api<ProfileData>(`/api/team/${member.id}`).then(
      (d) => alive && setData(d),
      (e) => alive && setError((e as Error).message),
    );
    return () => {
      alive = false;
    };
  }, [member.id]);
  const st = STATUS[member.status];
  return (
    <Modal open onClose={onClose} title={member.full_name} size="md">
      <div className="space-y-4 p-4">
        <div className="flex items-center gap-3">
          <Avatar name={member.full_name} color={member.avatar_color} size={48} />
          <div className="min-w-0">
            <p className="font-semibold text-navy-950">{member.full_name}</p>
            <p className="break-all text-sm text-slate-500">{displayLogin(member.email)}</p>
            <span className={cx('mt-1 inline-flex rounded-full px-2 py-0.5 text-xs font-medium', st.cls)}>{st.label}</span>
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <dt className="text-slate-500">Role</dt>
          <dd>{ROLE_LABELS[member.role]}</dd>
          <dt className="text-slate-500">Sign-in</dt>
          <dd>{isLoginIdEmail(member.email) ? 'Login ID' : 'Email'}</dd>
          <dt className="text-slate-500">Created</dt>
          <dd>{formatDate(member.created_at, true)}</dd>
          <dt className="text-slate-500">Last login</dt>
          <dd suppressHydrationWarning>{member.last_sign_in_at ? formatDate(member.last_sign_in_at, true) : 'Never'}</dd>
          {member.must_change_password && member.status === 'active' && (
            <>
              <dt className="text-slate-500">Password</dt>
              <dd className="text-amber-700">Temporary: must be changed at next sign-in</dd>
            </>
          )}
          {member.deleted_at && (
            <>
              <dt className="text-slate-500">Deleted</dt>
              <dd>{formatDate(member.deleted_at, true)}</dd>
            </>
          )}
        </dl>
        {error && <Alert>{error}</Alert>}
        {!data && !error && (
          <p className="flex items-center gap-2 text-sm text-slate-500"><Spinner /> Loading activity…</p>
        )}
        {data && (
          <>
            <div className="grid grid-cols-5 gap-2 text-center">
              {(
                [
                  ['Posters', data.work.posters],
                  ['Videos', data.work.videos],
                  ['Reviews', data.work.reviews],
                  ['Comments', data.work.comments],
                  ['Decisions', data.work.decisions],
                ] as const
              ).map(([l, n]) => (
                <div key={l} className="rounded-lg bg-slate-50 py-2">
                  <p className="text-lg font-semibold tabular-nums text-navy-950">{n}</p>
                  <p className="text-[11px] text-slate-500">{l}</p>
                </div>
              ))}
            </div>
            <div>
              <p className="label">Permissions</p>
              <p className="text-sm text-slate-600">{data.permissions.length ? data.permissions.map((p) => PERMISSION_META[p].label).join(' · ') : 'None'}</p>
            </div>
          </>
        )}
        <div className="flex justify-end">
          <button className="btn-secondary" onClick={onClose}>Close</button>
        </div>
      </div>
    </Modal>
  );
}

function EditDialog({ member, busy, onClose, onSave }: { member: MemberAccount; busy: boolean; onClose: () => void; onSave: (name: string, login: string) => Promise<true | string> }) {
  const [name, setName] = useState(member.full_name);
  const [login, setLogin] = useState(displayLogin(member.email));
  const [error, setError] = useState<string | null>(null);
  const loginOk = !!toAuthEmail(login);
  const loginChanged = toAuthEmail(login) !== member.email;
  return (
    <Modal open onClose={busy ? () => undefined : onClose} title={`Edit ${member.full_name}`} size="sm">
      <form
        className="space-y-3 p-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setError(null);
          const res = await onSave(name.trim(), login.trim());
          if (res !== true) setError(res);
        }}
      >
        {error && <Alert>{error}</Alert>}
        <div>
          <label className="label" htmlFor="e-name">Full name</label>
          <input id="e-name" className="input" required value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="e-login">Login ID or email</label>
          <input id="e-login" className="input" required autoCapitalize="none" spellCheck={false} value={login} onChange={(e) => setLogin(e.target.value)} />
          <p className={login && !loginOk ? 'mt-1 text-xs text-red-600' : 'mt-1 text-xs text-slate-500'}>
            {loginChanged && loginOk ? 'They will sign in with this from now on. Tell them about the change.' : LOGIN_ID_HELP}
          </p>
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn-primary" disabled={busy || !name.trim() || !loginOk}>{busy && <Spinner />} Save</button>
        </div>
      </form>
    </Modal>
  );
}

function RoleDialog({ member, roles, busy, onClose, onSave }: { member: MemberAccount; roles: Role[]; busy: boolean; onClose: () => void; onSave: (r: Role) => Promise<true | string> }) {
  const [role, setRole] = useState<Role>(member.role);
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal open onClose={busy ? () => undefined : onClose} title={`Change ${member.full_name}'s role`} size="sm">
      <form
        className="space-y-3 p-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setError(null);
          const res = await onSave(role);
          if (res !== true) setError(res);
        }}
      >
        {error && <Alert>{error}</Alert>}
        <div className="space-y-1.5">
          {roles.map((r) => (
            <label key={r} className={cx('flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm ring-1', role === r ? 'bg-brand-50 ring-brand-300' : 'ring-slate-200 hover:bg-slate-50')}>
              <input type="radio" name="role" checked={role === r} onChange={() => setRole(r)} /> {ROLE_LABELS[r]}
              {r === member.role && <span className="ml-auto text-xs text-slate-400">current</span>}
            </label>
          ))}
        </div>
        {role === 'super_admin' && role !== member.role && <Alert tone="warning">Super Admins can manage every account, permission and integration.</Alert>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn-primary" disabled={busy || role === member.role}>{busy && <Spinner />} Change role</button>
        </div>
      </form>
    </Modal>
  );
}

function PasswordDialog({ member, busy, onClose, onSave, onEmailLink }: { member: MemberAccount; busy: boolean; onClose: () => void; onSave: (pw: string) => Promise<true | string>; onEmailLink: () => void }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const valid = !passwordProblem(password) && password === confirm;
  return (
    <Modal open onClose={busy ? () => undefined : onClose} title={`Reset ${member.full_name}'s password`} size="sm">
      <form
        className="space-y-3 p-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setError(null);
          const res = await onSave(password);
          if (res !== true) setError(res);
        }}
      >
        {error && <Alert>{error}</Alert>}
        <PasswordFields password={password} setPassword={setPassword} confirm={confirm} setConfirm={setConfirm} />
        <p className="text-xs text-slate-500">Their current password stops working right away and they are signed out on every device.</p>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {!isLoginIdEmail(member.email) && member.is_active ? (
            <button type="button" className="text-xs font-medium text-brand-700 hover:underline" onClick={onEmailLink}>Email a reset link instead</button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
            <button className="btn-primary" disabled={busy || !valid}>{busy && <Spinner />} Set password</button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

function DeleteDialog({ member, busy, onClose, onDelete }: { member: MemberAccount; busy: boolean; onClose: () => void; onDelete: () => Promise<true | string> }) {
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const expected = displayLogin(member.email);
  return (
    <Modal open onClose={busy ? () => undefined : onClose} title={`Delete ${member.full_name}'s account?`} size="sm">
      <div className="space-y-3 p-4 text-sm">
        {error && <Alert>{error}</Alert>}
        <p className="text-slate-700">This permanently removes their login. It can’t be undone.</p>
        <ul className="list-disc space-y-1 pl-5 text-slate-600">
          <li>They are signed out everywhere and can never sign in with this account again.</li>
          <li>Their posters, videos, comments, reviews, approvals and audit history stay, still credited to them.</li>
          <li>Nothing in Google Drive is deleted.</li>
        </ul>
        <div>
          <label className="label" htmlFor="del-confirm">Type <span className="font-mono">{expected}</span> to confirm</label>
          <input id="del-confirm" className="input" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button
            className="btn-danger"
            disabled={busy || typed.trim().toLowerCase() !== expected.toLowerCase()}
            onClick={async () => {
              setError(null);
              const res = await onDelete();
              if (res !== true) setError(res);
            }}
          >
            {busy && <Spinner />} Delete account
          </button>
        </div>
      </div>
    </Modal>
  );
}
