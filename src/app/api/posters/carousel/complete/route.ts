import { NextResponse } from 'next/server';
import { handleApi, ApiError } from '@/lib/auth';
import { requirePermission } from '@/lib/access';
import { createAdminClient } from '@/lib/supabase/server';
import { getDrive, classifyDriveError } from '@/lib/drive';
import { completeCarouselPost } from '@/lib/poster-upload';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * Chunked carousel, step 2 of 2: after every slide has uploaded, create ONE post
 * from them, in slide order. Body: { groupId, width?, height? }.
 */
export const POST = handleApi(async (req: Request) => {
  const { profile } = await requirePermission('upload_posters');
  const body = await req.json().catch(() => ({}));
  const groupId = typeof body.groupId === 'string' ? body.groupId : '';
  if (!/^[0-9a-f-]{36}$/i.test(groupId)) throw new ApiError(400, 'Missing carousel reference. Please upload the carousel again.');

  const db = createAdminClient();
  const { data: rows, error } = await db
    .from('video_upload_sessions')
    .select('*')
    .eq('user_id', profile.id)
    .contains('metadata', { group: groupId });
  if (error) throw new Error(error.message);
  if (!rows?.length) throw new ApiError(404, 'This carousel upload was not found, or it has expired. Please upload it again.');

  const expected = Number(rows[0].metadata?.count);
  const slideNumbers = rows.map((r) => Number(r.metadata?.slide)).sort((a, b) => a - b);
  const complete = expected === rows.length && slideNumbers.every((n, i) => n === i + 1);
  if (!complete) throw new ApiError(409, `Only ${rows.length} of ${expected} slides arrived. Please upload the carousel again.`);

  try {
    const { drive } = await getDrive({ requireFolder: false });
    const result = await completeCarouselPost(profile, rows, drive, body);
    return NextResponse.json(result, { status: 201 });
  } catch (e) {
    if (e instanceof ApiError) throw e;
    const { status, message } = classifyDriveError(e);
    throw new ApiError(status, message);
  }
});
