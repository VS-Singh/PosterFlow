import 'server-only';
import { canActOnContent } from './access';
import { createAdminClient } from './supabase/server';
import type { Permission } from './permissions';
import type { Profile } from './types';

export type AssetKind = 'poster' | 'video';

export interface CaptionTarget {
  id: string;
  code: string;
  title: string;
  caption: string;
  hashtags: string;
  designer_id: string;
  status: string;
  updated_at: string;
}

export async function loadCaptionTarget(kind: AssetKind, id: string): Promise<CaptionTarget | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await createAdminClient()
    .from(kind === 'poster' ? 'posters' : 'videos')
    .select('id,code,title,caption,hashtags,designer_id,status,updated_at')
    .eq('id', id)
    .maybeSingle();
  return (data as CaptionTarget | null) ?? null;
}

/**
 * Who may edit a caption / hashtags:
 *  - "Edit captions & hashtags" permission (marketing, admins): any item, any stage
 *    (editing never changes what was already posted to Facebook/Instagram);
 *  - otherwise the existing rule: "Edit content" on your own item before it's published.
 */
export function canEditCaption(profile: Pick<Profile, 'id' | 'role'>, perms: Set<Permission>, item: Pick<CaptionTarget, 'designer_id' | 'status'>) {
  if (perms.has('edit_captions')) return true;
  return perms.has('edit_content') && canActOnContent(profile, item.designer_id) && item.status !== 'published';
}

export interface CaptionHistoryRow {
  id: number;
  caption_before: string;
  caption_after: string;
  hashtags_before: string;
  hashtags_after: string;
  edited_by: string | null;
  edited_by_name: string;
  edited_at: string;
}

/** Recent caption edits for one item (empty if migration 0007 hasn't run). */
export async function captionHistory(kind: AssetKind, id: string, limit = 20): Promise<CaptionHistoryRow[]> {
  const db = createAdminClient();
  const { data, error } = await db
    .from('caption_history')
    .select('id,caption_before,caption_after,hashtags_before,hashtags_after,edited_by,edited_at')
    .eq(kind === 'poster' ? 'poster_id' : 'video_id', id)
    .order('edited_at', { ascending: false })
    .limit(limit);
  if (error || !data?.length) return [];
  const ids = [...new Set(data.map((r) => r.edited_by).filter(Boolean))] as string[];
  const { data: people } = ids.length ? await db.from('profiles').select('id,full_name').in('id', ids) : { data: [] };
  const names = new Map((people ?? []).map((p) => [p.id as string, p.full_name as string]));
  return data.map((r) => ({ ...(r as Omit<CaptionHistoryRow, 'edited_by_name'>), edited_by_name: (r.edited_by && names.get(r.edited_by)) || 'Removed member' }));
}
