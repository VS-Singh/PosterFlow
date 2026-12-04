import { NextResponse, type NextRequest } from 'next/server';
import { randomBytes } from 'crypto';
import { handleApi } from '@/lib/auth';
import { requirePermission } from '@/lib/access';
import { authorizeUrl, getConnection, metaConfig } from '@/lib/meta';

export const runtime = 'nodejs';

/** Starts the official Facebook Login (OAuth) dialog for connecting a Page + Instagram account. */
export const GET = handleApi(async (req: NextRequest) => {
  await requirePermission('manage_integrations');
  const back = new URL('/admin/integrations', req.nextUrl.origin);
  if (!metaConfig().configured) {
    back.searchParams.set('error', 'Meta app credentials are missing. Set META_APP_ID and META_APP_SECRET (see Admin Settings → Integrations).');
    return NextResponse.redirect(back);
  }
  if (!(await getConnection())) {
    back.searchParams.set('error', 'Run database migrations 0004 and 0005 before connecting Facebook.');
    return NextResponse.redirect(back);
  }
  const state = randomBytes(24).toString('hex');
  const res = NextResponse.redirect(authorizeUrl(state));
  res.cookies.set('pf_meta_state', state, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/api/meta', maxAge: 600 });
  return res;
});
