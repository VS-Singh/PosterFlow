import 'server-only';
import { createAdminClient } from './supabase/server';
import { getConnection, publicConnection } from './meta';
import { loadAssetMedia } from './social-media';
import type { Permission } from './permissions';

export interface SocialHistoryRow {
  id: string;
  platform: 'facebook' | 'instagram';
  status: 'draft' | 'publishing' | 'published' | 'failed';
  caption: string;
  external_id: string | null;
  external_url: string | null;
  error: string | null;
  attempts: number;
  created_at: string;
  published_at: string | null;
}

export interface SocialPanelProps {
  assetType: 'poster' | 'video';
  assetId: string;
  title: string;
  code: string;
  kind: 'image' | 'carousel' | 'video';
  previews: { slide: number; url: string }[];
  defaultCaption: string;
  defaultHashtags: string;
  connection: {
    configured: boolean;
    status: string;
    pageName: string | null;
    pagePicture: string | null;
    igUsername: string | null;
    igPicture: string | null;
    publicMediaReady: boolean;
  };
  allowed: { facebook: boolean; instagram: boolean };
  history: SocialHistoryRow[];
}

/** Data for the publish panel on a detail page, or null when publishing isn't set up (migration missing). */
export async function loadSocialPanel(assetType: 'poster' | 'video', assetId: string, perms: Set<Permission>): Promise<SocialPanelProps | null> {
  if (!perms.has('publish_facebook') && !perms.has('publish_instagram')) return null;
  const conn = await getConnection();
  if (!conn) return null;
  const media = await loadAssetMedia(assetType, assetId);
  if (!media) return null;
  const { data: history } = await createAdminClient()
    .from('social_publications')
    .select('id,platform,status,caption,external_id,external_url,error,attempts,created_at,published_at')
    .eq(assetType === 'poster' ? 'poster_id' : 'video_id', assetId)
    .order('created_at', { ascending: false })
    .limit(10);
  const pc = publicConnection(conn);
  return {
    assetType,
    assetId,
    title: media.title,
    code: media.code,
    kind: media.kind,
    previews:
      assetType === 'video'
        ? [{ slide: 0, url: `/api/videos/${assetId}/thumbnail?v=${media.versionId}` }]
        : media.items.map((i) => ({ slide: i.slide, url: `/api/posters/${assetId}/thumb?v=${media.versionId}${i.slide ? `&slide=${i.slide}` : ''}` })),
    defaultCaption: media.caption,
    defaultHashtags: media.hashtags,
    connection: {
      configured: pc.configured,
      status: pc.status,
      pageName: pc.pageName,
      pagePicture: pc.pagePicture,
      igUsername: pc.igUsername,
      igPicture: pc.igPicture,
      publicMediaReady: pc.publicMediaReady,
    },
    allowed: { facebook: perms.has('publish_facebook'), instagram: perms.has('publish_instagram') },
    history: (history ?? []) as SocialHistoryRow[],
  };
}
