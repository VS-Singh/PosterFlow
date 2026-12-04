import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { requirePagePermission } from '@/lib/access';
import { isAdminRole } from '@/lib/types';
import { getDriveSettings } from '@/lib/drive';
import { createClient } from '@/lib/supabase/server';
import { startOfTodayUtc } from '@/lib/time';
import { VIDEO_DAILY_LIMIT, VIDEO_MAX_BYTES, getVideoCampaigns, videoTablesReady } from '@/lib/videos';
import { MigrationNotice } from '@/components/MigrationNotice';
import { PageHeader } from '@/components/ui';
import { VideoUploadZone } from './VideoUploadZone';

export const metadata = { title: 'Upload Videos' };

export default async function VideoUploadPage() {
  const { profile } = await requirePagePermission('upload_videos');
  const ready = await videoTablesReady();
  const settings = await getDriveSettings().catch(() => null);
  const driveReady = Boolean(settings?.refresh_token_encrypted && settings.folder_id);

  let used = 0;
  let campaigns: string[] = [];
  if (ready) {
    const db = await createClient();
    const { count } = await db
      .from('videos')
      .select('id', { count: 'exact', head: true })
      .eq('designer_id', profile.id)
      .gte('created_at', startOfTodayUtc().toISOString());
    used = count ?? 0;
    campaigns = await getVideoCampaigns();
  }

  return (
    <>
      <Link href="/videos" className="mb-4 inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-900">
        <ArrowLeft className="h-4 w-4" /> Video Gallery
      </Link>
      <PageHeader
        title="Upload Videos"
        description={`Videos are saved in their original quality to the team’s Google Drive (${settings?.folder_name ?? 'destination folder'} / Videos).`}
      />
      {ready ? (
        <VideoUploadZone
          remaining={Math.max(VIDEO_DAILY_LIMIT - used, 0)}
          limit={VIDEO_DAILY_LIMIT}
          maxBytes={VIDEO_MAX_BYTES}
          driveReady={driveReady}
          campaigns={campaigns}
        />
      ) : (
        <MigrationNotice isAdmin={isAdminRole(profile.role)} />
      )}
    </>
  );
}
