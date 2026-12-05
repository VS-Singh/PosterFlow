import { NextResponse } from 'next/server';
import { handleApi, ApiError } from '@/lib/auth';
import { requirePermission, logAudit, permissionsFor, permList } from '@/lib/access';
import { createAdminClient } from '@/lib/supabase/server';
import { logActivity } from '@/lib/workflow';
import { assertKeepsASuperAdmin, assertNotDeleted, authErrorMessage, loadMember, requireSuperAdmin, setAppMetadata } from '@/lib/team';
import { toAuthEmail } from '@/lib/login-id';
import { ROLE_LABELS, type Role } from '@/lib/types';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };

const BAN_FOREVER = '876000h';

/** GET → profile details for the "View profile" panel: sign-in info, permissions and work counts. */
export const GET = handleApi(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  await requirePermission('manage_team');
  const member = await loadMember(id);
  const db = createAdminClient();
  const count = async (table: string, col: string) => {
    const { count: n } = await db.from(table).select('id', { count: 'exact', head: true }).eq(col, id);
    return n ?? 0;
  };
  const [auth, posters, videos, reviews, videoReviews, comments, videoComments, decisions, videoDecisions, perms] = await Promise.all([
    db.auth.admin.getUserById(id),
    count('posters', 'designer_id'),
    count('videos', 'designer_id'),
    count('reviews', 'reviewer_id'),
    count('video_reviews', 'reviewer_id'),
    count('comments', 'author_id'),
    count('video_comments', 'author_id'),
    count('manager_decisions', 'manager_id'),
    count('video_decisions', 'manager_id'),
    permissionsFor(member),
  ]);
  const u = auth.data?.user;
  return NextResponse.json({
    member: { ...member },
    auth: {
      last_sign_in_at: u?.last_sign_in_at ?? null,
      created_at: u?.created_at ?? member.created_at,
      email_confirmed_at: u?.email_confirmed_at ?? null,
      must_change_password: u?.app_metadata?.must_change_password === true,
      banned: !!(u as { banned_until?: string | null } | undefined)?.banned_until,
    },
    work: { posters, videos, reviews: reviews + videoReviews, comments: comments + videoComments, decisions: decisions + videoDecisions },
    permissions: permList(perms),
  });
});

/**
 * PATCH → { fullName?, login?, role?, isActive? } (Super Admin only).
 *  - You can't change your own role or deactivate yourself.
 *  - The last active Super Admin can't be demoted or deactivated.
 *  - Deactivating blocks sign-in immediately; reactivating restores it.
 */
export const PATCH = handleApi(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const actor = await requireSuperAdmin('change team accounts');
  const body = await req.json().catch(() => ({}));
  const db = createAdminClient();
  const member = await loadMember(id);
  assertNotDeleted(member);

  const patch: Record<string, unknown> = {};
  if (body.role !== undefined && body.role !== member.role) {
    if (!(body.role in ROLE_LABELS)) throw new ApiError(400, 'Unknown role.');
    if (id === actor.id) throw new ApiError(400, 'You can’t change your own role. Ask another Super Admin.');
    patch.role = body.role as Role;
  }
  if (body.isActive !== undefined && Boolean(body.isActive) !== member.is_active) {
    if (id === actor.id && !body.isActive) throw new ApiError(400, 'You can’t deactivate your own account.');
    patch.is_active = Boolean(body.isActive);
  }
  if (typeof body.fullName === 'string') {
    const name = body.fullName.trim().slice(0, 120);
    if (!name) throw new ApiError(400, 'The name can’t be empty.');
    if (name !== member.full_name) patch.full_name = name;
  }
  let newEmail: string | null = null;
  if (typeof body.login === 'string') {
    newEmail = toAuthEmail(body.login);
    if (!newEmail) throw new ApiError(400, 'Enter a valid email address or login ID.');
    if (newEmail === member.email) newEmail = null;
    else patch.email = newEmail;
  }
  if (!Object.keys(patch).length) throw new ApiError(400, 'Nothing changed.');

  if ((patch.role && patch.role !== 'super_admin') || patch.is_active === false) await assertKeepsASuperAdmin(member);

  // Auth first (so a rejected email leaves the profile untouched), then the profile.
  if (newEmail) {
    const { error } = await db.auth.admin.updateUserById(id, { email: newEmail, email_confirm: true });
    if (error) throw new ApiError(400, authErrorMessage(error.message));
  }
  if (patch.role) await setAppMetadata(id, { role: patch.role });
  if (patch.is_active !== undefined) {
    const { error } = await db.auth.admin.updateUserById(id, { ban_duration: patch.is_active ? 'none' : BAN_FOREVER });
    if (error) throw new ApiError(400, error.message);
  }
  const { error } = await db.from('profiles').update(patch).eq('id', id);
  if (error) throw new Error(error.message);

  await logActivity({ actorId: actor.id, action: 'team.member_updated', entityType: 'profile', entityId: id, details: patch });
  const action = patch.role
    ? 'user.role_changed'
    : patch.is_active === false
      ? 'user.deactivated'
      : patch.is_active === true
        ? 'user.reactivated'
        : 'user.updated';
  await logAudit({
    actorId: actor.id,
    action,
    targetType: 'user',
    targetId: id,
    details: { email: member.email, from: { role: member.role, is_active: member.is_active, email: member.email, full_name: member.full_name }, to: patch },
  });
  return NextResponse.json({ ok: true });
});

/**
 * DELETE → permanently remove the member's login (Super Admin only).
 *
 * Their history stays: the account is blocked, then soft-deleted in Supabase Auth,
 * which removes their sign-in, identities and sessions but keeps the record that
 * their posters, comments, reviews, approvals and audit entries point to. The profile
 * is marked deleted. Google Drive files are not touched.
 */
export const DELETE = handleApi(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  const actor = await requireSuperAdmin('delete accounts');
  if (id === actor.id) throw new ApiError(400, 'You can’t delete your own account.');
  const member = await loadMember(id);
  assertNotDeleted(member);
  await assertKeepsASuperAdmin(member);

  const db = createAdminClient();
  // The profile needs the deleted_at column (migration 0006) before anything is removed.
  const probe = await db.from('profiles').select('deleted_at').eq('id', id).maybeSingle();
  if (probe.error) throw new ApiError(503, 'Run supabase/migrations/0006_account_lifecycle.sql in Supabase before deleting accounts.');

  // 1) Block sign-in immediately (also invalidates the member's session checks).
  const ban = await db.auth.admin.updateUserById(id, { ban_duration: BAN_FOREVER });
  if (ban.error && !/not found/i.test(ban.error.message)) throw new ApiError(400, ban.error.message);
  // 2) Mark the profile deleted so it's excluded everywhere, even if step 3 fails.
  const { error: pErr } = await db.from('profiles').update({ is_active: false, deleted_at: new Date().toISOString(), deleted_by: actor.id }).eq('id', id);
  if (pErr) throw new Error(pErr.message);
  // 3) Soft-delete the login: removes credentials, identities and sessions; keeps history links.
  const del = await db.auth.admin.deleteUser(id, true);
  if (del.error && !/not found/i.test(del.error.message)) {
    await logAudit({ actorId: actor.id, action: 'user.removed', targetType: 'user', targetId: id, details: { email: member.email, role: member.role, partial: true, error: del.error.message } });
    throw new ApiError(502, `The account is blocked and hidden, but Supabase couldn’t finish removing the login: ${del.error.message}. Try again.`);
  }

  await logActivity({ actorId: actor.id, action: 'team.member_removed', entityType: 'profile', entityId: id, details: { email: member.email } });
  await logAudit({ actorId: actor.id, action: 'user.removed', targetType: 'user', targetId: id, details: { email: member.email, role: member.role, full_name: member.full_name } });
  return NextResponse.json({ ok: true });
});
