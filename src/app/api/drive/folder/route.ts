import { NextResponse } from 'next/server';
import { handleApi, ApiError } from '@/lib/auth';
import { requirePermission } from '@/lib/access';
import { getDrive, verifyFolder, DriveNotReadyError } from '@/lib/drive';
import { createAdminClient } from '@/lib/supabase/server';
import { logActivity } from '@/lib/workflow';

export const runtime = 'nodejs';

/** Accepts a raw folder ID or a Drive folder URL. */
function parseFolderId(input: string): string | null {
  const s = input.trim();
  const m = s.match(/\/folders\/([A-Za-z0-9_-]{10,})/) || s.match(/[?&]id=([A-Za-z0-9_-]{10,})/);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{10,}$/.test(s) ? s : null;
}

export const POST = handleApi(async (req: Request) => {
  const { profile } = await requirePermission('manage_integrations');
  const body = await req.json().catch(() => ({}));
  const folderId = parseFolderId(String(body.folderId ?? ''));
  if (!folderId) throw new ApiError(400, 'Enter a valid Google Drive folder ID or folder URL.');

  let folder;
  try {
    const { drive } = await getDrive({ requireFolder: false });
    folder = await verifyFolder(drive, folderId);
  } catch (e) {
    if (e instanceof DriveNotReadyError) throw new ApiError(400, e.message);
    throw e;
  }

  const { error } = await createAdminClient()
    .from('drive_settings')
    .update({ folder_id: folder.id, folder_name: folder.name, last_test_at: null, last_test_ok: null, last_test_message: null, updated_at: new Date().toISOString() })
    .eq('id', 1);
  if (error) throw new Error(error.message);
  await logActivity({ actorId: profile.id, action: 'drive.folder_set', entityType: 'settings', details: folder });
  return NextResponse.json({ ok: true, folder });
});
