/**
 * Lets middleware hand its already-verified user id to the page / API route, so the
 * request doesn't ask Supabase Auth "who is this?" a second time.
 *
 * The value is HMAC-signed with a server secret and expires after 60 seconds, so a
 * client can't forge it (middleware also strips any incoming copy). If anything is
 * missing or invalid, callers simply fall back to a normal Supabase getUser() check.
 * Uses Web Crypto, so it works in both the Edge (middleware) and Node runtimes.
 */
export const VERIFIED_USER_HEADER = 'x-pf-verified-user';
const TTL_SECONDS = 60;

let keyPromise: Promise<CryptoKey | null> | null = null;
function hmacKey() {
  if (!keyPromise) {
    const secret = process.env.TOKEN_ENCRYPTION_KEY;
    keyPromise = secret
      ? crypto.subtle.importKey('raw', new TextEncoder().encode(`${secret}:verified-user-header`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
      : Promise.resolve(null);
  }
  return keyPromise;
}

const toB64 = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export async function signVerifiedUser(userId: string): Promise<string | null> {
  const key = await hmacKey();
  if (!key) return null;
  const exp = Math.floor(Date.now() / 1000) + TTL_SECONDS;
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${userId}.${exp}`));
  return `${userId}.${exp}.${toB64(sig)}`;
}

/** The user id if the header is genuine and fresh, otherwise null. */
export async function readVerifiedUser(value: string | null | undefined): Promise<string | null> {
  if (!value) return null;
  const parts = value.split('.');
  if (parts.length !== 3) return null;
  const [userId, expStr, sig] = parts;
  const exp = Number(expStr);
  if (!/^[0-9a-f-]{36}$/i.test(userId) || !Number.isFinite(exp) || exp < Date.now() / 1000) return null;
  const key = await hmacKey();
  if (!key) return null;
  try {
    // crypto.subtle.verify compares in constant time.
    const ok = await crypto.subtle.verify('HMAC', key, fromB64(sig), new TextEncoder().encode(`${userId}.${exp}`));
    return ok ? userId : null;
  } catch {
    return null;
  }
}
