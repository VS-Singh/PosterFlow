'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Archive, CheckCircle2, CloudUpload, ExternalLink, FileJson, HardDrive, RefreshCw, ShieldCheck, XCircle } from 'lucide-react';
import { Alert, Spinner, cx } from '@/components/ui';
import { ConfirmDialog } from '@/components/Modal';
import { toast } from '@/components/Toaster';
import { api } from '@/lib/api-client';
import { formatDate } from '@/lib/time';
import type { MaintenanceRun, Task } from '@/lib/maintenance';

type Storage = { limit: number | null; usage: number; usageInDrive: number; usageInTrash: number; email: string | null } | { error: string };
type Backup = { id: string; name: string; createdTime: string | null; size: number; link: string | null; rows: number };

const mb = (n: number) => (n >= 1073741824 ? `${(n / 1073741824).toFixed(2)} GB` : `${(n / 1048576).toFixed(1)} MB`);
const TARGET_DAYS = 14;

const TASK_INFO: Record<Task, { title: string; icon: typeof CloudUpload; what: string; button: string }> = {
  backup: { title: 'Database backup', icon: CloudUpload, what: 'Exports every table to one JSON file in “PosterFlow Backups”, reads it back to confirm, keeps the newest copies.', button: 'Back up now' },
  mirrors: { title: 'Drive records', icon: FileJson, what: 'Writes poster.json / video.json next to each item’s files, so every Drive folder carries its own history.', button: 'Sync now' },
  verify: { title: 'Verification', icon: ShieldCheck, what: 'Downloads every poster.json / video.json and the latest backup, and compares them with the database.', button: 'Verify now' },
  archive: { title: 'Log archive', icon: Archive, what: 'Moves activity and audit logs older than 12 months into monthly JSON files in “PosterFlow Archive”.', button: 'Archive now' },
};

function summary(r: MaintenanceRun): string {
  const d = r.details;
  if (!r.ok) return String(d.error ?? 'Failed');
  if (r.task === 'backup') return `${d.rows} rows from ${d.tables} tables · ${mb(Number(d.bytes ?? 0))}${d.verified ? ' · read back OK' : ''}`;
  if (r.task === 'mirrors') {
    const failed = (d.failed as unknown[] | undefined)?.length ?? 0;
    const noFolder = (d.noFolder as unknown[] | undefined)?.length ?? 0;
    return `${d.items} items · ${d.created} created · ${d.updated} updated · ${d.unchanged} unchanged${noFolder ? ` · ${noFolder} without a Drive folder` : ''}${failed ? ` · ${failed} failed` : ''}`;
  }
  if (r.task === 'verify') {
    const mis = (d.mismatched as string[] | undefined) ?? [];
    const miss = (d.missing as string[] | undefined) ?? [];
    const lb = d.latestBackup as { problems?: string[]; ageHours?: number } | null;
    if (d.clean) return `All ${d.matched} items match (${d.deepChecked ?? 0} opened and re-read) · latest backup complete (${lb?.ageHours ?? '?'}h old)`;
    return [
      mis.length ? `Different: ${mis.join(', ')}` : '',
      miss.length ? `Missing in Drive: ${miss.join(', ')}` : '',
      !lb ? 'No backup yet' : lb.problems?.length ? `Backup: ${lb.problems.join('; ')}` : (lb.ageHours ?? 0) > 36 ? `Latest backup is ${lb.ageHours}h old` : '',
    ].filter(Boolean).join(' · ');
  }
  const months = (d.months as { file: string; rows: number }[] | undefined) ?? [];
  return months.length ? `${months.reduce((a, m) => a + m.rows, 0)} rows into ${months.length} file(s)` : 'Nothing older than 12 months';
}

export function BackupsClient({
  runs,
  streak,
  storage,
  backups,
  candidates,
  cronConfigured,
  keep,
  archiveDays,
}: {
  runs: MaintenanceRun[];
  streak: number;
  storage: Storage;
  backups: Backup[] | { error: string };
  candidates: { cutoff: string; counts: Record<string, number> } | null;
  cronConfigured: boolean;
  keep: number;
  archiveDays: number;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<Task | null>(null);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const last = (t: Task) => runs.find((r) => r.task === t);
  const archiveCount = candidates ? Object.values(candidates.counts).reduce((a, b) => a + b, 0) : 0;

  async function run(task: Task) {
    setBusy(task);
    try {
      await api('/api/maintenance', { method: 'POST', json: { task } });
      toast(`${TASK_INFO[task].title}: done.`);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
      router.refresh();
    }
  }

  const st = 'error' in storage ? null : storage;
  const pct = st?.limit ? Math.min(100, (st.usage / st.limit) * 100) : null;

  return (
    <div className="space-y-6">
      {!cronConfigured && (
        <Alert tone="warning">
          The nightly schedule is off: <code className="font-mono">CRON_SECRET</code> isn’t set. Add it in Vercel (any long random value) and redeploy. Until then, backups only
          run when you press the buttons below, and the free Supabase project could pause after a week without use.
        </Alert>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="card p-5 lg:col-span-2">
          <h2 className="mb-3 flex items-center gap-2 font-semibold text-navy-950"><HardDrive className="h-4 w-4 text-brand-600" /> Google Drive storage</h2>
          {'error' in storage ? (
            <Alert>{storage.error}</Alert>
          ) : (
            <>
              <div className="mb-1 flex justify-between text-sm">
                <span className="text-slate-600">{st!.email}</span>
                <span className="font-medium tabular-nums text-navy-950">
                  {mb(st!.usage)} {st!.limit ? `of ${mb(st!.limit)}` : '(no limit)'}
                </span>
              </div>
              {pct !== null && (
                <div className="h-2.5 overflow-hidden rounded-full bg-slate-100" aria-label={`${pct.toFixed(0)}% used`}>
                  <div className={cx('h-full rounded-full', pct > 90 ? 'bg-red-500' : pct > 75 ? 'bg-amber-500' : 'bg-navy-800')} style={{ width: `${pct}%` }} />
                </div>
              )}
              <p className="mt-2 text-xs text-slate-500">
                Drive files {mb(st!.usageInDrive)} · in Drive trash {mb(st!.usageInTrash)}. The total is shared with Gmail and Photos on this Google account
                {pct !== null && pct > 75 ? '. Emptying Drive trash or removing superseded video versions frees space.' : '.'}
              </p>
            </>
          )}
        </section>

        <section className="card p-5">
          <h2 className="mb-2 flex items-center gap-2 font-semibold text-navy-950"><ShieldCheck className="h-4 w-4 text-brand-600" /> Drive copy proven</h2>
          <p className="text-3xl font-semibold tabular-nums text-navy-950">
            {streak}<span className="text-base font-normal text-slate-500"> / {TARGET_DAYS} days</span>
          </p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-emerald-600" style={{ width: `${Math.min(100, (streak / TARGET_DAYS) * 100)}%` }} />
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Consecutive days on which every Drive record and the latest backup matched the database. After {TARGET_DAYS} clean days the Drive copy can be relied on for
            recovery. The database stays in use either way.
          </p>
        </section>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {(Object.keys(TASK_INFO) as Task[]).map((t) => {
          const info = TASK_INFO[t];
          const r = last(t);
          const Icon = info.icon;
          return (
            <section key={t} className="card flex flex-col p-5">
              <h3 className="flex items-center gap-2 font-semibold text-navy-950"><Icon className="h-4 w-4 text-brand-600" /> {info.title}</h3>
              <p className="mt-1 text-sm text-slate-500">{info.what}</p>
              <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm">
                {r ? (
                  <>
                    <p className="flex items-center gap-1.5 font-medium">
                      {r.ok && (t !== 'verify' || r.details.clean) ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <XCircle className="h-4 w-4 text-red-500" />}
                      <span suppressHydrationWarning>{formatDate(r.at, true)}</span>
                      <span className="font-normal text-slate-400">· {r.trigger}</span>
                    </p>
                    <p className="mt-0.5 break-words text-slate-600">{summary(r)}</p>
                  </>
                ) : (
                  <p className="text-slate-500">Not run yet.</p>
                )}
                {t === 'archive' && candidates && (
                  <p className="mt-1 text-xs text-slate-500">
                    Waiting to be archived (older than {archiveDays} days): {candidates.counts.activity_logs ?? 0} activity, {candidates.counts.audit_logs ?? 0} audit entries.
                  </p>
                )}
              </div>
              <div className="mt-auto pt-4">
                <button
                  className="btn-secondary"
                  disabled={busy !== null || (t === 'archive' && archiveCount === 0)}
                  onClick={() => (t === 'archive' ? setConfirmArchive(true) : run(t))}
                >
                  {busy === t ? <Spinner /> : <RefreshCw className="h-4 w-4" />} {busy === t ? 'Working…' : info.button}
                </button>
              </div>
            </section>
          );
        })}
      </div>

      <section className="card overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-3">
          <h2 className="font-semibold text-navy-950">Backups in Drive</h2>
          <p className="text-sm text-slate-500">Newest {keep} are kept; older ones go to Drive trash. Tokens and secrets are never included.</p>
        </div>
        {'error' in backups ? (
          <div className="p-5"><Alert>{backups.error}</Alert></div>
        ) : backups.length === 0 ? (
          <p className="p-5 text-sm text-slate-500">No backups yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {backups.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5 text-sm">
                <FileJson className="h-4 w-4 shrink-0 text-slate-400" />
                <span className="min-w-0 flex-1 truncate font-mono text-xs">{b.name}</span>
                <span className="text-xs text-slate-500">{b.rows} rows · {mb(b.size)}</span>
                {b.link && (
                  <a href={b.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline">
                    Open in Drive <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <ConfirmDialog
        open={confirmArchive}
        tone="primary"
        title="Archive old logs to Drive?"
        message={`${archiveCount} log entries older than ${archiveDays} days will be copied to monthly JSON files in “PosterFlow Archive”. Each file is read back and checked before those entries are removed from the database.`}
        confirmLabel="Archive"
        busy={busy === 'archive'}
        onCancel={() => setConfirmArchive(false)}
        onConfirm={async () => {
          await run('archive');
          setConfirmArchive(false);
        }}
      />
    </div>
  );
}
