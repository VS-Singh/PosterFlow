import { NextResponse } from 'next/server';
import { handleApi } from '@/lib/auth';
import { requirePermission } from '@/lib/access';
import { createOAuthClient, getDriveSettings } from '@/lib/drive';
import { decryptSecret } from '@/lib/crypto';
import { createAdminClient } from '@/lib/supabase/server';
import { logActivity } from '@/lib/workflow';

export const runtime = 'nodejs';

export const POST = handleApi(async () => {
  const { profile } = await requirePermission('manage_integrations');
  const settings = await getDriveSettings();
  if (settings.refresh_token_encrypted) {
    try {
      await createOAuthClient().revokeToken(decryptSecret(settings.refresh_token_encrypted));
    } catch {
      // Token may already be revoked; we still clear it locally.
    }
  }
  await createAdminClient()
    .from('drive_settings')
    .update({
      refresh_token_encrypted: null,
      connected_email: null,
      scope: null,
      connected_at: null,
      last_test_at: null,
      last_test_ok: null,
      last_test_message: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', 1);
  await logActivity({ actorId: profile.id, action: 'drive.disconnected', entityType: 'settings' });
  return NextResponse.json({ ok: true });
});
