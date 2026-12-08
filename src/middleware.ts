import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { VERIFIED_USER_HEADER, signVerifiedUser } from '@/lib/verified-user';

// /auth/confirm: invitation & password-reset links (session comes from the link).
// /api/public-media: short-lived signed media links Meta downloads when publishing.
// /api/cron: Vercel Cron (no user session); the route checks CRON_SECRET itself.
const PUBLIC_PATHS = ['/login', '/auth/confirm', '/api/drive/callback', '/api/public-media', '/api/cron'];
// Reachable while an account still has a temporary password.
const PASSWORD_CHANGE_PATHS = ['/account/password', '/api/account/password'];

export async function middleware(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    // Let the page render a helpful configuration error.
    const bare = new Headers(request.headers);
    bare.delete(VERIFIED_USER_HEADER);
    return NextResponse.next({ request: { headers: bare } });
  }

  const refreshed: { name: string; value: string; options: CookieOptions }[] = [];
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        refreshed.push(...cookiesToSet);
      },
    },
  });

  // Refreshes the session cookie if needed. Do not remove.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_PATHS.some((p) => path === p || path.startsWith(p + '/'));

  if (!user && !isPublic) {
    if (path.startsWith('/api/')) {
      return NextResponse.json({ error: 'You are not signed in.' }, { status: 401 });
    }
    const login = request.nextUrl.clone();
    login.pathname = '/login';
    login.search = path === '/' ? '' : `?next=${encodeURIComponent(path)}`;
    return NextResponse.redirect(login);
  }

  if (user && path === '/login') {
    const home = request.nextUrl.clone();
    home.pathname = '/';
    home.search = '';
    return NextResponse.redirect(home);
  }

  // Temporary password: until it's replaced, the only thing this account can do is change it.
  // app_metadata is server-controlled (users can't edit it) and getUser() reads it fresh.
  if (user?.app_metadata?.must_change_password === true && !isPublic && !PASSWORD_CHANGE_PATHS.some((p) => path === p || path.startsWith(p + '/'))) {
    if (path.startsWith('/api/')) {
      return NextResponse.json({ error: 'Change your temporary password before continuing.' }, { status: 403 });
    }
    const to = request.nextUrl.clone();
    to.pathname = '/account/password';
    to.search = '?first=1';
    return NextResponse.redirect(to);
  }

  // Pass the verified user on (signed, 60 s) so the page/API doesn't re-check with Supabase Auth.
  const forward = new Headers(request.headers);
  forward.delete(VERIFIED_USER_HEADER); // never trust a copy sent by the client
  if (user) {
    const signed = await signVerifiedUser(user.id);
    if (signed) forward.set(VERIFIED_USER_HEADER, signed);
  }
  const response = NextResponse.next({ request: { headers: forward } });
  refreshed.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)'],
};
