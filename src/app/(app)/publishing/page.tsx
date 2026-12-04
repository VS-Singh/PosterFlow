import { Send, ExternalLink, Clapperboard } from 'lucide-react';
import { redirect } from 'next/navigation';
import { getAccess } from '@/lib/access';
import { createClient } from '@/lib/supabase/server';
import { getCurrentVerdicts } from '@/lib/data';
import { getCurrentVideoVerdicts, isMissingRelation } from '@/lib/videos';
import { formatDate } from '@/lib/time';
import { PosterCard, PosterGrid } from '@/components/PosterCard';
import { VideoCard, VideoGrid } from '@/components/VideoCard';
import { MigrationNotice } from '@/components/MigrationNotice';
import { EmptyState, PageHeader } from '@/components/ui';
import type { PosterOverview, VideoOverview } from '@/lib/types';
import { PublishButton } from './PublishButton';

export const metadata = { title: 'Publishing' };

interface RecordRow {
  id: string;
  batch_id: string;
  poster_id: string;
  status: 'queued' | 'published';
  published_at: string | null;
  post_url: string | null;
}

export default async function PublishingPage() {
  const access = await getAccess();
  if (!access) redirect('/login');
  // "Mark as published" needs "Approve content" (same as the API).
  const isAdmin = access.perms.has('approve_content');
  const db = await createClient();

  const [{ data: batches }, { data: records }] = await Promise.all([
    db.from('publishing_batches').select('*').order('created_at', { ascending: false }).limit(24),
    db.from('publishing_records').select('*').order('selected_at'),
  ]);
  const recs = (records ?? []) as RecordRow[];
  const posterIds = [...new Set(recs.map((r) => r.poster_id))];
  const { data: posterRows } = posterIds.length ? await db.from('poster_overview').select('*').in('id', posterIds) : { data: [] };
  const posters = new Map(((posterRows ?? []) as PosterOverview[]).map((p) => [p.id, p]));
  const verdicts = await getCurrentVerdicts([...posters.values()]);

  const queue = recs.filter((r) => r.status === 'queued');
  const publishedCount = recs.filter((r) => r.status === 'published').length;

  // ---- Videos (tolerates the 0002 migration not being applied yet) ----
  const { data: vRecords, error: vErr } = await db.from('video_publishing_records').select('*').order('selected_at');
  const videosReady = !isMissingRelation(vErr);
  const vRecs = ((vRecords ?? []) as (Omit<RecordRow, 'poster_id'> & { video_id: string })[]);
  const videoIds = [...new Set(vRecs.map((r) => r.video_id))];
  const { data: videoRows } = videoIds.length ? await db.from('video_overview').select('*').in('id', videoIds) : { data: [] };
  const videos = new Map(((videoRows ?? []) as VideoOverview[]).map((v) => [v.id, v]));
  const videoVerdicts = videosReady ? await getCurrentVideoVerdicts([...videos.values()]) : new Map();
  const vQueue = vRecs.filter((r) => r.status === 'queued');

  return (
    <>
      <PageHeader
        title="Publishing Dashboard"
        description={`${queue.length} in the publishing queue · ${publishedCount} published in total. Only manager-approved Final Four posters can be published.`}
      />

      <section className="mb-10">
        <h2 className="mb-3 text-base font-semibold">Publishing queue</h2>
        {queue.length === 0 ? (
          <EmptyState icon={<Send className="h-10 w-10" />} title="The queue is empty">
            Posters enter the queue when the manager selects them for the Final Four.
          </EmptyState>
        ) : (
          <PosterGrid>
            {queue.map((r) => {
              const p = posters.get(r.poster_id);
              if (!p) return null;
              return (
                <PosterCard key={r.id} poster={p} verdicts={verdicts.get(p.id)} footer={isAdmin && <div className="pt-2"><PublishButton recordId={r.id} /></div>} />
              );
            })}
          </PosterGrid>
        )}
      </section>

      <section className="mb-10">
        <h2 className="mb-3 flex items-center gap-2 text-base font-semibold"><Clapperboard className="h-4 w-4" /> Video publishing queue</h2>
        {!videosReady ? (
          <MigrationNotice isAdmin={isAdmin} />
        ) : vQueue.length === 0 ? (
          <p className="card px-4 py-6 text-sm text-gray-500">No videos queued. Videos enter the queue when the manager selects them on the Final Four page.</p>
        ) : (
          <VideoGrid>
            {vQueue.map((r) => {
              const v = videos.get(r.video_id);
              if (!v) return null;
              return (
                <VideoCard
                  key={r.id}
                  video={v}
                  verdicts={videoVerdicts.get(v.id)}
                  footer={isAdmin && <div className="pt-2"><PublishButton recordId={r.id} endpoint={`/api/video-publishing/${r.id}`} /></div>}
                />
              );
            })}
          </VideoGrid>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-base font-semibold">Batches</h2>
        <div className="space-y-4">
          {(batches ?? []).map((b) => {
            const items = recs.filter((r) => r.batch_id === b.id);
            const vItems = vRecs.filter((r) => r.batch_id === b.id);
            return (
              <div key={b.id} className="card p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold">{b.name}</p>
                    <p className="text-xs text-gray-500">
                      Created {formatDate(b.created_at)}
                      {b.published_at ? ` · completed ${formatDate(b.published_at)}` : ''}
                    </p>
                  </div>
                  <span className={b.status === 'open' ? 'rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700' : 'rounded-full bg-gray-900 px-2 py-0.5 text-xs font-medium text-white'}>
                    {b.status === 'open' ? `Open · ${items.length}/4 posters${videosReady ? ` · ${vItems.length}/4 videos` : ''}` : 'Published'}
                  </span>
                </div>
                {items.length === 0 && vItems.length > 0 ? null : items.length === 0 ? (
                  <p className="text-sm text-gray-500">No posters selected yet.</p>
                ) : (
                  <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {items.map((r) => {
                      const p = posters.get(r.poster_id);
                      return (
                        <li key={r.id} className="flex items-center gap-3 rounded-lg border border-gray-100 p-2">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={`/api/posters/${r.poster_id}/image`} alt="" className="h-16 w-12 rounded object-cover" loading="lazy" />
                          <div className="min-w-0 text-xs">
                            <a href={`/posters/${r.poster_id}`} className="block truncate text-sm font-medium hover:underline">{p?.title ?? 'Poster'}</a>
                            <p className="text-gray-500">{r.status === 'published' && r.published_at ? `Published ${formatDate(r.published_at)}` : 'Queued'}</p>
                            {r.post_url && (
                              <a href={r.post_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-gray-700 underline">
                                View post <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {vItems.length > 0 && (
                  <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {vItems.map((r) => {
                      const v = videos.get(r.video_id);
                      return (
                        <li key={r.id} className="flex items-center gap-3 rounded-lg border border-gray-100 p-2">
                          <span className="flex h-12 w-16 shrink-0 items-center justify-center rounded bg-gray-900 text-white">
                            <Clapperboard className="h-5 w-5" />
                          </span>
                          <div className="min-w-0 text-xs">
                            <a href={`/videos/${r.video_id}`} className="block truncate text-sm font-medium hover:underline">{v?.title ?? 'Video'}</a>
                            <p className="text-gray-500">{r.status === 'published' && r.published_at ? `Published ${formatDate(r.published_at)}` : 'Queued'}</p>
                            {r.post_url && (
                              <a href={r.post_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-gray-700 underline">
                                View post <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
          {(batches ?? []).length === 0 && <p className="text-sm text-gray-500">No batches yet.</p>}
        </div>
      </section>
    </>
  );
}
