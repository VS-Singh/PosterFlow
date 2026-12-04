import 'server-only';
import { logAudit } from './access';
import { createAdminClient } from './supabase/server';
import { driveErrorMessage } from './drive';
import { archiveCandidates, archiveOldLogs, runBackup, syncAllMirrors, verifyDriveCopy } from './drive-backup';

export type Task = 'backup' | 'mirrors' | 'verify' | 'archive';
export const TASKS: Task[] = ['backup', 'mirrors', 'verify', 'archive'];

/** Runs one task and records the outcome in the audit log (that record is also how the UI shows history). */
export async function runTask(task: Task, opts: { actorId: string | null; trigger: 'manual' | 'nightly'; deadlineMs?: number }) {
  const started = Date.now();
  try {
    const summary = await run(task, opts.deadlineMs);
    await logAudit({ actorId: opts.actorId, action: `maintenance.${task}`, targetType: 'maintenance', targetId: task, details: { ok: true, trigger: opts.trigger, ms: Date.now() - started, ...summary } });
    return { ok: true as const, task, summary };
  } catch (e) {
    const error = driveErrorMessage(e) || (e as Error).message;
    await logAudit({ actorId: opts.actorId, action: `maintenance.${task}`, targetType: 'maintenance', targetId: task, details: { ok: false, trigger: opts.trigger, ms: Date.now() - started, error } });
    return { ok: false as const, task, error };
  }
}

async function run(task: Task, deadlineMs?: number): Promise<Record<string, unknown>> {
  if (task === 'backup') {
    const r = await runBackup();
    const rows = Object.values(r.counts).reduce((a, b) => a + b, 0);
    return { file: r.name, link: r.link, bytes: r.bytes, rows, tables: Object.keys(r.counts).length, skipped: r.skipped, verified: r.verified, trashed: r.trashed };
  }
  if (task === 'mirrors') {
    const r = await syncAllMirrors(deadlineMs);
    return { items: r.items, created: r.created, updated: r.updated, unchanged: r.unchanged, noFolder: r.noFolder, failed: r.failed.slice(0, 20) };
  }
  if (task === 'verify') {
    const r = await verifyDriveCopy(deadlineMs);
    return { clean: r.clean, items: r.items, matched: r.matched, deepChecked: r.deepChecked, mismatched: r.mismatched.slice(0, 50), missing: r.missing.slice(0, 50), orphaned: r.orphaned, latestBackup: r.latestBackup };
  }
  const r = await archiveOldLogs();
  return { cutoff: r.cutoff, months: r.months, deleted: r.deleted };
}

/**
 * Nightly run (Vercel Cron): back up → sync mirrors → verify → archive.
 * Archiving only runs when that night's backup succeeded. The database queries
 * themselves keep the free Supabase project active, so it is never paused.
 */
export async function runNightly() {
  const deadline = Date.now() + 240_000;
  const results = [];
  const backup = await runTask('backup', { actorId: null, trigger: 'nightly' });
  results.push(backup);
  results.push(await runTask('mirrors', { actorId: null, trigger: 'nightly', deadlineMs: deadline - 90_000 }));
  results.push(await runTask('verify', { actorId: null, trigger: 'nightly', deadlineMs: deadline - 30_000 }));
  if (backup.ok) {
    const { counts } = await archiveCandidates();
    if (Object.values(counts).some((n) => n > 0)) results.push(await runTask('archive', { actorId: null, trigger: 'nightly' }));
  }
  return results;
}

export interface MaintenanceRun {
  task: Task;
  at: string;
  ok: boolean;
  trigger: string;
  details: Record<string, unknown>;
}

/** Recent runs from the audit log, newest first. */
export async function recentRuns(limit = 40): Promise<MaintenanceRun[]> {
  const { data, error } = await createAdminClient()
    .from('audit_logs')
    .select('action,created_at,details')
    .like('action', 'maintenance.%')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) return [];
  return (data ?? []).map((r) => {
    const d = (r.details ?? {}) as Record<string, unknown>;
    return { task: String(r.action).replace('maintenance.', '') as Task, at: r.created_at as string, ok: d.ok === true, trigger: String(d.trigger ?? ''), details: d };
  });
}

/** Consecutive days (most recent first) whose verification came back fully clean. */
export function cleanStreak(runs: MaintenanceRun[]) {
  const byDay = new Map<string, boolean>();
  for (const r of runs.filter((x) => x.task === 'verify')) {
    const day = r.at.slice(0, 10);
    const clean = r.ok && r.details.clean === true;
    // A day counts as clean only if every verification that day was clean.
    byDay.set(day, (byDay.get(day) ?? true) && clean);
  }
  const days = [...byDay.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  let streak = 0;
  for (const [, clean] of days) {
    if (!clean) break;
    streak++;
  }
  return streak;
}
