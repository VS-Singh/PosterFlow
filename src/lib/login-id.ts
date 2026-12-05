/**
 * Login IDs. Supabase Auth signs in with an email address, so a member who has no
 * email of their own gets a login ID (e.g. "priya.k") that maps to an internal
 * address on a reserved domain that can never receive mail. Shared by browser and server.
 */
export const LOGIN_ID_DOMAIN = 'login.posterflow.invalid';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ID_RE = /^[a-z0-9](?:[a-z0-9._-]{1,30}[a-z0-9])$/;

/** Email or login ID → the address Supabase Auth uses. Returns null when invalid. */
export function toAuthEmail(input: string): string | null {
  const v = input.trim().toLowerCase();
  if (v.includes('@')) return EMAIL_RE.test(v) ? v : null;
  return ID_RE.test(v) ? `${v}@${LOGIN_ID_DOMAIN}` : null;
}

export const isLoginIdEmail = (email: string) => email.toLowerCase().endsWith(`@${LOGIN_ID_DOMAIN}`);

/** What to show people: the login ID for internal addresses, the email otherwise. */
export const displayLogin = (email: string) => (isLoginIdEmail(email) ? email.slice(0, -(LOGIN_ID_DOMAIN.length + 1)) : email);

export const LOGIN_ID_HELP = 'An email address, or a login ID of 3–32 letters, numbers, dots, dashes or underscores.';

/** Password rules, checked in the browser for feedback and again on the server. */
export function passwordProblem(pw: string): string | null {
  if (pw.length < 10) return 'Use at least 10 characters.';
  if (new TextEncoder().encode(pw).length > 72) return 'Use at most 72 characters.';
  if (!/[a-zA-Z]/.test(pw) || !/[0-9]/.test(pw)) return 'Use both letters and numbers.';
  return null;
}

/** A random temporary password (browser): 14 characters, no look-alike characters. */
export function generateTempPassword(): string {
  const lower = 'abcdefghjkmnpqrstuvwxyz';
  const upper = 'ABCDEFGHJKMNPQRSTUVWXYZ';
  const digits = '23456789';
  const symbols = '!@#$%*?';
  const all = lower + upper + digits + symbols;
  const rand = (n: number) => {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    return a[0] % n;
  };
  const chars = [lower[rand(lower.length)], upper[rand(upper.length)], digits[rand(digits.length)], symbols[rand(symbols.length)]];
  while (chars.length < 14) chars.push(all[rand(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}
