import { Images } from 'lucide-react';
import { requirePagePermission } from '@/lib/access';
import { getCurrentVerdicts, getPosters, getUploadsToday } from '@/lib/data';
import { getDriveSettings } from '@/lib/drive';
import { createClient } from '@/lib/supabase/server';
import { PosterCard, PosterGrid } from '@/components/PosterCard';
import { Alert, EmptyState, PageHeader } from '@/components/ui';
import { STATUS_LABELS, type PosterStatus } from '@/lib/types';
import { UploadZone } from './UploadZone';
import { CarouselUpload } from './CarouselUpload';

export const metadata = { title: 'Upload Posters' };

const LIMIT = Number(process.env.DAILY_UPLOAD_LIMIT || 10);

export default async function UploadPage() {
  const { profile } = await requirePagePermission('upload_posters');
  const [used, settings, mine] = await Promise.all([
    getUploadsToday(profile.id),
    getDriveSettings().catch(() => null),
    getPosters({ mine: true }, profile.id),
  ]);
  const verdicts = await getCurrentVerdicts(mine);
  const driveReady = Boolean(settings?.refresh_token_encrypted && settings.folder_id);

  const db = await createClient();
  const { data: camp } = await db.from('posters').select('campaign').neq('campaign', '').order('created_at', { ascending: false }).limit(200);
  const campaigns = [...new Set((camp ?? []).map((c) => c.campaign as string))].slice(0, 30);

  const counts = mine.reduce<Partial<Record<PosterStatus, number>>>((acc, p) => ({ ...acc, [p.status]: (acc[p.status] ?? 0) + 1 }), {});
  const needsWork = mine.filter((p) => p.status === 'changes_required');

  return (
    <>
      <PageHeader
        title="Upload Posters"
        description={`Upload up to ${LIMIT} new posters per day. Files are saved straight to the team’s Google Drive folder.`}
      />
      <UploadZone remaining={Math.max(LIMIT - used, 0)} limit={LIMIT} driveReady={driveReady} campaigns={campaigns} />

      <section className="mt-10" aria-labelledby="carousel-heading">
        <h2 id="carousel-heading" className="mb-1 text-base font-semibold text-navy-950">Carousel post</h2>
        <p className="mb-4 text-sm text-slate-500">Upload several slides as one post. Each carousel counts as one post toward your daily limit.</p>
        {driveReady ? (
          <CarouselUpload remaining={Math.max(LIMIT - used, 0)} campaigns={campaigns} />
        ) : (
          <Alert tone="warning">Carousel uploads are paused until Google Drive is connected and set up.</Alert>
        )}
      </section>

      <section className="mt-10">
        <h2 className="mb-1 text-base font-semibold">My posters</h2>
        <p className="mb-4 flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-500">
          {(Object.keys(counts) as PosterStatus[]).map((s) => (
            <span key={s}>
              {STATUS_LABELS[s]}: <strong className="text-gray-900">{counts[s]}</strong>
            </span>
          ))}
        </p>
        {needsWork.length > 0 && (
          <div className="mb-6">
            <h3 className="mb-3 text-sm font-semibold text-orange-700">Needs your revision ({needsWork.length})</h3>
            <PosterGrid>
              {needsWork.map((p) => (
                <PosterCard key={p.id} poster={p} verdicts={verdicts.get(p.id)} />
              ))}
            </PosterGrid>
          </div>
        )}
        {mine.length ? (
          <PosterGrid>
            {mine.map((p) => (
              <PosterCard key={p.id} poster={p} verdicts={verdicts.get(p.id)} />
            ))}
          </PosterGrid>
        ) : (
          <EmptyState icon={<Images className="h-10 w-10" />} title="You haven’t uploaded any posters yet">
            Drop your first posters above to start the review process.
          </EmptyState>
        )}
      </section>
    </>
  );
}
