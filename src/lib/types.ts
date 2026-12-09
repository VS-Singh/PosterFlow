export type Role = 'super_admin' | 'admin' | 'manager' | 'designer' | 'social_media_manager' | 'graphics_reviewer';
export type PosterStatus =
  | 'new'
  | 'under_review'
  | 'changes_required'
  | 'reviewed'
  | 'manager_approved'
  | 'rejected'
  | 'final_four'
  | 'published';
export type Verdict = 'pass' | 'fail' | 'suggestion';
export type ManagerAction = 'approve' | 'request_changes' | 'reject' | 'select_final_four' | 'unselect_final_four';
export type Platform = 'instagram' | 'facebook' | 'linkedin' | 'x' | 'youtube' | 'pinterest' | 'whatsapp' | 'other';

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  avatar_color: string;
  is_active: boolean;
  created_at: string;
}

export interface Poster {
  id: string;
  poster_number: number;
  code: string;
  title: string;
  description: string;
  campaign: string;
  platform: Platform;
  caption: string;
  hashtags: string;
  designer_id: string;
  status: PosterStatus;
  current_version: number;
  drive_folder_id: string | null;
  batch_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface PosterOverview extends Poster {
  designer_name: string;
  comment_count: number;
  review_count: number;
  current_version_id: string | null;
  /** Number of carousel slides on the current version (set by the gallery loader; absent = single image). */
  slide_count?: number;
}

export interface PosterVersion {
  id: string;
  poster_id: string;
  version_number: number;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  drive_file_id: string | null;
  drive_web_view_link: string | null;
  demo_seed: string | null;
  notes: string;
  uploaded_by: string;
  created_at: string;
}

export interface Review {
  id: string;
  poster_id: string;
  version_id: string;
  reviewer_id: string;
  reviewer_role: Role;
  verdict: Verdict;
  reason: string;
  created_at: string;
}

export interface Comment {
  id: string;
  poster_id: string;
  version_id: string | null;
  parent_id: string | null;
  author_id: string;
  body: string;
  created_at: string;
}

export interface ManagerDecision {
  id: string;
  poster_id: string;
  version_id: string | null;
  manager_id: string;
  action: ManagerAction;
  note: string;
  created_at: string;
}

export const ROLE_LABELS: Record<Role, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  manager: 'Manager',
  designer: 'Designer / Team Member',
  social_media_manager: 'Social Media Reviewer',
  graphics_reviewer: 'Graphics Reviewer',
};

/** Roles with full management rights over content and team (Super Admin is a superset of Admin). */
export const ADMIN_ROLES: Role[] = ['super_admin', 'admin'];
export const isAdminRole = (role: Role) => role === 'super_admin' || role === 'admin';
/** Roles whose members upload content and appear in "designer" filters. */
export const CREATOR_ROLES: Role[] = ['designer', 'super_admin', 'admin'];

export const REVIEWER_ROLES: Role[] = ['social_media_manager', 'graphics_reviewer'];

export const STATUS_LABELS: Record<PosterStatus, string> = {
  new: 'New Upload',
  under_review: 'Under Review',
  changes_required: 'Changes Required',
  reviewed: 'Reviewed',
  manager_approved: 'Manager Approved',
  rejected: 'Rejected',
  final_four: 'Final Four',
  published: 'Published',
};

export const STATUS_ORDER: PosterStatus[] = [
  'new',
  'under_review',
  'changes_required',
  'reviewed',
  'manager_approved',
  'final_four',
  'published',
  'rejected',
];

export const VERDICT_LABELS: Record<Verdict, string> = { pass: 'PASS', fail: 'FAIL', suggestion: 'SUGGESTION' };

export const ACTION_LABELS: Record<ManagerAction, string> = {
  approve: 'Final Approve',
  request_changes: 'Request Changes',
  reject: 'Reject',
  select_final_four: 'Selected for Final Four',
  unselect_final_four: 'Removed from Final Four',
};

export const PLATFORMS: { value: Platform; label: string }[] = [
  { value: 'instagram', label: 'Instagram' },
  { value: 'facebook', label: 'Facebook' },
  { value: 'linkedin', label: 'LinkedIn' },
  { value: 'x', label: 'X (Twitter)' },
  { value: 'youtube', label: 'YouTube' },
  { value: 'pinterest', label: 'Pinterest' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'other', label: 'Other' },
];

export const PLATFORM_LABELS = Object.fromEntries(PLATFORMS.map((p) => [p.value, p.label])) as Record<Platform, string>;

export const ALLOWED_MIME = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const MAX_FILE_BYTES = 20 * 1024 * 1024; // 20 MB per poster

// ---------------------------------------------------------------------------
// Videos (separate asset type; reuses PosterStatus values for its workflow)
// ---------------------------------------------------------------------------
export interface Video {
  id: string;
  video_number: number;
  code: string;
  title: string;
  description: string;
  campaign: string;
  platform: Platform;
  caption: string;
  hashtags: string;
  designer_id: string;
  status: PosterStatus;
  current_version: number;
  drive_folder_id: string | null;
  batch_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface VideoOverview extends Video {
  designer_name: string;
  comment_count: number;
  review_count: number;
  current_version_id: string | null;
  current_duration_seconds: number | null;
  current_size_bytes: number | null;
  current_file_name: string | null;
  current_mime_type: string | null;
}

export interface VideoVersion {
  id: string;
  video_id: string;
  version_number: number;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  duration_seconds: number | null;
  width: number | null;
  height: number | null;
  drive_file_id: string;
  drive_web_view_link: string | null;
  notes: string;
  uploaded_by: string;
  created_at: string;
}

/** Accepted video types. Browsers report .mov as video/quicktime. */
export const VIDEO_MIME: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
};
export const VIDEO_ACCEPT = '.mp4,.m4v,.mov,.webm,video/mp4,video/quicktime,video/webm';
/** Chunk size for proxied resumable uploads: a multiple of 256 KiB and under Vercel's 4.5 MB body limit. */
export const VIDEO_CHUNK_BYTES = 4 * 1024 * 1024;

export function videoMimeFor(fileName: string, browserType?: string): string | null {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  const byExt = VIDEO_MIME[ext];
  if (!byExt) return null;
  if (browserType && Object.values(VIDEO_MIME).includes(browserType)) return browserType;
  return byExt;
}

export function formatBytes(n: number | null | undefined): string {
  if (!n && n !== 0) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1073741824) return `${(n / 1048576).toFixed(1)} MB`;
  return `${(n / 1073741824).toFixed(2)} GB`;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(Number(seconds))) return '—';
  const s = Math.round(Number(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}
