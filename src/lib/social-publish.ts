import 'server-only';
import sharp from 'sharp';
import { createAdminClient } from './supabase/server';
import { downloadFromDrive, getDrive } from './drive';
import { appUrl } from './team';
import { signMedia } from './media-sign';
import { MetaError, getConnection, graph, pageToken, publicMediaAvailable, updateConnection, type SocialConnection } from './meta';
import { instagramRatioProblem, loadAssetMedia, precheck, prepareJpeg, type AssetMedia, type Platform } from './social-media';

export interface PublishResult {
  ok: boolean;
  externalId?: string;
  externalUrl?: string;
  error?: string;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function publicMediaUrl(media: AssetMedia, slide: number, platform: Platform, kind: 'img' | 'vid') {
  const token = signMedia({ k: kind, a: media.assetId, v: media.versionId, s: slide, p: platform });
  const ext = kind === 'img' ? 'jpg' : media.items[0].mime === 'video/quicktime' ? 'mov' : 'mp4';
  return `${appUrl()}/api/public-media/${token}/${media.code}-${slide || 1}.${ext}`;
}

function requirePublicHost(what: string) {
  if (!publicMediaAvailable()) {
    throw new MetaError(
      `${what} needs PosterFlow to run at a public https address (Meta's servers download the file from it). ` +
        `NEXT_PUBLIC_APP_URL is currently ${appUrl()}. Publish from the deployed site instead.`,
    );
  }
}

// ---------------- Facebook Page ----------------

async function publishFacebook(conn: SocialConnection, media: AssetMedia, caption: string): Promise<PublishResult> {
  const token = pageToken(conn);
  const page = conn.page_id!;

  if (media.kind === 'video') {
    requirePublicHost('Publishing a video to Facebook');
    const res = await graph<{ id: string }>(`${page}/videos`, {
      method: 'POST',
      host: 'graph-video',
      params: { access_token: token, file_url: publicMediaUrl(media, 0, 'facebook', 'vid'), description: caption },
    });
    return { ok: true, externalId: res.id, externalUrl: `https://www.facebook.com/${page}/videos/${res.id}` };
  }

  // Images are uploaded directly (multipart), so no public URL is needed for Facebook photos.
  const prepared = [];
  for (const it of media.items) prepared.push(await prepareJpeg(it, 'facebook'));

  if (prepared.length === 1) {
    const form = new FormData();
    form.set('access_token', token);
    form.set('message', caption);
    form.set('published', 'true');
    form.set('source', new Blob([new Uint8Array(prepared[0].data)], { type: 'image/jpeg' }), `${media.code}.jpg`);
    const res = await graph<{ id: string; post_id?: string }>(`${page}/photos`, { method: 'POST', form });
    const postId = res.post_id ?? res.id;
    return { ok: true, externalId: postId, externalUrl: `https://www.facebook.com/${postId}` };
  }

  // Multi-photo post: upload each photo unpublished (in slide order), then one feed post that attaches them.
  const ids: string[] = [];
  for (let i = 0; i < prepared.length; i++) {
    const form = new FormData();
    form.set('access_token', token);
    form.set('published', 'false');
    form.set('source', new Blob([new Uint8Array(prepared[i].data)], { type: 'image/jpeg' }), `${media.code}-${i + 1}.jpg`);
    const res = await graph<{ id: string }>(`${page}/photos`, { method: 'POST', form });
    ids.push(res.id);
  }
  const res = await graph<{ id: string }>(`${page}/feed`, {
    method: 'POST',
    params: { access_token: token, message: caption, attached_media: JSON.stringify(ids.map((id) => ({ media_fbid: id }))) },
  });
  return { ok: true, externalId: res.id, externalUrl: `https://www.facebook.com/${res.id}` };
}

// ---------------- Instagram ----------------

/** Waits for an Instagram media container to finish processing. */
async function waitForContainer(id: string, token: string, maxMs: number) {
  const started = Date.now();
  for (;;) {
    const s = await graph<{ status_code?: string; status?: string }>(id, { params: { access_token: token, fields: 'status_code,status' } });
    if (s.status_code === 'FINISHED' || s.status_code === 'PUBLISHED') return;
    if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') {
      throw new MetaError(`Instagram could not process the media: ${s.status ?? s.status_code}. Check the file meets Instagram’s format requirements.`);
    }
    if (Date.now() - started > maxMs) throw new MetaError('Instagram is still processing the media. Try again in a few minutes (Retry).');
    await wait(3000);
  }
}

async function publishInstagram(conn: SocialConnection, media: AssetMedia, caption: string): Promise<PublishResult> {
  if (!conn.ig_user_id) {
    throw new MetaError('No Instagram Professional account is linked to the connected Facebook Page. Link it in Meta Business Suite, then press “Connect Instagram” in Admin Settings → Integrations.');
  }
  requirePublicHost('Publishing to Instagram');
  const token = pageToken(conn);
  const ig = conn.ig_user_id;

  // Quota: 100 API-published posts per 24 hours (a carousel counts as one).
  try {
    const q = await graph<{ data?: { quota_usage?: number; config?: { quota_total?: number } }[] }>(`${ig}/content_publishing_limit`, {
      params: { access_token: token, fields: 'quota_usage,config' },
    });
    const row = q.data?.[0];
    if (row?.config?.quota_total && (row.quota_usage ?? 0) >= row.config.quota_total) {
      throw new MetaError(`Instagram’s publishing limit is reached (${row.quota_usage}/${row.config.quota_total} in the last 24 hours). Try again later.`);
    }
  } catch (e) {
    if (e instanceof MetaError && /limit is reached/.test(e.message)) throw e; // other quota-check failures aren't fatal
  }

  let creationId: string;
  if (media.kind === 'video') {
    const c = await graph<{ id: string }>(`${ig}/media`, {
      method: 'POST',
      params: { access_token: token, media_type: 'REELS', video_url: publicMediaUrl(media, 0, 'instagram', 'vid'), caption, share_to_feed: true },
    });
    await waitForContainer(c.id, token, 240_000);
    creationId = c.id;
  } else {
    // Exact aspect-ratio check on the JPEGs Instagram will receive (before creating any container).
    for (const it of media.items) {
      const { width, height } = await prepareJpeg(it, 'instagram');
      const problem = instagramRatioProblem(it.slide, width, height);
      if (problem) throw new MetaError(problem);
    }
    if (media.items.length === 1) {
      const c = await graph<{ id: string }>(`${ig}/media`, {
        method: 'POST',
        params: { access_token: token, image_url: publicMediaUrl(media, media.items[0].slide, 'instagram', 'img'), caption },
      });
      await waitForContainer(c.id, token, 60_000);
      creationId = c.id;
    } else {
      const children: string[] = [];
      for (const it of media.items) {
        const c = await graph<{ id: string }>(`${ig}/media`, {
          method: 'POST',
          params: { access_token: token, image_url: publicMediaUrl(media, it.slide, 'instagram', 'img'), is_carousel_item: true },
        });
        children.push(c.id); // pushed in slide order = carousel order
      }
      for (const id of children) await waitForContainer(id, token, 60_000);
      const carousel = await graph<{ id: string }>(`${ig}/media`, {
        method: 'POST',
        params: { access_token: token, media_type: 'CAROUSEL', children: children.join(','), caption },
      });
      await waitForContainer(carousel.id, token, 60_000);
      creationId = carousel.id;
    }
  }

  const published = await graph<{ id: string }>(`${ig}/media_publish`, { method: 'POST', params: { access_token: token, creation_id: creationId } });
  let permalink: string | undefined;
  try {
    permalink = (await graph<{ permalink?: string }>(published.id, { params: { access_token: token, fields: 'permalink' } })).permalink;
  } catch {
    /* permalink is optional */
  }
  return { ok: true, externalId: published.id, externalUrl: permalink };
}

// ---------------- Orchestration ----------------

/**
 * Publishes one publication record (status → publishing → published/failed).
 * Never pretends success: the record is only "published" when Meta returns a post id.
 */
export async function runPublication(publicationId: string): Promise<{ status: 'published' | 'failed'; externalUrl?: string; externalId?: string; error?: string }> {
  const db = createAdminClient();
  const { data: pub } = await db.from('social_publications').select('*').eq('id', publicationId).single();
  const assetId = pub.asset_type === 'poster' ? pub.poster_id : pub.video_id;

  await db.from('social_publications').update({ status: 'publishing', error: null, attempts: (pub.attempts ?? 0) + 1 }).eq('id', publicationId);

  try {
    if (!assetId) throw new MetaError('The original content was deleted, so it can no longer be published.');
    const media = await loadAssetMedia(pub.asset_type, assetId);
    if (!media) throw new MetaError('The content or its file could not be found.');
    const issues = precheck(media, pub.platform, pub.caption);
    if (issues.length) throw new MetaError(issues.join(' '));
    const conn = await getConnection();
    if (!conn || conn.status !== 'connected' || !conn.page_id) {
      throw new MetaError(conn?.status === 'reauth_required' ? 'The Facebook connection expired. An admin must reconnect it in Admin Settings → Integrations.' : 'Facebook/Instagram is not connected. An admin must connect it in Admin Settings → Integrations.');
    }

    const res = pub.platform === 'facebook' ? await publishFacebook(conn, media, pub.caption) : await publishInstagram(conn, media, pub.caption);
    await db
      .from('social_publications')
      .update({ status: 'published', external_id: res.externalId ?? null, external_url: res.externalUrl ?? null, published_at: new Date().toISOString(), error: null, version_number: media.versionNumber })
      .eq('id', publicationId);
    return { status: 'published', externalId: res.externalId, externalUrl: res.externalUrl };
  } catch (e) {
    const err = e instanceof MetaError ? e : new MetaError((e as Error).message || 'Unexpected error while publishing.');
    if (err.needsReconnect) {
      await updateConnection({ status: 'reauth_required', last_error: err.message }).catch(() => undefined);
    }
    await db.from('social_publications').update({ status: 'failed', error: err.message }).eq('id', publicationId);
    return { status: 'failed', error: err.message };
  }
}

/** Serves a prepared JPEG (for Instagram) or the original video bytes to Meta via a signed link. */
export async function publicMediaBody(claim: { k: 'img' | 'vid'; a: string; v: string; s: number; p: Platform }) {
  const db = createAdminClient();
  if (claim.k === 'vid') {
    const { data: v } = await db.from('video_versions').select('drive_file_id,mime_type').eq('id', claim.v).eq('video_id', claim.a).maybeSingle();
    if (!v) return null;
    return { fileId: v.drive_file_id as string, mime: v.mime_type as string, jpeg: null };
  }
  let fileId: string | null = null;
  if (claim.s) {
    const { data: s } = await db.from('poster_slides').select('drive_file_id').eq('version_id', claim.v).eq('poster_id', claim.a).eq('slide_number', claim.s).maybeSingle();
    fileId = s?.drive_file_id ?? null;
  } else {
    const { data: v } = await db.from('poster_versions').select('drive_file_id').eq('id', claim.v).eq('poster_id', claim.a).maybeSingle();
    fileId = v?.drive_file_id ?? null;
  }
  if (!fileId) return null;
  const { drive } = await getDrive({ requireFolder: false });
  const original = await downloadFromDrive(drive, fileId);
  // Same conversion as prepareJpeg (kept here to avoid a second Drive download).
  const limit = claim.p === 'instagram' ? 8 * 1024 * 1024 : 4 * 1024 * 1024;
  for (const [edge, q] of [[null, 92], [2048, 90], [1440, 88], [1080, 85]] as const) {
    let img = sharp(original).rotate().flatten({ background: '#ffffff' });
    if (edge) img = img.resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true });
    const data = await img.jpeg({ quality: q, chromaSubsampling: '4:4:4', mozjpeg: true }).toBuffer();
    if (data.length <= limit) return { fileId: null, mime: 'image/jpeg', jpeg: data };
  }
  return null;
}
