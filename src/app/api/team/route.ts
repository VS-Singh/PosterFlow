import { NextResponse } from 'next/server';
import { requireApiProfile, handleApi, ApiError } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/server';
import { logActivity } from '@/lib/workflow';
import { ROLE_LABELS, type Role } from '@/lib/types';

export const runtime = 'nodejs';

const COLORS = ['#4f46e5', '#0ea5e9', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6', '#ec4899', '#14b8a6'];

/** Admin creates a team member with an initial password. */
export const POST = handleApi(async (req: Request) => {
  const admin = await requireApiProfile(['admin']);
  const body = await req.json().catch(() => ({}));
  const email = String(body.email ?? '').trim().toLowerCase();
  const fullName = String(body.fullName ?? '').trim().slice(0, 120);
  const role = body.role as Role;
  const password = String(body.password ?? '');

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError(400, 'Enter a valid email address.');
  if (!fullName) throw new ApiError(400, 'Enter the member’s full name.');
  if (!(role in ROLE_LABELS)) throw new ApiError(400, 'Choose a role.');
  if (password.length < 8) throw new ApiError(400, 'The initial password must be at least 8 characters.');

  const db = createAdminClient();
  const { data, error } = await db.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
    app_metadata: { role },
  });
  if (error) {
    const msg = /already/i.test(error.message) ? 'A user with this email already exists.' : error.message;
    throw new ApiError(400, msg);
  }
  const color = COLORS[Math.floor(Math.random() * COLORS.length)];
  const { error: pErr } = await db
    .from('profiles')
    .upsert({ id: data.user.id, email, full_name: fullName, role, avatar_color: color, is_active: true });
  if (pErr) throw new Error(pErr.message);
  await logActivity({ actorId: admin.id, action: 'team.member_added', entityType: 'profile', entityId: data.user.id, details: { email, role } });
  return NextResponse.json({ id: data.user.id }, { status: 201 });
});
