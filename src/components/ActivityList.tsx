import Link from 'next/link';
import { Avatar } from './ui';
import { timeAgo } from '@/lib/time';
import type { Profile } from '@/lib/types';

export interface ActivityRow {
  id: number;
  actor_id: string | null;
  action: string;
  poster_id: string | null;
  /** Present once migration 0002 is applied. */
  video_id?: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

const VERBS: Record<string, string> = {
  'poster.uploaded': 'uploaded a poster',
  'poster.revised': 'uploaded a revision',
  'poster.edited': 'edited poster details',
  'poster.published': 'published a poster',
  'review.pass': 'marked PASS',
  'review.fail': 'marked FAIL',
  'review.suggestion': 'left a SUGGESTION',
  'comment.added': 'commented',
  'comment.replied': 'replied to a comment',
  'manager.approve': 'gave final approval',
  'manager.request_changes': 'requested changes',
  'manager.reject': 'rejected a poster',
  'manager.select_final_four': 'selected a poster for the Final Four',
  'manager.unselect_final_four': 'removed a poster from the Final Four',
  'team.member_added': 'added a team member',
  'team.member_updated': 'updated a team member',
  'drive.connected': 'connected Google Drive',
  'drive.disconnected': 'disconnected Google Drive',
  'drive.folder_set': 'set the Drive destination folder',
  'drive.test_passed': 'ran a Drive test — passed',
  'drive.test_failed': 'ran a Drive test — failed',
  'poster.downloaded': 'downloaded a poster',
  'video.uploaded': 'uploaded a video',
  'video.revised': 'uploaded a video revision',
  'video.downloaded': 'downloaded a video',
  'video.published': 'published a video',
  'video.review.pass': 'marked a video PASS',
  'video.review.fail': 'marked a video FAIL',
  'video.review.suggestion': 'left a SUGGESTION on a video',
  'video.comment.added': 'commented on a video',
  'video.comment.replied': 'replied on a video',
  'video.manager.approve': 'gave final approval to a video',
  'video.manager.request_changes': 'requested changes on a video',
  'video.manager.reject': 'rejected a video',
  'video.manager.select_final_four': 'selected a video for publishing',
  'video.manager.unselect_final_four': 'removed a video from publishing',
};

export function ActivityList({
  rows,
  people,
  posterTitles,
  videoTitles,
}: {
  rows: ActivityRow[];
  people: Map<string, Pick<Profile, 'full_name' | 'avatar_color'>>;
  posterTitles: Map<string, string>;
  videoTitles?: Map<string, string>;
}) {
  if (!rows.length) return <p className="px-4 py-6 text-sm text-gray-500">No activity yet.</p>;
  return (
    <ul className="divide-y divide-gray-100">
      {rows.map((r) => {
        const who = (r.actor_id && people.get(r.actor_id)) || { full_name: 'Someone', avatar_color: '#9ca3af' };
        const title = r.poster_id ? posterTitles.get(r.poster_id) : undefined;
        const videoTitle = r.video_id ? videoTitles?.get(r.video_id) : undefined;
        return (
          <li key={r.id} className="flex items-start gap-3 px-4 py-3">
            <Avatar name={who.full_name} color={who.avatar_color} size={26} />
            <div className="min-w-0 flex-1 text-sm">
              <span className="font-medium">{who.full_name}</span>{' '}
              <span className="text-gray-600">{VERBS[r.action] ?? r.action}</span>
              {title && r.poster_id && (
                <>
                  {' · '}
                  <Link href={`/posters/${r.poster_id}`} className="font-medium text-gray-900 hover:underline">
                    {title}
                  </Link>
                </>
              )}
              {videoTitle && r.video_id && (
                <>
                  {' · '}
                  <Link href={`/videos/${r.video_id}`} className="font-medium text-gray-900 hover:underline">
                    {videoTitle}
                  </Link>
                </>
              )}
              <p className="text-xs text-gray-400" suppressHydrationWarning>{timeAgo(r.created_at)}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
