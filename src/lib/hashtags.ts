/** Caption & hashtag rules shared by the editor (browser) and the API (server). */

export const CAPTION_MAX = 2200; // Instagram's caption limit (Facebook allows more)
export const HASHTAGS_MAX = 30; // Instagram's hashtag limit per post

/**
 * "summer sale, #Offer #offer  ##deal" → ["#summer", "#sale", "#Offer", "#deal"]
 * Accepts spaces, commas or new lines between tags, adds a missing #, drops
 * duplicates (case-insensitive, first spelling kept) and anything that isn't a valid tag.
 */
export function parseHashtags(input: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of input.split(/[\s,]+/)) {
    const tag = raw.replace(/^#+/, '').replace(/[^\p{L}\p{M}\p{N}_]/gu, '');
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(`#${tag}`);
  }
  return out;
}

export const formatHashtags = (tags: string[]) => tags.join(' ');

/** Caption followed by hashtags, as it would be posted. */
export function combineCaption(caption: string, hashtags: string) {
  const c = caption.trim();
  const h = hashtags.trim();
  return c && h ? `${c}\n\n${h}` : c || h;
}

/** Hashtags written inside the caption text count toward Instagram's 30 too. */
export function countAllHashtags(caption: string, hashtags: string) {
  return parseHashtags([...(caption.match(/#[\p{L}\p{M}\p{N}_]+/gu) ?? []), hashtags].join(' ')).length;
}
