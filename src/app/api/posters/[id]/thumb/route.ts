import { NextResponse, type NextRequest } from 'next/server';
import { requireApiProfile, handleApi, ApiError } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/server';
import { getDrive, getDriveAccessToken, fetchDriveMedia, classifyDriveError } from '@/lib/drive';
import { demoPosterSvg } from '@/lib/demo-image';

export const runtime = 'nodejs';
export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };

/**
 * Small preview for gallery cards (about 480 px wide), so a grid of posters doesn't
 * download every full-size original. Google Drive generates the thumbnail.
 * The full original is still served by /image (preview window) and /download (original quality).
 * ?v=<versionId> selects a version (default current); ?slide=N selects a carousel slide.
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

  const slideParam = req.nextUrl.searchParams.get('slide');
  let fileId = version.drive_file_id as string | null;
  let etag = `thumb-${version.id}`;
  if (slideParam) {
    const n = Number(slideParam);
    if (!Number.isInteger(n) || n < 1 || n > 10) throw new ApiError(400, 'Slide number must be between 1 and 10.');
    const { data: slide } = await db.from('poster_slides').select('drive_file_id').eq('version_id', version.id).eq('slide_number', n).maybeSingle();
    if (!slide) throw new ApiError(404, `Slide ${n} does not exist for this post.`);
    fileId = slide.drive_file_id;
    etag = `thumb-${version.id}-s${n}`;
  }

  const headers: Record<string, string> = {
    'Cache-Control': 'private, max-age=86400',
    ETag: `"${etag}"`,
    'X-Content-Type-Options': 'nosniff',
  };
  if (req.headers.get('if-none-match') === headers.ETag) return new NextResponse(null, { status: 304, headers });

  if (version.demo_seed) {
    return new NextResponse(demoPosterSvg(version.demo_seed, poster.title, poster.campaign || 'PosterFlow'), {
      headers: { ...headers, 'Content-Type': 'image/svg+xml', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" },
    });
  }
  if (!fileId) throw new ApiError(404, 'This post has no image.');

  try {
    const { drive } = await getDrive({ requireFolder: false });
    const meta = await drive.files.get({ fileId, fields: 'thumbnailLink', supportsAllDrives: true });
    const link = meta.data.thumbnailLink;
    if (link) {
      const token = await getDriveAccessToken();
      const res = await fetch(link.replace(/=s\d+$/, '=s480'), { headers: { Authorization: `Bearer ${token}` } });
      if (res.ok && res.body) {
        return new NextResponse(res.body, { headers: { ...headers, 'Content-Type': res.headers.get('content-type') ?? 'image/jpeg' } });
      }
    }
    // No thumbnail available yet: fall back to the full image so the card still shows.
    const upstream = await fetchDriveMedia(fileId);
    return new NextResponse(upstream.body, { headers: { ...headers, 'Content-Type': upstream.headers.get('content-type') ?? 'image/jpeg' } });
  } catch (e) {
    const { status, message } = classifyDriveError(e);
    throw new ApiError(status, message);
  }
});
