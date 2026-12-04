'use client';
import { useMemo, useState } from 'react';
import { Check, Lock } from 'lucide-react';
import { Alert, Spinner, cx } from '@/components/ui';
import { toast } from '@/components/Toaster';
import { api } from '@/lib/api-client';
import { PERMISSIONS, PERMISSION_META, type Permission } from '@/lib/permissions';
import { ROLE_LABELS, type Profile, type Role } from '@/lib/types';

type Override = { user_id: string; permission: Permission; granted: boolean };
type Person = Pick<Profile, 'id' | 'full_name' | 'email' | 'role' | 'is_active'>;
const ROLES = Object.keys(ROLE_LABELS) as Role[];

export function PermissionsClient({
  editable,
  migrated,
  roles: initialRoles,
  overrides: initialOverrides,
  people,
}: {
  editable: boolean;
  migrated: boolean;
  roles: Record<Role, Permission[]>;
  overrides: Override[];
  people: Person[];
}) {
  const [roles, setRoles] = useState(() => {
    const m = {} as Record<Role, Set<Permission>>;
    for (const r of ROLES) m[r] = new Set(r === 'super_admin' ? PERMISSIONS : initialRoles[r] ?? []);
    return m;
  });
  const [overrides, setOverrides] = useState(initialOverrides);
  const [busy, setBusy] = useState<string | null>(null);
  const [userId, setUserId] = useState(people[0]?.id ?? '');
  const person = people.find((p) => p.id === userId);

  async function toggleRole(role: Role, p: Permission) {
    const granted = !roles[role].has(p);
    const key = `${role}:${p}`;
    setBusy(key);
    try {
      await api('/api/permissions', { method: 'PUT', json: { scope: 'role', role, permission: p, granted } });
      setRoles((prev) => {
        const next = { ...prev, [role]: new Set(prev[role]) };
        if (granted) next[role].add(p);
        else next[role].delete(p);
        return next;
      });
      toast(`${PERMISSION_META[p].label} ${granted ? 'given to' : 'removed from'} ${ROLE_LABELS[role]}.`);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  }

  async function setUser(p: Permission, granted: boolean | null) {
    if (!person) return;
    const key = `u:${p}`;
    setBusy(key);
    try {
      await api('/api/permissions', { method: 'PUT', json: { scope: 'user', userId: person.id, permission: p, granted } });
      setOverrides((prev) => {
        const rest = prev.filter((o) => !(o.user_id === person.id && o.permission === p));
        return granted === null ? rest : [...rest, { user_id: person.id, permission: p, granted }];
      });
      toast(`Saved for ${person.full_name}.`);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  }

  const userOverrides = useMemo(() => new Map(overrides.filter((o) => o.user_id === userId).map((o) => [o.permission, o.granted])), [overrides, userId]);
  const groups = Array.from(new Set(PERMISSIONS.map((p) => PERMISSION_META[p].group)));

  return (
    <div className="space-y-6">
      {!migrated ? (
        <Alert tone="warning">Showing the built-in defaults. Permissions become editable after migrations 0004 and 0005 have run.</Alert>
      ) : !editable ? (
        <Alert tone="info">Only a Super Admin can change permissions. You can see what each role is allowed to do.</Alert>
      ) : null}

      <section className="card overflow-hidden">
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="font-semibold text-navy-950">Role permissions</h2>
          <p className="text-sm text-slate-500">What each role can do by default. Super Admin always has every permission.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="px-4 py-2 font-semibold">Permission</th>
                {ROLES.map((r) => (
                  <th key={r} className="px-2 py-2 text-center font-semibold">{ROLE_LABELS[r]}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <GroupRows key={g} group={g}>
                  {PERMISSIONS.filter((p) => PERMISSION_META[p].group === g).map((p) => (
                    <tr key={p} className="border-t border-slate-100">
                      <td className="px-4 py-2">
                        <p className="font-medium text-navy-950">{PERMISSION_META[p].label}</p>
                        <p className="text-xs text-slate-500">{PERMISSION_META[p].help}</p>
                      </td>
                      {ROLES.map((r) => {
                        const on = roles[r].has(p);
                        const locked = r === 'super_admin' || !editable;
                        const key = `${r}:${p}`;
                        return (
                          <td key={r} className="px-2 py-2 text-center">
                            <button
                              type="button"
                              role="switch"
                              aria-checked={on}
                              aria-label={`${PERMISSION_META[p].label} for ${ROLE_LABELS[r]}`}
                              disabled={locked || busy !== null}
                              onClick={() => toggleRole(r, p)}
                              className={cx(
                                'inline-flex h-7 w-7 items-center justify-center rounded-lg border transition',
                                on ? 'border-navy-900 bg-navy-900 text-white' : 'border-slate-300 bg-white text-transparent',
                                !locked && 'hover:ring-2 hover:ring-brand-200',
                                locked && 'cursor-default opacity-80',
                              )}
                            >
                              {busy === key ? <Spinner className="h-3.5 w-3.5 text-current" /> : r === 'super_admin' ? <Lock className="h-3.5 w-3.5" /> : <Check className="h-4 w-4" />}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </GroupRows>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {editable && (
        <section className="card overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-slate-200 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-semibold text-navy-950">Individual permissions</h2>
              <p className="text-sm text-slate-500">Give or take away a permission for one person, on top of their role.</p>
            </div>
            <select className="input sm:w-72" value={userId} onChange={(e) => setUserId(e.target.value)} aria-label="Team member">
              {people.map((p) => (
                <option key={p.id} value={p.id}>{p.full_name} · {ROLE_LABELS[p.role]}{p.is_active ? '' : ' (disabled)'}</option>
              ))}
            </select>
          </div>
          {!person ? (
            <p className="p-6 text-sm text-slate-500">No members besides Super Admins.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {PERMISSIONS.map((p) => {
                const fromRole = roles[person.role].has(p);
                const ov = userOverrides.get(p);
                const effective = ov ?? fromRole;
                const value = ov === undefined ? 'role' : ov ? 'grant' : 'deny';
                return (
                  <li key={p} className="flex flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-navy-950">{PERMISSION_META[p].label}</p>
                      <p className="text-xs text-slate-500">
                        Role default: {fromRole ? 'allowed' : 'not allowed'} ·{' '}
                        <span className={effective ? 'font-medium text-emerald-700' : 'font-medium text-slate-600'}>{effective ? 'Allowed' : 'Not allowed'}</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {busy === `u:${p}` && <Spinner />}
                      <select
                        className="input w-48"
                        value={value}
                        disabled={busy !== null}
                        onChange={(e) => setUser(p, e.target.value === 'role' ? null : e.target.value === 'grant')}
                        aria-label={`${PERMISSION_META[p].label} for ${person.full_name}`}
                      >
                        <option value="role">Use role default</option>
                        <option value="grant">Always allow</option>
                        <option value="deny">Never allow</option>
                      </select>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

function GroupRows({ group, children }: { group: string; children: React.ReactNode }) {
  return (
    <>
      <tr className="border-t border-slate-200 bg-slate-50/70">
        <td colSpan={ROLES.length + 1} className="px-4 py-1.5 text-xs font-semibold uppercase tracking-wide text-brand-700">{group}</td>
      </tr>
      {children}
    </>
  );
}
