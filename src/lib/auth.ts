import 'server-only';
import { redirect } from 'next/navigation';
import { NextResponse } from 'next/server';
import { cache } from 'react';
import { createClient, createAdminClient } from './supabase/server';
import type { Profile, Role } from './types';

/** The signed-in, active user's profile, or null. Cached per request. */
export const getCurrentProfile = cache(async (): Promise<Profile | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await createAdminClient().from('profiles').select('*').eq('id', user.id).maybeSingle();
  if (!data || !data.is_active) return null;
  return data as Profile;
});

/** For pages: redirect to /login when signed out, or home when the role is not allowed. */
export async function requireProfile(roles?: Role[]): Promise<Profile> {
  const profile = await getCurrentProfile();
  if (!profile) redirect('/login');
  if (roles && !roles.includes(profile.role)) redirect('/?denied=1');
  return profile;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** For API routes: returns the profile or throws ApiError (401/403). */
export async function requireApiProfile(roles?: Role[]): Promise<Profile> {
  const profile = await getCurrentProfile();
  if (!profile) throw new ApiError(401, 'You are not signed in, or your account is inactive.');
  if (roles && !roles.includes(profile.role)) {
    throw new ApiError(403, 'Your role does not have permission to perform this action.');
  }
  return profile;
}

/** Wraps an API handler so thrown ApiErrors become JSON responses with clear messages. */
export function handleApi<Args extends unknown[]>(fn: (...args: Args) => Promise<Response>) {
  return async (...args: Args): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (err) {
      if (err instanceof ApiError) {
        return NextResponse.json({ error: err.message }, { status: err.status });
      }
      console.error('[api] unexpected error', err);
      const message = err instanceof Error ? err.message : 'Unexpected server error';
      return NextResponse.json({ error: `Something went wrong: ${message}` }, { status: 500 });
    }
  };
}

export function homeFor(role: Role): string {
  switch (role) {
    case 'designer':
      return '/upload';
    case 'super_admin':
    case 'admin':
    case 'manager':
      return '/dashboard';
    default:
      return '/posters?status=pending';
  }
}
