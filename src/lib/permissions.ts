import type { Role } from './types';

/** Every permission the portal checks. Shared by server and browser (labels only). */
export const PERMISSIONS = [
  'upload_posters',
  'upload_videos',
  'edit_content',
  'edit_captions',
  'delete_content',
  'approve_content',
  'reject_content',
  'publish_facebook',
  'publish_instagram',
  'manage_team',
  'manage_integrations',
  'view_reports',
  'manage_settings',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const PERMISSION_META: Record<Permission, { label: string; group: string; help: string }> = {
  upload_posters: { label: 'Upload posters', group: 'Content', help: 'Upload new posters, carousels and revisions.' },
  upload_videos: { label: 'Upload videos', group: 'Content', help: 'Upload new videos and revisions.' },
  edit_content: { label: 'Edit content', group: 'Content', help: 'Edit details. Designers can only edit their own content.' },
  edit_captions: { label: 'Edit captions & hashtags', group: 'Content', help: 'Edit the caption and hashtags of any poster or video, at any stage. Every change is recorded.' },
  delete_content: { label: 'Delete content', group: 'Content', help: 'Delete posters and videos. Designers can only delete their own, before approval.' },
  approve_content: { label: 'Approve content', group: 'Review', help: 'Final approval, Final Four selection and marking as published.' },
  reject_content: { label: 'Reject content', group: 'Review', help: 'Reject or request changes.' },
  publish_facebook: { label: 'Publish to Facebook', group: 'Publishing', help: 'Publish approved content to the connected Facebook Page.' },
  publish_instagram: { label: 'Publish to Instagram', group: 'Publishing', help: 'Publish approved content to the connected Instagram account.' },
  manage_team: { label: 'Manage team', group: 'Administration', help: 'See the team list and member profiles. Creating, editing, resetting passwords, deactivating and deleting accounts is reserved for Super Admins.' },
  manage_integrations: { label: 'Manage integrations', group: 'Administration', help: 'Connect or disconnect Google Drive, Facebook and Instagram.' },
  view_reports: { label: 'View reports', group: 'Administration', help: 'See reports and activity history.' },
  manage_settings: { label: 'Manage portal settings', group: 'Administration', help: 'See the admin overview and the audit log.' },
};

/**
 * Built-in defaults. The database (role_permissions) is the source of truth once
 * migration 0005 has run; these mirror the defaults it inserts.
 */
export const DEFAULT_ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  super_admin: [...PERMISSIONS],
  admin: [
    'upload_posters', 'upload_videos', 'edit_content', 'delete_content', 'approve_content', 'reject_content',
    'publish_facebook', 'publish_instagram', 'manage_team', 'view_reports', 'edit_captions',
  ],
  manager: ['edit_content', 'approve_content', 'reject_content', 'view_reports'],
  designer: ['upload_posters', 'upload_videos', 'edit_content', 'delete_content'],
  social_media_manager: ['edit_captions'],
  graphics_reviewer: [],
};

/** Higher rank can manage lower rank. */
export const ROLE_RANK: Record<Role, number> = {
  super_admin: 4,
  admin: 3,
  manager: 2,
  designer: 1,
  social_media_manager: 1,
  graphics_reviewer: 1,
};

export const ASSIGNABLE_ROLES: Role[] = ['super_admin', 'admin', 'manager', 'designer', 'social_media_manager', 'graphics_reviewer'];

/** Roles a member with `actorRole` may give to someone: Super Admin → any; Admin → below Admin. */
export function rolesAssignableBy(actorRole: Role): Role[] {
  if (actorRole === 'super_admin') return ASSIGNABLE_ROLES;
  return ASSIGNABLE_ROLES.filter((r) => ROLE_RANK[r] < ROLE_RANK[actorRole]);
}

export function permissionLabel(p: Permission) {
  return PERMISSION_META[p].label;
}
