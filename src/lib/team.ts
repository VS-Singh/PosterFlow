import 'server-only';
import type { User } from '@supabase/supabase-js';
import { ApiError } from './auth';
import { getAccess } from './access';
import { createAdminClient } from './supabase/server';
import { passwordProblem } from './login-id';
import type { Profile, Role } from './types';

export type MemberStatus = 'active' | 'pending' | 'disabled' | 'deleted';

export interface MemberAccount {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  avatar_color: string;
  is_active: boolean;
  created_at: string;
  last_sign_in_at: string | null;
  invited_at: string | null;
  email_confirmed_at: string | null;
  /** invited by email but never signed in */
  pending_invite: boolean;
  /** must replace a temporary password at next sign-in */
  must_change_password: boolean;
  deleted_at: string | null;
  status: MemberStatus;
}

/** Profiles joined with auth details (last sign-in, invitation, password flag). Server only. */
export async function listMembers(opts: { includeDeleted?: boolean } = {}): Promise<MemberAccount[]> {
  const db = createAdminClient();
  const [{ data: profiles, error }, users] = await Promise.all([db.from('profiles').select('*').order('created_at', { ascending: true }), listAuthUsers()]);
  if (error) throw new Error(`Could not load team: ${error.message}`);
  const byId = new Map(users.map((u) => [u.id, u]));
  return ((profiles ?? []) as (Profile & { deleted_at?: string | null })[])
    .map((p) => {
      const u = byId.get(p.id);
      const deleted_at = p.deleted_at ?? null;
      const pending = !!u?.invited_at && !u?.last_sign_in_at;
      const status: MemberStatus = deleted_at ? 'deleted' : !p.is_active ? 'disabled' : pending ? 'pending' : 'active';
      return {
        id: p.id,
        email: p.email,
        full_name: p.full_name,
        role: p.role,
        avatar_color: p.avatar_color,
        is_active: p.is_active,
        created_at: p.created_at,
        last_sign_in_at: u?.last_sign_in_at ?? null,
        invited_at: u?.invited_at ?? null,
        email_confirmed_at: u?.email_confirmed_at ?? null,
        pending_invite: pending,
        must_change_password: u?.app_metadata?.must_change_password === true,
        deleted_at,
        status,
      };
    })
    .filter((m) => opts.includeDeleted || m.status !== 'deleted');
}

async function listAuthUsers(): Promise<User[]> {
  const out: User[] = [];
  for (let page = 1; page < 50; page++) {
    const { data, error } = await createAdminClient().auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(`Could not load sign-in details: ${error.message}`);
    out.push(...data.users);
    if (data.users.length < 1000) break;
  }
  return out;
}

/**
 * Account changes (create, edit, role, password, deactivate, reactivate, delete)
 * are reserved for Super Admins. Checked on the server for every request.
 */
export async function requireSuperAdmin(action = 'manage team accounts') {
  const access = await getAccess();
  if (!access) throw new ApiError(401, 'You are not signed in, or your account is inactive.');
  if (access.profile.role !== 'super_admin' || !access.perms.has('manage_team')) {
    throw new ApiError(403, `Only a Super Admin can ${action}.`);
  }
  return access.profile;
}

export interface TargetMember extends Profile {
  deleted_at: string | null;
}

export async function loadMember(id: string): Promise<TargetMember> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ApiError(404, 'Team member not found.');
  const { data } = await createAdminClient().from('profiles').select('*').eq('id', id).maybeSingle();
  if (!data) throw new ApiError(404, 'Team member not found.');
  return { ...(data as Profile), deleted_at: (data as { deleted_at?: string | null }).deleted_at ?? null };
}

export function assertNotDeleted(m: TargetMember) {
  if (m.deleted_at) throw new ApiError(409, `${m.full_name}'s account was deleted and can't be changed.`);
}

/** Never leave the portal without an active Super Admin. */
export async function assertKeepsASuperAdmin(target: Pick<Profile, 'id' | 'role'>) {
  if (target.role !== 'super_admin') return;
  const { count } = await createAdminClient()
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .eq('role', 'super_admin')
    .eq('is_active', true)
    .neq('id', target.id);
  if ((count ?? 0) === 0) throw new ApiError(400, 'This is the last active Super Admin. Make someone else Super Admin first.');
}

export function assertPassword(pw: unknown): string {
  if (typeof pw !== 'string') throw new ApiError(400, 'Enter a password.');
  const problem = passwordProblem(pw);
  if (problem) throw new ApiError(400, problem);
  return pw;
}

/** Merge into app_metadata (keeps role and other keys). */
export async function setAppMetadata(userId: string, patch: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  const db = createAdminClient();
  const { data, error } = await db.auth.admin.getUserById(userId);
  if (error || !data.user) throw new ApiError(404, 'Sign-in account not found.');
  const { error: upErr } = await db.auth.admin.updateUserById(userId, { ...extra, app_metadata: { ...(data.user.app_metadata ?? {}), ...patch } });
  if (upErr) throw new ApiError(400, upErr.message);
  return data.user;
}

/** Supabase messages → plain language (never includes the password). */
export function authErrorMessage(message: string) {
  if (/already (been )?registered|already exists|duplicate/i.test(message)) return 'An account with this email or login ID already exists.';
  if (/password/i.test(message) && /weak|short|characters|pwned|leaked/i.test(message)) return `Supabase rejected the password: ${message}`;
  if (/rate limit/i.test(message)) return 'Too many requests to Supabase. Wait a minute and try again.';
  return message;
}

export const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/$/, '');
