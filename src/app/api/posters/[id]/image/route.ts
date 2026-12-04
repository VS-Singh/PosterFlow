import { NextResponse, type NextRequest } from 'next/server';
import { requireApiProfile, handleApi, ApiError } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/server';
import { fetchDriveMedia, classifyDriveError } from '@/lib/drive';
import { demoPosterSvg } from '@/lib/demo-image';

export const runtime = 'nodejs';
export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };

/**
 * Streams a poster image to signed-in team members.
 * Drive files stay private; the server fetches them with the stored OAuth credentials.
 * The body is STREAMED (not buffered) so large posters also work on hosts with
 * response-size limits for buffered responses (e.g. Vercel's 4.5 MB).
 * ?v=<versionId> selects a specific version (default: current).
 */
export const GET = handleApi(async (req: NextRequest, { params }: Ctx) => {
  const { id } = await params;
  await requireApiProfile();
  const db = createAdminClient();

  const { data: poster } = await db.from('posters').select('id,title,campaign,current_version').eq('id', id).maybeSingle();
  if (!poster) throw new ApiError(404, 'Poster not found.');

  const versionId = req.nextUrl.searchParams.get('v');
  let q = db.from('poster_versions').select('*').eq('poster_id', id);
  q = versionId ? q.eq('id', versionId) : q.eq('version_number', poster.current_version);
  const { data: version } = await q.maybeSingle();
  if (!version) throw new ApiError(404, 'Poster version not found.');

  // Carousel: ?slide=N returns that slide's original file (slide 1 = the version's file).
  const slideParam = req.nextUrl.searchParams.get('slide');
  let fileId = version.drive_file_id as string | null;
  let mime = version.mime_type as string;
  let etagKey = version.id as string;
  if (slideParam) {
    const n = Number(slideParam);
    if (!Number.isInteger(n) || n < 1 || n > 10) throw new ApiError(400, 'Slide number must be between 1 and 10.');
    const { data: slide } = await db.from('poster_slides').select('drive_file_id,mime_type').eq('version_id', version.id).eq('slide_number', n).maybeSingle();
    if (!slide) throw new ApiError(404, `Slide ${n} does not exist for this post.`);
    fileId = slide.drive_file_id;
    mime = slide.mime_type;
    etagKey = `${version.id}-s${n}`;
  }

  const headers: Record<string, string> = {
    'Cache-Control': 'private, max-age=86400, immutable',
    ETag: `"${etagKey}"`,
    'X-Content-Type-Options': 'nosniff',
  };
  if (req.headers.get('if-none-match') === headers.ETag) return new NextResponse(null, { status: 304, headers });

  if (version.demo_seed) {
    return new NextResponse(demoPosterSvg(version.demo_seed, poster.title, poster.campaign || 'PosterFlow'), {
      headers: { ...headers, 'Content-Type': 'image/svg+xml', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" },
    });
  }

  if (!fileId) throw new ApiError(404, 'This post has no image.');
  let upstream: Response;
  try {
    upstream = await fetchDriveMedia(fileId);
  } catch (e) {
    const { status, message } = classifyDriveError(e);
    throw new ApiError(status, `Could not load the image from Google Drive: ${message}`);
  }
  // Skip Content-Length if Drive compressed the body (fetch decompresses it).
  const len = upstream.headers.get('content-encoding') ? null : upstream.headers.get('content-length');
  if (len) headers['Content-Length'] = len;
  return new NextResponse(upstream.body, { headers: { ...headers, 'Content-Type': mime } });
});
