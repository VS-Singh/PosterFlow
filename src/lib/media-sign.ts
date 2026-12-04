import 'server-only';
import { createHmac, timingSafeEqual } from 'crypto';

/**
 * Short-lived signed links that let Meta's servers fetch ONE media file
 * (Instagram requires a public image_url / video_url). The link reveals nothing
 * about Drive, expires quickly, and is verified with an HMAC keyed by
 * TOKEN_ENCRYPTION_KEY, so links can't be forged or altered.
 */
export interface MediaClaim {
  /** 'img' = poster image (JPEG prepared for the platform), 'vid' = original video file */
  k: 'img' | 'vid';
  /** poster id or video id */
  a: string;
  /** version id */
  v: string;
  /** carousel slide number (0 = the version's main file) */
  s: number;
  /** platform the image is prepared for */
  p: 'facebook' | 'instagram';
  /** expiry, unix seconds */
  e: number;
}

function key() {
  const hex = process.env.TOKEN_ENCRYPTION_KEY;
  if (!hex || !/^[0-9a-fA-F]{64}$/.test(hex)) throw new Error('TOKEN_ENCRYPTION_KEY must be set (64 hex chars).');
  return Buffer.from(hex, 'hex');
}

const b64url = (b: Buffer) => b.toString('base64url');

export function signMedia(claim: Omit<MediaClaim, 'e'>, ttlSeconds = 30 * 60): string {
  const body = b64url(Buffer.from(JSON.stringify({ ...claim, e: Math.floor(Date.now() / 1000) + ttlSeconds })));
  const sig = b64url(createHmac('sha256', key()).update(`media:${body}`).digest());
  return `${body}.${sig}`;
}

export function verifyMedia(token: string): MediaClaim | null {
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expected = createHmac('sha256', key()).update(`media:${body}`).digest();
  const given = Buffer.from(sig, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const claim = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as MediaClaim;
    if (!claim.e || claim.e < Math.floor(Date.now() / 1000)) return null;
    return claim;
  } catch {
    return null;
  }
}
