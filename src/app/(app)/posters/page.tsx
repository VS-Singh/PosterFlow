import { Suspense } from 'react';
import Link from 'next/link';
import { Images, UploadCloud } from 'lucide-react';
import { requireProfile } from '@/lib/auth';
import { getCurrentVerdicts, getPosters, getTeam, parseFilters } from '@/lib/data';
import { FilterBar } from '@/components/FilterBar';
import { PosterCard, PosterGrid } from '@/components/PosterCard';
import { EmptyState, PageHeader } from '@/components/ui';

export const metadata = { title: 'Poster Gallery' };

export default async function GalleryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const profile = await requireProfile();
  const filters = parseFilters(await searchParams);
  const [posters, team] = await Promise.all([getPosters(filters), getTeam()]);
  const verdicts = await getCurrentVerdicts(posters);

  return (
    <>
      <PageHeader
        title="Poster Gallery"
        description={`${posters.length} poster${posters.length === 1 ? '' : 's'}${filters.status === 'pending' ? ' waiting for review' : ''}`}
        actions={
          (profile.role === 'designer' || profile.role === 'admin') && (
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
    </>
  );
}
