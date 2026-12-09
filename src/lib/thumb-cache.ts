import 'server-only';

/**
 * Small in-memory cache of Drive-generated previews (card thumbnails and the larger
 * previews shown when a poster is opened, a few tens to a few hundred KB each),
 * shared by all signed-in users on this server instance. Routes check the user's
 * access BEFORE reading from it, so it never makes a private file public.
 * Keys include the Drive file id, which changes whenever a new version is uploaded.
 */
const MAX_BYTES = 64 * 1024 * 1024;
const TTL_MS = 6 * 60 * 60 * 1000;

type Entry = { body: Uint8Array; type: string; at: number };
const store = new Map<string, Entry>();
let total = 0;

export function getThumb(key: string): Entry | null {
  const e = store.get(key);
  if (!e) return null;
  if (Date.now() - e.at > TTL_MS) {
    store.delete(key);
    total -= e.body.length;
    return null;
  }
  // Refresh recency (Map keeps insertion order → oldest first).
  store.delete(key);
  store.set(key, e);
  return e;
}

export function putThumb(key: string, body: Uint8Array, type: string) {
  if (body.length > 3 * 1024 * 1024) return; // larger than a preview should be; don't cache
  const old = store.get(key);
  if (old) {
    store.delete(key);
    total -= old.body.length;
  }
  store.set(key, { body, type, at: Date.now() });
  total += body.length;
  for (const [k, e] of store) {
    if (total <= MAX_BYTES) break;
    store.delete(k);
    total -= e.body.length;
  }
}
