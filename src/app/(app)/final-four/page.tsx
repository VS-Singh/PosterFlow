import Link from 'next/link';
import { Trophy, Plus, MinusCircle, Clapperboard } from 'lucide-react';
import { getCurrentVideoVerdicts, getVideos } from '@/lib/videos';
import { VideoCard, VideoGrid } from '@/components/VideoCard';
import { MigrationNotice } from '@/components/MigrationNotice';
import { redirect } from 'next/navigation';
import { getAccess } from '@/lib/access';
import { createClient } from '@/lib/supabase/server';
import { getCurrentVerdicts, getPosters } from '@/lib/data';
import { PosterCard, PosterGrid } from '@/components/PosterCard';
import { ActionButton } from '@/components/ActionButton';
import { EmptyState, PageHeader } from '@/components/ui';
import type { PosterOverview, VideoOverview } from '@/lib/types';

export const metadata = { title: 'Final Four' };

export default async function FinalFourPage() {
  const access = await getAccess();
  if (!access) redirect('/login');
  // Final Four selection is part of approval: shown to members with "Approve content".
  const isAdmin = access.perms.has('approve_content');
  const db = await createClient();
  const { data: batch } = await db.from('publishing_batches').select('*').eq('status', 'open').maybeSingle();

  let selected: PosterOverview[] = [];
  if (batch) {
    const { data: recs } = await db.from('publishing_records').select('poster_id').eq('batch_id', batch.id).order('selected_at');
    const ids = (recs ?? []).map((r) => r.poster_id);
    if (ids.length) {
      const { data } = await db.from('poster_overview').select('*').in('id', ids);
      selected = ids.map((id) => (data ?? []).find((p) => p.id === id)).filter(Boolean) as PosterOverview[];
    }
  }
  const eligible = await getPosters({ status: 'manager_approved' });
  const verdicts = await getCurrentVerdicts([...selected, ...eligible]);
  const full = selected.length >= 4;

  // ---- Videos (separate slots in the same batch) ----
  let selectedVideos: VideoOverview[] = [];
  const { ready: videosReady, videos: eligibleVideos } = await getVideos({ status: 'manager_approved' });
  if (videosReady && batch) {
    const { data: vrecs } = await db.from('video_publishing_records').select('video_id').eq('batch_id', batch.id).order('selected_at');
    const vids = (vrecs ?? []).map((r) => r.video_id);
    if (vids.length) {
      const { data } = await db.from('video_overview').select('*').in('id', vids);
      selectedVideos = vids.map((id) => (data ?? []).find((v) => v.id === id)).filter(Boolean) as VideoOverview[];
    }
  }
  const videoVerdicts = videosReady ? await getCurrentVideoVerdicts([...selectedVideos, ...eligibleVideos]) : new Map();
  const videosFull = selectedVideos.length >= 4;

  return (
    <>
      <PageHeader
        title="Final Four"
        description={
          batch
            ? `${batch.name} · ${selected.length} of 4 selected. Only manager-approved posters can be selected.`
            : 'No open publishing batch. Selecting a poster starts a new batch.'
        }
        actions={selected.length > 0 && <Link href="/publishing" className="btn-primary">Go to publishing</Link>}
      />

      <div className="mb-10 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => {
          const p = selected[i];
          return p ? (
            <PosterCard
              key={p.id}
              poster={p}
              verdicts={verdicts.get(p.id)}
              footer={
                isAdmin && (
                  <div className="pt-2">
                    <ActionButton
                      url={`/api/posters/${p.id}/decision`}
                      body={{ action: 'unselect_final_four' }}
                      className="btn-ghost text-xs"
                      successMessage={`“${p.title}” removed from the Final Four.`}
                      confirm={{
                        title: 'Remove from the Final Four?',
                        message: <>“{p.title}” will leave the publishing queue and go back to Manager Approved. You can select it again later.</>,
                        confirmLabel: 'Remove',
                      }}
                    >
                      <MinusCircle className="h-3.5 w-3.5" /> Remove
                    </ActionButton>
                  </div>
                )
              }
            />
          ) : (
            <div key={i} className="flex aspect-[4/5] flex-col items-center justify-center rounded-2xl border-2 border-dashed border-gray-200 bg-white text-gray-400">
              <Trophy className="mb-2 h-8 w-8" />
              <span className="text-sm font-medium">Slot {i + 1}</span>
              <span className="text-xs">Empty</span>
            </div>
          );
        })}
      </div>

      <h2 className="mb-1 text-base font-semibold">Approved & eligible <span className="text-gray-400">({eligible.length})</span></h2>
      <p className="mb-4 text-sm text-gray-500">These posters have Final Approval and can be added to the Final Four.</p>
      {eligible.length === 0 ? (
        <EmptyState icon={<Trophy className="h-10 w-10" />} title="No approved posters waiting">
          Give posters Final Approval from their detail page and they will appear here.
        </EmptyState>
      ) : (
        <PosterGrid>
          {eligible.map((p) => (
            <PosterCard
              key={p.id}
              poster={p}
              verdicts={verdicts.get(p.id)}
              footer={
                isAdmin && (
                  <div className="pt-2">
                    <ActionButton
                      url={`/api/posters/${p.id}/decision`}
                      body={{ action: 'select_final_four' }}
                      className="btn-primary text-xs"
                      disabled={full}
                      title={full ? 'The Final Four is full' : undefined}
                    >
                      <Plus className="h-3.5 w-3.5" /> Select
                    </ActionButton>
                  </div>
                )
              }
            />
          ))}
        </PosterGrid>
      )}

      {/* ---------------- Videos ---------------- */}
      <div className="mt-12 border-t border-gray-200 pt-8">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <Clapperboard className="h-5 w-5" /> Final Four videos
        </h2>
        <p className="mb-4 text-sm text-gray-500">
          Videos have their own four slots in the same publishing batch. Only manager-approved videos can be selected.
        </p>
        {!videosReady ? (
          <MigrationNotice isAdmin={isAdmin} />
        ) : (
          <>
            <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[0, 1, 2, 3].map((i) => {
                const v = selectedVideos[i];
                return v ? (
                  <VideoCard
                    key={v.id}
                    video={v}
                    verdicts={videoVerdicts.get(v.id)}
                    footer={
                      isAdmin && (
                        <div className="pt-2">
                          <ActionButton
                            url={`/api/videos/${v.id}/decision`}
                            body={{ action: 'unselect_final_four' }}
                            className="btn-ghost text-xs"
                            successMessage={`“${v.title}” removed from the Final Four.`}
                            confirm={{
                              title: 'Remove from the Final Four?',
                              message: <>“{v.title}” will leave the publishing queue and go back to Manager Approved. You can select it again later.</>,
                              confirmLabel: 'Remove',
                            }}
                          >
                            <MinusCircle className="h-3.5 w-3.5" /> Remove
                          </ActionButton>
                        </div>
                      )
                    }
                  />
                ) : (
                  <div key={i} className="flex aspect-video flex-col items-center justify-center rounded-2xl border-2 border-dashed border-gray-200 bg-white text-gray-400">
                    <Clapperboard className="mb-2 h-7 w-7" />
                    <span className="text-sm font-medium">Video slot {i + 1}</span>
                  </div>
                );
              })}
            </div>
            <h3 className="mb-3 text-base font-semibold">Approved videos <span className="text-gray-400">({eligibleVideos.length})</span></h3>
            {eligibleVideos.length === 0 ? (
              <EmptyState icon={<Clapperboard className="h-10 w-10" />} title="No approved videos waiting">
                Give videos Final Approval from their detail page and they will appear here.
              </EmptyState>
            ) : (
              <VideoGrid>
                {eligibleVideos.map((v) => (
                  <VideoCard
                    key={v.id}
                    video={v}
                    verdicts={videoVerdicts.get(v.id)}
                    footer={
                      isAdmin && (
                        <div className="pt-2">
                          <ActionButton
                            url={`/api/videos/${v.id}/decision`}
                            body={{ action: 'select_final_four' }}
                            className="btn-primary text-xs"
                            disabled={videosFull}
                            title={videosFull ? 'All four video slots are used' : undefined}
                          >
                            <Plus className="h-3.5 w-3.5" /> Select
                          </ActionButton>
                        </div>
                      )
                    }
                  />
                ))}
              </VideoGrid>
            )}
          </>
        )}
      </div>
    </>
  );
}
