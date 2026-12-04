import { NextResponse, type NextRequest } from 'next/server';
import { verifyMedia } from '@/lib/media-sign';
import { publicMediaBody } from '@/lib/social-publish';
import { fetchDriveMedia } from '@/lib/drive';

export const runtime = 'nodejs';
export const maxDuration = 300;

type Ctx = { params: Promise<{ token: string; name: string }> };

/**
 * Signed, short-lived media link used ONLY by Meta's servers while publishing
 * (Instagram downloads image_url / video_url itself). No sign-in, but the HMAC
 * signature and expiry must be valid; anything else gets a 404.
 */
export async function GET(req: NextRequest, { params }: Ctx) {
  const { token } = await params;
  const claim = verifyMedia(token);
  if (!claim) return new NextResponse('Not found', { status: 404 });
  try {
    const body = await publicMediaBody(claim);
    if (!body) return new NextResponse('Not found', { status: 404 });
    const headers = new Headers({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex' });
    if (body.jpeg) {
      headers.set('Content-Type', 'image/jpeg');
      headers.set('Content-Length', String(body.jpeg.length));
      return new NextResponse(new Uint8Array(body.jpeg), { headers });
    }
    const upstream = await fetchDriveMedia(body.fileId!, req.headers.get('range'));
    headers.set('Content-Type', body.mime);
    headers.set('Accept-Ranges', 'bytes');
    for (const k of ['content-length', 'content-range']) {
      const v = upstream.headers.get(k);
      if (v && !upstream.headers.get('content-encoding')) headers.set(k, v);
    }
    return new NextResponse(upstream.body, { status: upstream.status, headers });
  } catch {
    return new NextResponse('Media unavailable', { status: 502 });
  }
}
