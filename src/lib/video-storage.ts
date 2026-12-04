import 'server-only';
import type { drive_v3 } from 'googleapis';
import { createAdminClient } from './supabase/server';
import { getDrive, findOrCreateFolder, verifyFolder, DriveNotReadyError } from './drive';

/**
 * Returns the Drive "Videos" folder inside the configured destination folder
 * (e.g. GetSetFix/Videos), creating it once and remembering its ID.
 * The existing poster destination folder setting is not changed.
 */
export async function getVideosRootFolder(): Promise<{ drive: drive_v3.Drive; videosFolderId: string }> {
  const { drive, settings } = await getDrive();
  const db = createAdminClient();
  const { data: row } = await db.from('drive_settings').select('video_folder_id').eq('id', 1).single();
  const cached = row?.video_folder_id as string | null | undefined;
  if (cached) {
    try {
      await verifyFolder(drive, cached);
      return { drive, videosFolderId: cached };
    } catch {
      // Folder was deleted or moved: fall through and recreate/find it.
    }
  }
  const id = await findOrCreateFolder(drive, 'Videos', settings.folder_id!);
  await db.from('drive_settings').update({ video_folder_id: id }).eq('id', 1);
  return { drive, videosFolderId: id };
}

/**
 * Checks the first bytes of an upload match its declared type:
 * MP4/MOV (ISO-BMFF / QuickTime), WebM, or – for chunked poster uploads – PNG / JPEG / WEBP.
 */
export function looksLikeVideo(head: Uint8Array, mime: string): boolean {
  if (head.length < 12) return false;
  const ascii = (a: number, b: number) => String.fromCharCode(...head.slice(a, b));
  if (mime === 'image/png') return head[0] === 0x89 && ascii(1, 4) === 'PNG';
  if (mime === 'image/jpeg') return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  if (mime === 'image/webp') return ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP';
  if (mime === 'video/webm') return head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3;
  // MP4 / MOV: first box type at bytes 4..8
  return ['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip', 'pnot'].includes(ascii(4, 8));
}

export { DriveNotReadyError };
