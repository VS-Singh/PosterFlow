import { NextResponse, type NextRequest } from 'next/server';
import { requireApiProfile, handleApi, ApiError } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/server';
import { fetchDriveMedia, classifyDriveError, attachmentDisposition, downloadFileName } from '@/lib/drive';
import { logActivity } from '@/lib/workflow';

export const runtime = 'nodejs';
export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };

/**
 * Downloads the ORIGINAL poster file from Google Drive (byte-for-byte, original
 * resolution and extension). Any signed-in active team member may download,
 * matching who can view posters. ?v=<versionId> picks a version; default = current.
 * The file is streamed, so size is not limited by buffered-response caps.
 */
export const GET = handleApi(async (req: NextRequest, { params }: Ctx) => {
  const { id } = await params;
  const profile = await requireApiProfile();
  const db = createAdminClient();

  const { data: poster } = await db.from('posters').select('id,code,title,current_version').eq('id', id).maybeSingle();
  if (!poster) throw new ApiError(404, 'Poster not found.');

  const versionId = req.nextUrl.searchParams.get('v');
  let q = db.from('poster_versions').select('*').eq('poster_id', id);
  q = versionId ? q.eq('id', versionId) : q.eq('version_number', poster.current_version);
  const { data: version } = await q.maybeSingle();
  if (!version) throw new ApiError(404, 'That poster version does not exist.');
  if (!version.drive_file_id) {
    throw new ApiError(404, 'This is demo artwork with no original file in Google Drive, so there is nothing to download.');
  }

  // Carousel: ?slide=N downloads that slide's original file, named with its slide number.
  const slideParam = req.nextUrl.searchParams.get('slide');
  let fileId = version.drive_file_id as string;
  let mime = version.mime_type as string;
  let fileName = version.file_name as string;
  let slideNo: number | null = null;
  if (slideParam) {
    const n = Number(slideParam);
    if (!Number.isInteger(n) || n < 1 || n > 10) throw new ApiError(400, 'Slide number must be between 1 and 10.');
    const { data: slide } = await db.from('poster_slides').select('drive_file_id,mime_type,file_name').eq('version_id', version.id).eq('slide_number', n).maybeSingle();
    if (!slide) throw new ApiError(404, `Slide ${n} does not exist for this post.`);
    fileId = slide.drive_file_id;
    mime = slide.mime_type;
    fileName = slide.file_name;
    slideNo = n;
  }

  let upstream: Response;
  try {
    upstream = await fetchDriveMedia(fileId);
  } catch (e) {
    const { status, message } = classifyDriveError(e);
    throw new ApiError(status, message);
  }

  const base = downloadFileName(poster.title, poster.code, version.version_number, fileName, mime);
  const filename = slideNo ? base.replace(/_v(\d+)\./, `_v$1_slide${String(slideNo).padStart(2, '0')}.`) : base;
  // "Download all slides" fetches every slide with bulk=1: record it once (on slide 1), not per slide.
  const bulk = req.nextUrl.searchParams.get('bulk') === '1';
  if (!bulk || slideNo === 1) {
    await logActivity({
      actorId: profile.id,
      action: 'poster.downloaded',
      entityType: 'poster_version',
      entityId: version.id,
      posterId: poster.id,
      details: bulk ? { version: version.version_number, all_slides: true } : { version: version.version_number, slide: slideNo },
    });
  }

  const headers = new Headers({
    'Content-Type': mime,
    'Content-Disposition': attachmentDisposition(filename),
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  // Skip Content-Length if Drive compressed the body (fetch decompresses it).
  const len = upstream.headers.get('content-encoding') ? null : upstream.headers.get('content-length');
  if (len) headers.set('Content-Length', len);
  return new NextResponse(upstream.body, { headers });
});
