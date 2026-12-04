import { STATUS_LABELS, type PosterStatus } from './types';

/**
 * Dashboard status groups, built only from the real `status` column values
 * (shared by posters and videos). Every status belongs to exactly one group,
 * so Passed + Failed + Pending + In Review always equals All.
 */
export type StatusGroup = 'passed' | 'failed' | 'pending' | 'in_review';

export const STATUS_GROUP: Record<PosterStatus, StatusGroup> = {
  new: 'pending',
  under_review: 'in_review',
  changes_required: 'failed',
  rejected: 'failed',
  reviewed: 'passed',
  manager_approved: 'passed',
  final_four: 'passed',
  published: 'passed',
};

export const GROUP_ORDER: StatusGroup[] = ['passed', 'failed', 'pending', 'in_review'];

export const GROUP_META: Record<StatusGroup, { label: string; hint: string }> = {
  passed: { label: 'Passed', hint: 'Reviewed, approved, Final Four or published' },
  failed: { label: 'Failed', hint: 'Changes required or rejected' },
  pending: { label: 'Pending', hint: 'New uploads waiting for review' },
  in_review: { label: 'In Review', hint: 'Reviewers are working on it' },
};

export function statusesIn(group: StatusGroup): PosterStatus[] {
  return (Object.keys(STATUS_GROUP) as PosterStatus[]).filter((s) => STATUS_GROUP[s] === group);
}

export function groupDescription(group: StatusGroup) {
  return statusesIn(group)
    .map((s) => STATUS_LABELS[s])
    .join(', ');
}
