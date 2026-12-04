import 'server-only';
import { ApiError } from './auth';
import { createAdminClient } from './supabase/server';
import { getDrive } from './drive';
import { canActOnContent, logAudit } from './access';
import { isAdminRole, type Profile } from './types';

/** Statuses a non-admin owner may still delete their own item in (before it was approved). */
const OWNER_DELETABLE = ['new', 'under_review', 'changes_required'];

/**
 * Deletes a poster or video record. Rules:
 *  - needs "Delete content" permission (checked by the caller);
 *  - Super Admin / Admin may delete any item that isn't selected for publishing;
 *  - other roles may delete only their own item, and only before approval.
 * The item's Google Drive folder is moved to Drive's trash (restorable for 30 days).
 * Reviews, comments, versions and slides are removed with the record; publishing
 * history keeps the title and code.
 */
export async function deleteContent(profile: Profile, kind: 'poster' | 'video', id: string) {
  const db = createAdminClient();
  const table = kind === 'poster' ? 'posters' : 'videos';
  const { data: item } = await db.from(table).select('id,code,title,status,designer_id,drive_folder_id').eq('id', id).maybeSingle();
  if (!item) throw new ApiError(404, `${kind === 'poster' ? 'Poster' : 'Video'} not found.`);

  if (!canActOnContent(profile, item.designer_id)) throw new ApiError(403, `You can only delete your own ${kind}s.`);
  if (!isAdminRole(profile.role) && !OWNER_DELETABLE.includes(item.status)) {
    throw new ApiError(409, `This ${kind} has been approved, so only an Admin can delete it.`);
  }
  if (item.status === 'final_four') throw new ApiError(409, `Remove this ${kind} from the Final Four before deleting it.`);

  let driveTrashed = false;
  if (item.drive_folder_id) {
    try {
      const { drive } = await getDrive({ requireFolder: false });
      await drive.files.update({ fileId: item.drive_folder_id, requestBody: { trashed: true }, supportsAllDrives: true });
      driveTrashed = true;
    } catch {
      // Drive unavailable: still delete the record, report that files were left in Drive.
    }
  }

  const { error } = await db.from(table).delete().eq('id', id);
  if (error) throw new Error(`Could not delete: ${error.message}`);

  await logAudit({
    actorId: profile.id,
    action: `content.deleted`,
    targetType: kind,
    targetId: id,
    details: { code: item.code, title: item.title, status: item.status, owner: item.designer_id, driveTrashed },
  });
  return { code: item.code as string, driveTrashed };
}
