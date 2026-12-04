import { redirect } from 'next/navigation';
import { getAccess } from '@/lib/access';
import { archiveCandidates, driveStorage, listBackups, ARCHIVE_AFTER_DAYS, KEEP_BACKUPS } from '@/lib/drive-backup';
import { cleanStreak, recentRuns } from '@/lib/maintenance';
import { driveErrorMessage } from '@/lib/drive';
import { BackupsClient } from './BackupsClient';

export const metadata = { title: 'Backups & Drive · Admin Settings' };
export const maxDuration = 60;

export default async function BackupsPage() {
  const access = await getAccess();
  if (!access) redirect('/login');
  if (!access.perms.has('manage_settings')) redirect('/admin');

  const [runs, storage, backups, candidates] = await Promise.all([
    recentRuns(60),
    driveStorage().catch((e) => ({ error: driveErrorMessage(e) })),
    listBackups(10).catch((e) => ({ error: driveErrorMessage(e) })),
    archiveCandidates().catch(() => null),
  ]);

  return (
    <BackupsClient
      runs={runs}
      streak={cleanStreak(runs)}
      storage={storage}
      backups={backups}
      candidates={candidates}
      cronConfigured={!!process.env.CRON_SECRET}
      keep={KEEP_BACKUPS}
      archiveDays={ARCHIVE_AFTER_DAYS}
    />
  );
}
