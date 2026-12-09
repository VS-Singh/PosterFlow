/**
 * Poster image URLs used by the browser, and a tiny prefetcher.
 *  - card:    ~480 px Drive thumbnail (gallery cards, slide strips) – usually already in the browser cache
 *  - preview: ~1600 px Drive preview shown when a poster / slide is opened (server-cached, browser-cached)
 *  - original: the full original file, only for the full-size view (downloads use /download)
 * All of them are served by signed-in routes; nothing is fetched from Drive by the browser.
 */
type Opts = { versionId?: string | null; slide?: number | null };

function query(o: Opts, extra?: string) {
  const q = new URLSearchParams();
  if (o.versionId) q.set('v', o.versionId);
  if (o.slide) q.set('slide', String(o.slide));
  if (extra) q.set('size', extra);
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const posterCardUrl = (posterId: string, o: Opts = {}) => `/api/posters/${posterId}/thumb${query(o)}`;
export const posterPreviewUrl = (posterId: string, o: Opts = {}) => `/api/posters/${posterId}/thumb${query(o, '1600')}`;
export const posterOriginalUrl = (posterId: string, o: Opts = {}) => `/api/posters/${posterId}/image${query(o)}`;

const started = new Set<string>();
const MAX_TRACKED = 300;

/**
 * Starts loading an image in the background so it is in the browser cache when shown.
 * Each URL is requested at most once per page session.
 */
export function prefetchImage(url: string) {
  if (typeof window === 'undefined' || started.has(url)) return;
  if (started.size > MAX_TRACKED) started.clear();
  started.add(url);
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
}
