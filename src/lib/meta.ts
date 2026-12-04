import 'server-only';
import { createAdminClient } from './supabase/server';
import { decryptSecret, encryptSecret } from './crypto';
import { appUrl } from './team';

/**
 * Meta (Facebook Page + Instagram Professional account) connection, using the
 * official Facebook Login OAuth dialog and Graph API. Tokens never leave the server:
 * the Page access token is AES-256-GCM encrypted in social_connections (RLS, no policies).
 */

export const META_SCOPES = [
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_posts',
  'instagram_basic',
  'instagram_content_publish',
  'business_management',
];

export function metaConfig() {
  const appId = process.env.META_APP_ID ?? '';
  const appSecret = process.env.META_APP_SECRET ?? '';
  const version = (process.env.META_GRAPH_VERSION || 'v23.0').replace(/^(?!v)/, 'v');
  return { appId, appSecret, version, configured: !!appId && !!appSecret };
}

export const metaRedirectUri = () => `${appUrl()}/api/meta/callback`;

/** Instagram and Facebook video need media at a public https URL that Meta's servers can reach. */
export function publicMediaAvailable() {
  const url = appUrl();
  return url.startsWith('https://') && !/localhost|127\.0\.0\.1|\.local(?![a-z])/i.test(url);
}

export class MetaError extends Error {
  constructor(
    message: string,
    public code?: number,
    public subcode?: number,
    public status?: number,
  ) {
    super(message);
  }
  /** Token expired, revoked or missing permission: the admin must reconnect. */
  get needsReconnect() {
    return this.code === 190 || this.code === 102 || this.code === 10 || this.code === 200;
  }
}

type GraphParams = Record<string, string | number | boolean | undefined>;

/** Graph API request. GET/DELETE send params as query string; POST as form body (or FormData). */
export async function graph<T = Record<string, unknown>>(
  path: string,
  opts: { method?: 'GET' | 'POST' | 'DELETE'; params?: GraphParams; form?: FormData; host?: 'graph' | 'graph-video' } = {},
): Promise<T> {
  const { version } = metaConfig();
  const base = `https://${opts.host === 'graph-video' ? 'graph-video' : 'graph'}.facebook.com/${version}`;
  const method = opts.method ?? 'GET';
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(opts.params ?? {})) if (v !== undefined) params.set(k, String(v));

  let url = `${base}/${path.replace(/^\//, '')}`;
  let body: BodyInit | undefined;
  if (method === 'POST') body = opts.form ?? params;
  else if ([...params].length) url += `?${params}`;

  let res: Response;
  try {
    res = await fetch(url, { method, body, cache: 'no-store' });
  } catch {
    throw new MetaError('Could not reach Meta’s servers. Check the internet connection and try again.');
  }
  const json = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: number; error_subcode?: number; error_user_msg?: string } };
  if (!res.ok || json.error) {
    const e = json.error ?? {};
    throw new MetaError(e.error_user_msg || e.message || `Meta request failed (${res.status}).`, e.code, e.error_subcode, res.status);
  }
  return json as T;
}

export interface SocialConnection {
  provider: 'meta';
  status: 'disconnected' | 'pending_page' | 'connected' | 'reauth_required';
  page_id: string | null;
  page_name: string | null;
  page_picture_url: string | null;
  page_token_encrypted: string | null;
  ig_user_id: string | null;
  ig_username: string | null;
  ig_name: string | null;
  ig_picture_url: string | null;
  scopes: string[];
  token_expires_at: string | null;
  pending_pages_encrypted: string | null;
  connected_at: string | null;
  last_sync_at: string | null;
  last_error: string | null;
}

const missing = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === 'PGRST205' || e.code === '42P01' || /does not exist|schema cache/i.test(e.message ?? ''));

/** The Meta connection row, or null when migration 0005 hasn't been applied. */
export async function getConnection(): Promise<SocialConnection | null> {
  const { data, error } = await createAdminClient().from('social_connections').select('*').eq('provider', 'meta').maybeSingle();
  if (missing(error)) return null;
  if (error) throw new Error(`Could not read the Meta connection: ${error.message}`);
  return (data as SocialConnection) ?? null;
}

export async function updateConnection(patch: Partial<SocialConnection> & Record<string, unknown>) {
  const { error } = await createAdminClient()
    .from('social_connections')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('provider', 'meta');
  if (error) throw new Error(error.message);
}

export function pageToken(conn: SocialConnection): string {
  if (!conn.page_token_encrypted) throw new MetaError('Facebook is not connected. An admin must connect it in Admin Settings → Integrations.');
  return decryptSecret(conn.page_token_encrypted);
}

/** Browser-safe view of the connection (never includes tokens). */
export function publicConnection(conn: SocialConnection | null) {
  const cfg = metaConfig();
  return {
    migrated: !!conn,
    configured: cfg.configured,
    graphVersion: cfg.version,
    status: conn?.status ?? 'disconnected',
    pageId: conn?.page_id ?? null,
    pageName: conn?.page_name ?? null,
    pagePicture: conn?.page_picture_url ?? null,
    igUserId: conn?.ig_user_id ?? null,
    igUsername: conn?.ig_username ?? null,
    igName: conn?.ig_name ?? null,
    igPicture: conn?.ig_picture_url ?? null,
    scopes: conn?.scopes ?? [],
    tokenExpiresAt: conn?.token_expires_at ?? null,
    connectedAt: conn?.connected_at ?? null,
    lastSyncAt: conn?.last_sync_at ?? null,
    lastError: conn?.last_error ?? null,
    publicMediaReady: publicMediaAvailable(),
    redirectUri: metaRedirectUri(),
  };
}
export type PublicConnection = ReturnType<typeof publicConnection>;

// ---------- OAuth ---------------------------------------------------------

export function authorizeUrl(state: string) {
  const { appId, version } = metaConfig();
  const p = new URLSearchParams({
    client_id: appId,
    redirect_uri: metaRedirectUri(),
    state,
    response_type: 'code',
    scope: META_SCOPES.join(','),
  });
  return `https://www.facebook.com/${version}/dialog/oauth?${p}`;
}

/** Code → short-lived user token → long-lived user token (~60 days). */
export async function exchangeCodeForUserToken(code: string): Promise<string> {
  const { appId, appSecret } = metaConfig();
  const short = await graph<{ access_token: string }>('oauth/access_token', {
    params: { client_id: appId, client_secret: appSecret, redirect_uri: metaRedirectUri(), code },
  });
  const long = await graph<{ access_token: string }>('oauth/access_token', {
    params: { grant_type: 'fb_exchange_token', client_id: appId, client_secret: appSecret, fb_exchange_token: short.access_token },
  });
  return long.access_token;
}

export interface PageCandidate {
  id: string;
  name: string;
  access_token: string;
  picture: string | null;
  ig: { id: string; username: string | null; name: string | null; picture: string | null } | null;
  tasks: string[];
}

/**
 * Pages the person manages. Page tokens fetched with a long-lived user token
 * don't expire (until the person changes password, removes the app, or loses the role).
 */
export async function listPages(userToken: string): Promise<PageCandidate[]> {
  const res = await graph<{ data: Array<Record<string, unknown>> }>('me/accounts', {
    params: {
      access_token: userToken,
      fields: 'id,name,access_token,tasks,picture{url},instagram_business_account{id,username,name,profile_picture_url}',
      limit: 100,
    },
  });
  return (res.data ?? []).map((p) => {
    const ig = p.instagram_business_account as { id: string; username?: string; name?: string; profile_picture_url?: string } | undefined;
    const pic = p.picture as { data?: { url?: string } } | undefined;
    return {
      id: String(p.id),
      name: String(p.name ?? ''),
      access_token: String(p.access_token ?? ''),
      picture: pic?.data?.url ?? null,
      tasks: (p.tasks as string[]) ?? [],
      ig: ig ? { id: ig.id, username: ig.username ?? null, name: ig.name ?? null, picture: ig.profile_picture_url ?? null } : null,
    };
  });
}

export const encryptPages = (pages: PageCandidate[]) => encryptSecret(JSON.stringify(pages));
export const decryptPages = (enc: string) => JSON.parse(decryptSecret(enc)) as PageCandidate[];

/** Checks the stored Page token with Meta and refreshes Page + Instagram details. */
export async function syncConnection(conn: SocialConnection) {
  const { appId, appSecret } = metaConfig();
  const token = pageToken(conn);
  try {
    const dbg = await graph<{ data: { is_valid: boolean; expires_at?: number; data_access_expires_at?: number; scopes?: string[] } }>('debug_token', {
      params: { input_token: token, access_token: `${appId}|${appSecret}` },
    });
    if (!dbg.data.is_valid) throw new MetaError('The Facebook connection is no longer valid.', 190);
    const page = await graph<Record<string, unknown>>(conn.page_id!, {
      params: { access_token: token, fields: 'id,name,picture{url},instagram_business_account{id,username,name,profile_picture_url}' },
    });
    const ig = page.instagram_business_account as { id: string; username?: string; name?: string; profile_picture_url?: string } | undefined;
    const pic = page.picture as { data?: { url?: string } } | undefined;
    const expires = dbg.data.expires_at ? new Date(dbg.data.expires_at * 1000).toISOString() : null;
    const patch = {
      status: 'connected' as const,
      page_name: String(page.name ?? conn.page_name ?? ''),
      page_picture_url: pic?.data?.url ?? null,
      ig_user_id: ig?.id ?? null,
      ig_username: ig?.username ?? null,
      ig_name: ig?.name ?? null,
      ig_picture_url: ig?.profile_picture_url ?? null,
      scopes: dbg.data.scopes ?? conn.scopes,
      token_expires_at: expires,
      last_sync_at: new Date().toISOString(),
      last_error: null,
    };
    await updateConnection(patch);
    return { ...conn, ...patch };
  } catch (e) {
    const err = e instanceof MetaError ? e : new MetaError((e as Error).message);
    await updateConnection({
      status: err.needsReconnect ? 'reauth_required' : conn.status,
      last_error: err.message,
      last_sync_at: new Date().toISOString(),
    });
    throw err;
  }
}
