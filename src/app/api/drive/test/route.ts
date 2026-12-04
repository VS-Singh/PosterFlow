import { NextResponse } from 'next/server';
import { handleApi } from '@/lib/auth';
import { requirePermission } from '@/lib/access';
import { getDrive, uploadToDrive, downloadFromDrive, deleteFromDrive, driveErrorMessage } from '@/lib/drive';
import { createAdminClient } from '@/lib/supabase/server';
import { logActivity } from '@/lib/workflow';

export const runtime = 'nodejs';

// 1×1 PNG used for the round-trip test.
const TEST_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

/**
 * Real end-to-end check: upload a file to the configured folder, download it
 * back, compare bytes, then delete it. The result is stored and shown on the
 * settings page. Integration should only be considered working when this passes.
 */
export const POST = handleApi(async () => {
  const { profile } = await requirePermission('manage_integrations');
  const steps: string[] = [];
  let ok = false;
  let message = '';
  let fileId: string | null = null;
  let webViewLink: string | null = null;

  try {
    const { drive, settings } = await getDrive();
    steps.push(`Authorized as ${settings.connected_email ?? 'connected account'}`);
    const up = await uploadToDrive(drive, {
      folderId: settings.folder_id!,
      name: `posterflow-connection-test-${Date.now()}.png`,
      mimeType: 'image/png',
      data: TEST_PNG,
      description: 'Temporary PosterFlow connection test – safe to delete.',
    });
    fileId = up.id;
    webViewLink = up.webViewLink;
    steps.push(`Uploaded test file (id ${up.id})`);
    const back = await downloadFromDrive(drive, up.id);
    if (!back.equals(TEST_PNG)) throw new Error('Downloaded bytes do not match the uploaded file.');
    steps.push(`Retrieved ${back.length} bytes – content matches`);
    await deleteFromDrive(drive, up.id);
    steps.push('Deleted test file');
    ok = true;
    message = `Upload and retrieval succeeded in "${settings.folder_name ?? settings.folder_id}".`;
  } catch (e) {
    message = driveErrorMessage(e);
  }

  await createAdminClient()
    .from('drive_settings')
    .update({ last_test_at: new Date().toISOString(), last_test_ok: ok, last_test_message: message })
    .eq('id', 1);
  await logActivity({ actorId: profile.id, action: ok ? 'drive.test_passed' : 'drive.test_failed', entityType: 'settings', details: { message } });

  return NextResponse.json({ ok, message, steps, fileId, webViewLink }, { status: ok ? 200 : 502 });
});
