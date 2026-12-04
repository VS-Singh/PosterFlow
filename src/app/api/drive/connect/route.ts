import { NextResponse } from 'next/server';
import { randomBytes } from 'crypto';
import { requireApiProfile, handleApi } from '@/lib/auth';
import { buildAuthUrl } from '@/lib/drive';

export const runtime = 'nodejs';

/** Starts the Google OAuth 2.0 consent flow (admin only). */
export const GET = handleApi(async () => {
  await requireApiProfile(['admin']);
  const state = randomBytes(24).toString('hex');
  const res = NextResponse.redirect(buildAuthUrl(state));
  res.cookies.set('pf_oauth_state', state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/drive',
    maxAge: 600,
  });
  return res;
});
