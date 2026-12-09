/**
 * Image type detection from a file's first bytes ("magic bytes"), shared by the browser
 * and the server. The file name and the browser's guessed type are NOT trusted: phones
 * often save JPEG photos with a ".PNG" name, so the contents decide.
 *
 * Videos are checked separately (looksLikeVideo in video-storage.ts); this module only
 * knows images, so image uploads never go through video checks and vice versa.
 */
export type ImageMime = 'image/png' | 'image/jpeg' | 'image/webp';

export const IMAGE_EXT: Record<ImageMime, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };


/** Bytes needed by detectImageMime. */
export const SNIFF_BYTES = 16;

export function isImageMime(v: unknown): v is ImageMime {
  return v === 'image/png' || v === 'image/jpeg' || v === 'image/webp';
}

/** PNG, JPEG or WEBP from the first bytes, or null if it is none of them. */
export function detectImageMime(head: Uint8Array): ImageMime | null {
  if (head.length >= 8 && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47 && head[4] === 0x0d && head[5] === 0x0a && head[6] === 0x1a && head[7] === 0x0a) return 'image/png';
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
  if (head.length >= 12 && ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** Browser helper: the real image type of a File, read from its first bytes. */
export async function detectFileImageMime(file: Blob): Promise<ImageMime | null> {
  try {
    return detectImageMime(new Uint8Array(await file.slice(0, SNIFF_BYTES).arrayBuffer()));
  } catch {
    return null;
  }
}

function ascii(b: Uint8Array, from: number, to: number) {
  let s = '';
  for (let i = from; i < to; i++) s += String.fromCharCode(b[i]);
  return s;
}
