import 'server-only';
import { after } from 'next/server';

/**
 * After a poster or video changes, refresh its poster.json / video.json in Drive
 * once the response has been sent (never slows down or fails the user's action).
 * Several changes in one request are collapsed into one write. Anything missed
 * here (e.g. Drive briefly unavailable) is caught by the nightly sync.
 */
const queued = new Set<string>();

export function queueMirror(kind: 'poster' | 'video', id: string | null | undefined) {
  if (!id) return;
  const key = `${kind}:${id}`;
  if (queued.has(key)) return;
  queued.add(key);
  try {
    after(async () => {
      queued.delete(key);
      try {
        const { syncItemMirror } = await import('./drive-backup');
        await syncItemMirror(kind, id);
      } catch (e) {
        console.warn(`[mirror] ${key} will be retried by the nightly sync:`, (e as Error).message);
      }
    });
  } catch {
    // Outside a request (scripts): nothing to do; the nightly sync covers it.
    queued.delete(key);
  }
}
