import 'server-only';
import { createAdminClient } from './supabase/server';

export interface AuditRow {
  id: number;
  actor_id: string | null;
  action: string;
  target_type: string;
  target_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

const LABELS: Record<string, string> = {
  'user.invited': 'Invited a team member',
  'user.created': 'Created an account',
  'user.role_changed': 'Changed a role',
  'user.deactivated': 'Deactivated an account',
  'user.reactivated': 'Reactivated an account',
  'user.updated': 'Edited member details',
  'user.removed': 'Deleted a team member’s account',
  'user.invite_resent': 'Re-sent an invitation',
  'user.password_reset_sent': 'Emailed a password reset link',
  'user.password_reset': 'Set a temporary password',
  'user.password_changed': 'Changed their own password',
  'permission.role_granted': 'Granted a role permission',
  'permission.role_revoked': 'Removed a role permission',
  'permission.user_granted': 'Granted a personal permission',
  'permission.user_revoked': 'Removed a personal permission',
  'permission.user_reset': 'Reset a personal permission',
  'content.approve': 'Approved content',
  'content.reject': 'Rejected content',
  'content.request_changes': 'Requested changes',
  'content.select_final_four': 'Selected for Final Four',
  'content.unselect_final_four': 'Removed from Final Four',
  'content.deleted': 'Deleted content',
  'content.caption_edited': 'Edited a caption / hashtags',
  'social.published': 'Published to social media',
  'social.publish_failed': 'Social publishing failed',
  'integration.meta_connected': 'Connected Facebook/Instagram',
  'integration.meta_disconnected': 'Disconnected Facebook/Instagram',
  'integration.meta_synced': 'Refreshed Facebook/Instagram',
  'integration.drive_connected': 'Connected Google Drive',
  'maintenance.backup': 'Backed up the database to Drive',
  'maintenance.mirrors': 'Synced Drive records',
  'maintenance.verify': 'Verified the Drive copy',
  'maintenance.archive': 'Archived old logs to Drive',
};
export const auditLabel = (a: string) => LABELS[a] ?? a;

/** Latest audit entries (empty when migration 0005 hasn't run). */
export async function recentAudit(limit = 50, filter?: { action?: string }): Promise<AuditRow[]> {
  let q = createAdminClient().from('audit_logs').select('*').order('created_at', { ascending: false }).limit(limit);
  if (filter?.action) q = q.like('action', `${filter.action}%`);
  const { data, error } = await q;
  if (error) return [];
  return (data ?? []) as AuditRow[];
}

/** One-line description of an entry's target/details for lists. */
export function auditSummary(r: AuditRow): string {
  const d = r.details as Record<string, unknown>;
  const parts: string[] = [];
  if (d.code || d.title) parts.push([d.code, d.title].filter(Boolean).join(' · '));
  if (d.email) parts.push(String(d.email));
  if (d.permission) parts.push(String(d.permission).replace(/_/g, ' '));
  if (d.platform) parts.push(String(d.platform));
  if (r.target_type === 'role' && r.target_id) parts.push(`role: ${r.target_id.replace('_', ' ')}`);
  const to = d.to as Record<string, unknown> | string | undefined;
  if (to && typeof to === 'object' && to.role) parts.push(`→ ${String(to.role).replace('_', ' ')}`);
  if (d.page) parts.push(`Page: ${d.page}`);
  if (r.action.startsWith('maintenance.')) {
    parts.push(d.ok ? 'OK' : 'FAILED');
    if (d.trigger) parts.push(String(d.trigger));
    if (d.file) parts.push(String(d.file));
    if (r.action === 'maintenance.verify' && d.ok) parts.push(d.clean ? 'everything matches' : 'differences found');
  }
  if (d.error) parts.push(`Error: ${String(d.error).slice(0, 120)}`);
  return parts.join(' · ');
}
