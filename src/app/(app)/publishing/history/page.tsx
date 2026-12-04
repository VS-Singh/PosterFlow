import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Share2 } from 'lucide-react';
import { getAccess } from '@/lib/access';
import { createAdminClient } from '@/lib/supabase/server';
import { EmptyState, PageHeader, cx } from '@/components/ui';
import { HistoryList, type HistoryItem } from './HistoryList';

export const metadata = { title: 'Social Publishing History' };

const STATUSES = [
  { key: '', label: 'All' },
  { key: 'draft', label: 'Draft' },
  { key: 'publishing', label: 'Publishing' },
  { key: 'published', label: 'Published' },
  { key: 'failed', label: 'Failed' },
];
const PLATFORMS = [
  { key: '', label: 'Both platforms' },
  { key: 'facebook', label: 'Facebook' },
  { key: 'instagram', label: 'Instagram' },
];

export default async function SocialHistoryPage({ searchParams }: { searchParams: Promise<{ status?: string; platform?: string; n?: string }> }) {
  const access = await getAccess();
  if (!access) redirect('/login');
  const sp = await searchParams;
  const status = STATUSES.find((s) => s.key === sp.status)?.key ?? '';
  const platform = PLATFORMS.find((p) => p.key === sp.platform)?.key ?? '';
  const limit = Math.min(500, Math.max(50, Number(sp.n) || 50));

  const db = createAdminClient();
  let q = db.from('social_publications').select('*').order('created_at', { ascending: false }).limit(limit);
  if (status) q = q.eq('status', status);
  if (platform) q = q.eq('platform', platform);
  const [{ data, error }, { data: people }] = await Promise.all([q, db.from('profiles').select('id,full_name')]);
  const names = new Map((people ?? []).map((p) => [p.id as string, p.full_name as string]));

  const link = (o: Record<string, string>) => {
    const p = new URLSearchParams(Object.entries({ status, platform, ...o }).filter(([, v]) => v));
    return `?${p.toString()}`;
  };

  const items: HistoryItem[] = ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: r.id as string,
    assetType: r.asset_type as 'poster' | 'video',
    assetId: (r.poster_id ?? r.video_id) as string | null,
    assetTitle: (r.asset_title as string) ?? '',
    assetCode: (r.asset_code as string) ?? '',
    versionNumber: (r.version_number as number) ?? null,
    platform: r.platform as 'facebook' | 'instagram',
    status: r.status as HistoryItem['status'],
    mediaKind: r.media_kind as string,
    mediaCount: (r.media_count as number) ?? 1,
    caption: (r.caption as string) ?? '',
    externalId: (r.external_id as string) ?? null,
    externalUrl: (r.external_url as string) ?? null,
    error: (r.error as string) ?? null,
    attempts: (r.attempts as number) ?? 0,
    createdBy: names.get(r.created_by as string) ?? null,
    createdAt: r.created_at as string,
    publishedAt: (r.published_at as string) ?? null,
    updatedAt: (r.updated_at as string) ?? (r.created_at as string),
  }));

  return (
    <>
      <PageHeader title="Social publishing history" description="Every post PosterFlow sent to Facebook and Instagram, with its result." />
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2">
          {STATUSES.map((s) => (
            <Link key={s.key} href={link({ status: s.key })} className={cx('rounded-full px-3 py-1 text-sm ring-1', s.key === status ? 'bg-navy-900 text-white ring-navy-900' : 'bg-white text-slate-600 ring-slate-200 hover:text-navy-950')}>
              {s.label}
            </Link>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {PLATFORMS.map((p) => (
            <Link key={p.key} href={link({ platform: p.key })} className={cx('rounded-full px-3 py-1 text-sm ring-1', p.key === platform ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-600 ring-slate-200 hover:text-navy-950')}>
              {p.label}
            </Link>
          ))}
        </div>
      </div>

      {error ? (
        <EmptyState icon={<Share2 className="h-6 w-6" />} title="Social publishing isn’t set up yet">
          An admin needs to run database migrations 0004 and 0005 in Supabase.
        </EmptyState>
      ) : items.length === 0 ? (
        <EmptyState icon={<Share2 className="h-6 w-6" />} title={status || platform ? 'Nothing matches these filters' : 'Nothing published yet'}>
          Open an approved poster or video and use “Publish to social media”.
        </EmptyState>
      ) : (
        <HistoryList items={items} canFacebook={access.perms.has('publish_facebook')} canInstagram={access.perms.has('publish_instagram')} />
      )}
      {items.length >= limit && limit < 500 && (
        <div className="mt-4 text-center">
          <Link href={link({ n: String(limit + 50) })} className="btn-secondary" scroll={false}>Show more</Link>
        </div>
      )}
    </>
  );
}
