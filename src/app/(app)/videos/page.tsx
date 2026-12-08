import { Suspense } from 'react';
import Link from 'next/link';
import { Clapperboard, LayoutGrid, List, UploadCloud } from 'lucide-react';
import { redirect } from 'next/navigation';
import { getAccess } from '@/lib/access';
import { isAdminRole } from '@/lib/types';
import { getTeam, parseFilters } from '@/lib/data';
import { getCurrentVideoVerdicts, getVideoCampaigns, getVideosPage } from '@/lib/videos';
import { Pager } from '@/components/Pager';
import { FilterBar } from '@/components/FilterBar';
import { VideoCard, VideoGrid, VideoRow } from '@/components/VideoCard';
import { MigrationNotice } from '@/components/MigrationNotice';
import { EmptyState, PageHeader, cx } from '@/components/ui';

export const metadata = { title: 'Video Gallery' };

type SP = Record<string, string | string[] | undefined>;

export default async function VideoGalleryPage({ searchParams }: { searchParams: Promise<SP> }) {
  const access = await getAccess();
  if (!access) redirect('/login');
  const { profile, perms } = access;
  const sp = await searchParams;
  const filters = { ...parseFilters(sp), campaign: typeof sp.campaign === 'string' ? sp.campaign : undefined };
  const view = sp.view === 'list' ? 'list' : 'grid';
  const canUpload = perms.has('upload_videos');

  const page = Math.max(1, Number(typeof sp.page === 'string' ? sp.page : 1) || 1);
  const PAGE = 24;
  const [{ ready, videos, total }, team, campaigns] = await Promise.all([getVideosPage(filters, page, PAGE), getTeam(), getVideoCampaigns().catch(() => [])]);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  if (ready && page > pages) redirect(`/videos?${new URLSearchParams(Object.entries(sp).filter(([k, v]) => k !== 'page' && typeof v === 'string') as [string, string][]).toString()}`);
  const verdicts = ready ? await getCurrentVideoVerdicts(videos) : new Map();

  const viewHref = (v: 'grid' | 'list') => {
    const p = new URLSearchParams();
    for (const [k, val] of Object.entries(sp)) if (typeof val === 'string' && k !== 'view' && k !== 'page') p.set(k, val);
    if (v === 'list') p.set('view', 'list');
    const s = p.toString();
    return `/videos${s ? `?${s}` : ''}`;
  };

  return (
    <>
      <PageHeader
        title="Video Gallery"
        description={ready ? `${total} video${total === 1 ? '' : 's'}` : 'Upload, review and approve social media videos.'}
        actions={
          <>
            <div className="inline-flex rounded-lg border border-gray-300 bg-white p-0.5" role="group" aria-label="View">
              <Link href={viewHref('grid')} className={cx('rounded-md p-1.5', view === 'grid' ? 'bg-gray-900 text-white' : 'text-gray-500 hover:text-gray-900')} aria-label="Grid view" aria-current={view === 'grid'}>
                <LayoutGrid className="h-4 w-4" />
              </Link>
              <Link href={viewHref('list')} className={cx('rounded-md p-1.5', view === 'list' ? 'bg-gray-900 text-white' : 'text-gray-500 hover:text-gray-900')} aria-label="List view" aria-current={view === 'list'}>
                <List className="h-4 w-4" />
              </Link>
            </div>
            {canUpload && (
              <Link href="/videos/upload" className="btn-primary">
                <UploadCloud className="h-4 w-4" /> Upload videos
              </Link>
            )}
          </>
        }
      />

      {!ready ? (
        <MigrationNotice isAdmin={isAdminRole(profile.role)} />
      ) : (
        <>
          <Suspense>
            <FilterBar team={team} campaigns={campaigns} />
          </Suspense>
          {videos.length === 0 ? (
            <EmptyState icon={<Clapperboard className="h-10 w-10" />} title={Object.values(filters).some(Boolean) ? 'No videos match these filters' : 'No videos yet'}>
              {canUpload ? (
                <>
                  <Link href="/videos/upload" className="font-medium underline">Upload the first video</Link> to start the review process.
                </>
              ) : (
                'Videos uploaded by designers will appear here.'
              )}
            </EmptyState>
          ) : view === 'list' ? (
            <ul className="card divide-y divide-gray-100">
              {videos.map((v) => (
                <VideoRow key={v.id} video={v} verdicts={verdicts.get(v.id)} />
              ))}
            </ul>
          ) : (
            <VideoGrid>
              {videos.map((v) => (
                <VideoCard key={v.id} video={v} verdicts={verdicts.get(v.id)} />
              ))}
            </VideoGrid>
          )}
          <Pager basePath="/videos" params={sp} page={page} pages={pages} total={total} noun="videos" />
        </>
      )}
    </>
  );
}
