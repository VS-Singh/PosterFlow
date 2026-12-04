import 'server-only';
import sharp from 'sharp';
import { createAdminClient } from './supabase/server';
import { downloadFromDrive, getDrive } from './drive';

export type Platform = 'facebook' | 'instagram';

/**
 * Platform media rules checked BEFORE anything is sent to Meta.
 * Sources: Meta Graph API docs (Page photos, IG content publishing).
 */
export const RULES = {
  facebook: { imageMaxBytes: 4 * 1024 * 1024, maxItems: 10, captionMax: 63206, videoMaxBytes: 1024 * 1024 * 1024 },
  instagram: {
    imageMaxBytes: 8 * 1024 * 1024,
    maxItems: 10,
    captionMax: 2200,
    hashtagsMax: 30,
    minRatio: 0.8, // 4:5 portrait
    maxRatio: 1.91, // 1.91:1 landscape
    videoMaxBytes: 300 * 1024 * 1024,
    videoMinSec: 3,
    videoMaxSec: 15 * 60,
  },
} as const;

export interface MediaItem {
  slide: number; // 0 = main file of a single-image post
  driveFileId: string;
  mime: string;
  name: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
}

export interface AssetMedia {
  kind: 'image' | 'carousel' | 'video';
  assetType: 'poster' | 'video';
  assetId: string;
  versionId: string;
  versionNumber: number;
  title: string;
  code: string;
  status: string;
  caption: string;
  hashtags: string;
  items: MediaItem[];
  durationSeconds: number | null;
}

/** The current version's media, in publishing order (carousel slides by slide number). */
export async function loadAssetMedia(assetType: 'poster' | 'video', assetId: string): Promise<AssetMedia | null> {
  const db = createAdminClient();
  if (assetType === 'poster') {
    const { data: p } = await db.from('posters').select('id,code,title,status,caption,hashtags,current_version').eq('id', assetId).maybeSingle();
    if (!p) return null;
    const { data: v } = await db.from('poster_versions').select('*').eq('poster_id', assetId).eq('version_number', p.current_version).maybeSingle();
    if (!v) return null;
    const { data: slides } = await db.from('poster_slides').select('*').eq('version_id', v.id).order('slide_number');
    const items: MediaItem[] = slides?.length
      ? slides.map((s) => ({ slide: s.slide_number, driveFileId: s.drive_file_id, mime: s.mime_type, name: s.file_name, sizeBytes: Number(s.size_bytes), width: s.width, height: s.height }))
      : v.drive_file_id
        ? [{ slide: 0, driveFileId: v.drive_file_id, mime: v.mime_type, name: v.file_name, sizeBytes: Number(v.size_bytes), width: v.width, height: v.height }]
        : [];
    return {
      kind: items.length > 1 ? 'carousel' : 'image',
      assetType,
      assetId,
      versionId: v.id,
      versionNumber: v.version_number,
      title: p.title,
      code: p.code,
      status: p.status,
      caption: p.caption ?? '',
      hashtags: p.hashtags ?? '',
      items,
      durationSeconds: null,
    };
  }
  const { data: vid } = await db.from('videos').select('id,code,title,status,caption,hashtags,current_version').eq('id', assetId).maybeSingle();
  if (!vid) return null;
  const { data: v } = await db.from('video_versions').select('*').eq('video_id', assetId).eq('version_number', vid.current_version).maybeSingle();
  if (!v) return null;
  return {
    kind: 'video',
    assetType,
    assetId,
    versionId: v.id,
    versionNumber: v.version_number,
    title: vid.title,
    code: vid.code,
    status: vid.status,
    caption: vid.caption ?? '',
    hashtags: vid.hashtags ?? '',
    items: [{ slide: 0, driveFileId: v.drive_file_id, mime: v.mime_type, name: v.file_name, sizeBytes: Number(v.size_bytes), width: v.width, height: v.height }],
    durationSeconds: v.duration_seconds != null ? Number(v.duration_seconds) : null,
  };
}

export const APPROVED_STATUSES = ['manager_approved', 'final_four', 'published'];

/** Rules that can be checked from stored data (no download). Returns human-readable problems. */
export function precheck(media: AssetMedia, platform: Platform, caption: string): string[] {
  const issues: string[] = [];
  const label = platform === 'facebook' ? 'Facebook' : 'Instagram';
  if (!APPROVED_STATUSES.includes(media.status)) issues.push('Only approved content can be published.');
  if (!media.items.length) issues.push('This item has no media file.');
  if (media.items.length > RULES[platform].maxItems) issues.push(`${label} allows at most ${RULES[platform].maxItems} images in one post.`);
  if (caption.length > RULES[platform].captionMax) issues.push(`${label} captions are limited to ${RULES[platform].captionMax.toLocaleString()} characters (this one has ${caption.length.toLocaleString()}).`);
  if (platform === 'instagram') {
    const tags = (caption.match(/#[\p{L}\p{N}_]+/gu) ?? []).length;
    if (tags > RULES.instagram.hashtagsMax) issues.push(`Instagram allows at most ${RULES.instagram.hashtagsMax} hashtags (this caption has ${tags}).`);
  }
  if (media.kind === 'video') {
    const v = media.items[0];
    if (!['video/mp4', 'video/quicktime'].includes(v.mime)) issues.push(`${label} needs an MP4 or MOV video (this file is ${v.mime}).`);
    const max = RULES[platform].videoMaxBytes;
    if (v.sizeBytes > max) issues.push(`${label} video uploads are limited to ${Math.round(max / 1048576)} MB here (this file is ${Math.round(v.sizeBytes / 1048576)} MB).`);
    if (platform === 'instagram' && media.durationSeconds != null) {
      if (media.durationSeconds < RULES.instagram.videoMinSec) issues.push('Instagram Reels must be at least 3 seconds long.');
      if (media.durationSeconds > RULES.instagram.videoMaxSec) issues.push('Instagram Reels published through the API can be at most 15 minutes long.');
    }
  } else if (platform === 'instagram') {
    for (const it of media.items) {
      if (it.width && it.height) {
        const r = it.width / it.height;
        if (r < RULES.instagram.minRatio || r > RULES.instagram.maxRatio) {
          issues.push(`${it.slide ? `Slide ${it.slide}` : 'The image'} is ${it.width}×${it.height}. Instagram accepts aspect ratios from 4:5 (portrait) to 1.91:1 (landscape).`);
        }
      }
    }
  }
  return issues;
}

/**
 * Downloads one image from Drive and converts it to a JPEG that meets the platform's
 * size limit (Instagram accepts JPEG only). The original in Drive is never changed.
 */
export async function prepareJpeg(item: MediaItem, platform: Platform): Promise<{ data: Buffer; width: number; height: number }> {
  const { drive } = await getDrive({ requireFolder: false });
  const original = await downloadFromDrive(drive, item.driveFileId);
  const limit = RULES[platform].imageMaxBytes;
  const attempts: { maxEdge: number | null; quality: number }[] = [
    { maxEdge: null, quality: 92 },
    { maxEdge: 2048, quality: 90 },
    { maxEdge: 1440, quality: 88 },
    { maxEdge: 1080, quality: 85 },
  ];
  for (const a of attempts) {
    let img = sharp(original, { failOn: 'error' }).rotate().flatten({ background: '#ffffff' });
    if (a.maxEdge) img = img.resize({ width: a.maxEdge, height: a.maxEdge, fit: 'inside', withoutEnlargement: true });
    const { data, info } = await img.jpeg({ quality: a.quality, chromaSubsampling: '4:4:4', mozjpeg: true }).toBuffer({ resolveWithObject: true });
    if (data.length <= limit) return { data, width: info.width, height: info.height };
  }
  throw new Error(`${item.slide ? `Slide ${item.slide}` : 'The image'} is too large for ${platform === 'facebook' ? 'Facebook' : 'Instagram'} even after resizing.`);
}

/** Exact dimensions check for Instagram (stored sizes can be missing for carousel slides). */
export function instagramRatioProblem(slide: number, width: number, height: number): string | null {
  const r = width / height;
  if (r >= RULES.instagram.minRatio && r <= RULES.instagram.maxRatio) return null;
  return `${slide ? `Slide ${slide}` : 'The image'} is ${width}×${height}. Instagram accepts aspect ratios from 4:5 (portrait) to 1.91:1 (landscape). Crop it and upload a revision.`;
}
