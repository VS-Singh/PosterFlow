import { NextResponse } from 'next/server';
import { handleApi } from '@/lib/auth';
import { requirePermission } from '@/lib/access';
import { deleteContent } from '@/lib/content-delete';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };

/** Delete a video (see lib/content-delete for the rules). */
export const DELETE = handleApi(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { profile } = await requirePermission('delete_content');
  return NextResponse.json({ ok: true, ...(await deleteContent(profile, 'video', id)) });
});
