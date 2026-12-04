import { NextResponse, type NextRequest } from 'next/server';
import { requireApiProfile, handleApi, ApiError } from '@/lib/auth';
import { fetchDriveMedia, classifyDriveError } from '@/lib/drive';
import { loadVideoVersion, mediaHeaders } from '@/lib/video-files';

export const runtime = 'nodejs';
export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

/**
 * Streams a video to signed-in members for in-browser playback.
 * Range requests are passed through to Google Drive so the player can seek;
 * the file is never made public and tokens never reach the browser.
 */
export const GET = handleApi(async (req: NextRequest, { params }: Ctx) => {
  const { id } = await params;
  await requireApiProfile();
  const { version } = await loadVideoVersion(id, req.nextUrl.searchParams.get('v'));

  let upstream: Response;
  try {
    upstream = await fetchDriveMedia(version.drive_file_id, req.headers.get('range'));
  } catch (e) {
    const { status, message } = classifyDriveError(e);
    if (status === 416) throw new ApiError(416, 'Requested range not satisfiable.');
    throw new ApiError(status, message);
  }
  return new NextResponse(upstream.body, { status: upstream.status, headers: mediaHeaders(upstream, version.mime_type) });
});
