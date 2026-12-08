import { NextResponse, type NextRequest } from 'next/server';
import { requireApiProfile, handleApi, ApiError } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/server';
import { getDrive, getDriveAccessToken, fetchDriveMedia, classifyDriveError } from '@/lib/drive';
import { demoPosterSvg } from '@/lib/demo-image';
import { getThumb, putThumb } from '@/lib/thumb-cache';

export const runtime = 'nodejs';
export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };

/**
 * Small preview for gallery cards (about 480 px wide), so a grid of posters doesn't
 * download every full-size original. Google Drive generates the thumbnail.
 * The full original is still served by /image (preview window) and /download (original quality).
 * ?v=<versionId> selects a version (default current); ?slide=N selects a carousel slide.
 *
 * Speed: one database query when ?v= is given (the version row with its poster), the
 * browser caches by ETag, and thumbnails are kept in a small server memory cache so
 * repeat views by any signed-in member skip Google Drive entirely.
 */
export const GET = handleApi(async (req: NextRequest, { params }: Ctx) => {
  const { id } = await params;
  await requireApiProfile(); // access is checked before anything is served, cached or not
  const db = createAdminClient();

  const versionId = req.nextUrl.searchParams.get('v');
  const slideParam = req.nextUrl.searchParams.get('slide');
  let slideNo: number | null = null;
  if (slideParam) {
    slideNo = Number(slideParam);
    if (!Number.isInteger(slideNo) || slideNo < 1 || slideNo > 10) throw new ApiError(400, 'Slide number must be between 1 and 10.');
  }

  type Row = { id: string; drive_file_id: string | null; demo_seed: string | null; posters: { title: string; campaign: string } | null };
  let version: Row | null = null;
  if (versionId) {
    const { data } = await db.from('poster_versions').select('id,drive_file_id,demo_seed,posters!inner(title,campaign)').eq('id', versionId).eq('poster_id', id).maybeSingle();
    version = data as unknown as Row | null;
  } else {
    const { data: poster } = await db.from('posters').select('current_version').eq('id', id).maybeSingle();
    if (!poster) throw new ApiError(404, 'Poster not found.');
    const { data } = await db.from('poster_versions').select('id,drive_file_id,demo_seed,posters!inner(title,campaign)').eq('poster_id', id).eq('version_number', poster.current_version).maybeSingle();
    version = data as unknown as Row | null;
  }
  if (!version) throw new ApiError(404, 'Poster version not found.');

  let fileId = version.drive_file_id;
  let etag = `thumb-${version.id}`;
  if (slideNo) {
    const { data: slide } = await db.from('poster_slides').select('drive_file_id').eq('version_id', version.id).eq('slide_number', slideNo).maybeSingle();
    if (!slide) throw new ApiError(404, `Slide ${slideNo} does not exist for this post.`);
    fileId = slide.drive_file_id;
    etag = `thumb-${version.id}-s${slideNo}`;
  }

  const headers: Record<string, string> = {
    'Cache-Control': 'private, max-age=86400',
    ETag: `"${etag}"`,
    'X-Content-Type-Options': 'nosniff',
  };
  if (req.headers.get('if-none-match') === headers.ETag) return new NextResponse(null, { status: 304, headers });

  if (version.demo_seed) {
    return new NextResponse(demoPosterSvg(version.demo_seed, version.posters?.title ?? '', version.posters?.campaign || 'PosterFlow'), {
      headers: { ...headers, 'Content-Type': 'image/svg+xml', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" },
    });
  }
  if (!fileId) throw new ApiError(404, 'This post has no image.');

  const cacheKey = `poster:${fileId}:480`;
  const hit = getThumb(cacheKey);
  if (hit) return new NextResponse(Buffer.from(hit.body), { headers: { ...headers, 'Content-Type': hit.type, 'X-Thumb-Cache': 'hit' } });

  try {
    const { drive } = await getDrive({ requireFolder: false });
    const meta = await drive.files.get({ fileId, fields: 'thumbnailLink', supportsAllDrives: true });
    const link = meta.data.thumbnailLink;
    if (link) {
      const token = await getDriveAccessToken();
      const res = await fetch(link.replace(/=s\d+$/, '=s480'), { headers: { Authorization: `Bearer ${token}` } });
      if (res.ok) {
        const body = new Uint8Array(await res.arrayBuffer());
        const type = res.headers.get('content-type') ?? 'image/jpeg';
        putThumb(cacheKey, body, type);
        return new NextResponse(Buffer.from(body), { headers: { ...headers, 'Content-Type': type, 'X-Thumb-Cache': 'miss' } });
      }
    }
    // No thumbnail available yet (just uploaded): fall back to the full image, not cached.
    const upstream = await fetchDriveMedia(fileId);
    return new NextResponse(upstream.body, { headers: { ...headers, 'Cache-Control': 'private, max-age=300', 'Content-Type': upstream.headers.get('content-type') ?? 'image/jpeg' } });
  } catch (e) {
    const { status, message } = classifyDriveError(e);
    throw new ApiError(status, message);
  }
});
