import 'server-only';
import { ApiError } from './auth';
import { ALLOWED_MIME, MAX_FILE_BYTES } from './types';

/** Validates type by magic bytes (not just the browser-supplied MIME) and size. */
export async function readImageFile(file: unknown): Promise<{ buffer: Buffer; mime: string; name: string }> {
  if (!(file instanceof File)) throw new ApiError(400, 'No file was received. Please choose an image to upload.');
  if (file.size === 0) throw new ApiError(400, `"${file.name}" is empty.`);
  if (file.size > MAX_FILE_BYTES) {
    throw new ApiError(413, `"${file.name}" is ${(file.size / 1048576).toFixed(1)} MB. The maximum is ${MAX_FILE_BYTES / 1048576} MB.`);
  }
  const buffer = Buffer.from(await file.arrayBuffer());
  const mime = sniffMime(buffer);
  if (!mime || !(ALLOWED_MIME as readonly string[]).includes(mime)) {
    throw new ApiError(415, `"${file.name}" is not a PNG, JPG/JPEG or WEBP image.`);
  }
  return { buffer, mime, name: sanitizeName(file.name) };
}

function sniffMime(b: Buffer): string | null {
  if (b.length >= 8 && b.readUInt32BE(0) === 0x89504e47) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

function sanitizeName(name: string) {
  return name.replace(/[^\w.\- ]+/g, '_').slice(0, 120) || 'poster';
}

export function intOrNull(v: FormDataEntryValue | null): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 && n < 100000 ? Math.round(n) : null;
}

export function str(v: FormDataEntryValue | null | undefined, max = 2000): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}
