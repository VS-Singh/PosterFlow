import { Suspense } from 'react';
import Link from 'next/link';
import { Images, UploadCloud } from 'lucide-react';
import { redirect } from 'next/navigation';
import { getAccess } from '@/lib/access';
import { GALLERY_PAGE_SIZE, getCurrentVerdicts, getPostersPage, getTeam, parseFilters } from '@/lib/data';
import { Pager } from '@/components/Pager';
import { FilterBar } from '@/components/FilterBar';
import { PosterCard, PosterGrid } from '@/components/PosterCard';
import { EmptyState, PageHeader } from '@/components/ui';

export const metadata = { title: 'Poster Gallery' };

export default async function GalleryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await getAccess();
  if (!access) redirect('/login');
  const sp = await searchParams;
  const filters = parseFilters(sp);
  const page = Math.max(1, Number(typeof sp.page === 'string' ? sp.page : 1) || 1);
  const [{ posters, total }, team] = await Promise.all([getPostersPage(filters, page), getTeam()]);
  const pages = Math.max(1, Math.ceil(total / GALLERY_PAGE_SIZE));
  if (page > pages) redirect(`/posters?${new URLSearchParams(Object.entries(sp).filter(([k, v]) => k !== 'page' && typeof v === 'string') as [string, string][]).toString()}`);
  const verdicts = await getCurrentVerdicts(posters);

  return (
    <>
      <PageHeader
        title="Poster Gallery"
        description={`${total} poster${total === 1 ? '' : 's'}${filters.status === 'pending' ? ' waiting for review' : ''}`}
        actions={
          access.perms.has('upload_posters') && (
            <Link href="/upload" className="btn-primary">
              <UploadCloud className="h-4 w-4" /> Upload posters
            </Link>
          )
        }
      />
      <Suspense>
        <FilterBar team={team} />
      </Suspense>
      {posters.length === 0 ? (
        <EmptyState icon={<Images className="h-10 w-10" />} title="No posters match these filters">
          Try clearing the filters, or upload new posters.
        </EmptyState>
      ) : (
        <PosterGrid>
          {posters.map((p) => (
            <PosterCard key={p.id} poster={p} verdicts={verdicts.get(p.id)} />
          ))}
        </PosterGrid>
      )}
      <Pager basePath="/posters" params={sp} page={page} pages={pages} total={total} noun="posters" />
    </>
  );
}
