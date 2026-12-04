import { NextResponse, type NextRequest } from 'next/server';
import { requireApiProfile, handleApi, ApiError } from '@/lib/auth';
import { listContent, type ContentFilters } from '@/lib/content';
import { GROUP_ORDER } from '@/lib/content-status';

export const runtime = 'nodejs';
export const maxDuration = 60;

const GROUPS = ['all', ...GROUP_ORDER];

/** GET /api/content?group=&type=&q=&from=&to=&designer=&page= → one page of the dashboard board. */
export const GET = handleApi(async (req: NextRequest) => {
  await requireApiProfile();
  const sp = req.nextUrl.searchParams;
  const pick = (k: string) => (sp.get(k) ?? '').slice(0, 200);
  const group = pick('group');
  const type = pick('type');
  const filters: ContentFilters = {
    group: (GROUPS.includes(group) ? group : 'all') as ContentFilters['group'],
    type: (['posters', 'videos'].includes(type) ? type : 'all') as ContentFilters['type'],
    q: pick('q'),
    from: /^\d{4}-\d{2}-\d{2}$/.test(pick('from')) ? pick('from') : '',
    to: /^\d{4}-\d{2}-\d{2}$/.test(pick('to')) ? pick('to') : '',
    designer: /^[0-9a-f-]{36}$/i.test(pick('designer')) ? pick('designer') : '',
  };
  const page = Math.max(1, Math.min(10000, Number(sp.get('page')) || 1));
  if (!Number.isInteger(page)) throw new ApiError(400, 'Invalid page.');
  return NextResponse.json(await listContent(filters, page));
});
