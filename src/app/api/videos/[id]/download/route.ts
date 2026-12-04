import { NextResponse, type NextRequest } from 'next/server';
import { requireApiProfile, handleApi, ApiError } from '@/lib/auth';
import { getDrive, getDriveFileMeta, fetchDriveMedia, classifyDriveError, attachmentDisposition, downloadFileName } from '@/lib/drive';
import { loadVideoVersion } from '@/lib/video-files';
import { logVideoActivity } from '@/lib/videos';

export const runtime = 'nodejs';
export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

/**
 * Downloads the ORIGINAL video file (no transcoding), streamed from Google Drive.
 *  ?v=<versionId>  pick a version (default current)
 *  ?check=1        verify the file is downloadable and return JSON (used by the
 *                  Download button to show a clear error before the browser download starts)
 */
export const GET = handleApi(async (req: NextRequest, { params }: Ctx) => {
  const { id } = await params;
  const profile = await requireApiProfile();
  const { video, version } = await loadVideoVersion(id, req.nextUrl.searchParams.get('v'));
  const filename = downloadFileName(video.title, video.code, version.version_number, version.file_name, version.mime_type);

  if (req.nextUrl.searchParams.get('check') === '1') {
    try {
      const { drive } = await getDrive({ requireFolder: false });
      const meta = await getDriveFileMeta(drive, version.drive_file_id);
      if (meta.trashed) throw new ApiError(404, 'The original file is in the Google Drive trash. Restore it in Drive to download it.');
    } catch (e) {
      if (e instanceof ApiError) throw e;
      const { status, message } = classifyDriveError(e);
      throw new ApiError(status, message);
    }
    return NextResponse.json({ ok: true, filename, size: version.size_bytes });
  }

  let upstream: Response;
  try {
    upstream = await fetchDriveMedia(version.drive_file_id);
  } catch (e) {
    const { status, message } = classifyDriveError(e);
    throw new ApiError(status, message);
  }
  await logVideoActivity({
    actorId: profile.id,
    action: 'video.downloaded',
    entityType: 'video_version',
    entityId: version.id,
    videoId: video.id,
    details: { version: version.version_number },
  });
  const headers = new Headers({
    'Content-Type': version.mime_type,
    'Content-Disposition': attachmentDisposition(filename),
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  const len = upstream.headers.get('content-length');
  if (len) headers.set('Content-Length', len);
  return new NextResponse(upstream.body, { status: 200, headers });
});
