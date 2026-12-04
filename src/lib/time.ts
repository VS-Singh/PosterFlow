// NEXT_PUBLIC_APP_TIMEZONE is injected from APP_TIMEZONE in next.config.mjs so
// server and browser format dates identically.
export const APP_TIMEZONE = process.env.NEXT_PUBLIC_APP_TIMEZONE || 'UTC';

/** Offset (ms) of `tz` relative to UTC at instant `date`. */
function tzOffsetMs(date: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return asUtc - date.getTime();
}

/** UTC instant for 00:00 today in the app timezone. */
export function startOfTodayUtc(now = new Date(), tz = APP_TIMEZONE): Date {
  const local = new Date(now.getTime() + tzOffsetMs(now, tz));
  const midnightLocalAsUtc = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  const guess = new Date(midnightLocalAsUtc - tzOffsetMs(now, tz));
  // Correct for DST changes between now and midnight.
  return new Date(midnightLocalAsUtc - tzOffsetMs(guess, tz));
}

/** YYYY-MM-DD for `date` in the app timezone. */
export function dayKey(date: Date | string, tz = APP_TIMEZONE): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(date),
  );
}

export function monthKey(date: Date | string, tz = APP_TIMEZONE): string {
  return dayKey(date, tz).slice(0, 7);
}

export function formatDate(date: string | Date, withTime = false): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: APP_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  }).format(new Date(date));
}

export function timeAgo(date: string | Date): string {
  const s = Math.round((Date.now() - new Date(date).getTime()) / 1000);
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d}d ago`;
  return formatDate(date);
}
