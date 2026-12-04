import type { ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { STATUS_LABELS, VERDICT_LABELS, type PosterStatus, type Verdict } from '@/lib/types';

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ');
}

// Restrained palette: pending = amber, in review = cyan, failed = red, passed = green,
// final selection / published = navy (brand).
const STATUS_STYLES: Record<PosterStatus, string> = {
  new: 'bg-amber-50 text-amber-800 ring-amber-600/25',
  under_review: 'bg-brand-50 text-brand-700 ring-brand-600/25',
  changes_required: 'bg-red-50 text-red-700 ring-red-600/20',
  reviewed: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  manager_approved: 'bg-emerald-100 text-emerald-800 ring-emerald-700/25',
  rejected: 'bg-red-100 text-red-800 ring-red-700/25',
  final_four: 'bg-navy-50 text-navy-800 ring-navy-700/25',
  published: 'bg-navy-900 text-white ring-navy-900',
};

export function StatusBadge({ status, className }: { status: PosterStatus; className?: string }) {
  return (
    <span className={cx('inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', STATUS_STYLES[status], className)}>
      {STATUS_LABELS[status]}
    </span>
  );
}

const VERDICT_STYLES: Record<Verdict, string> = {
  pass: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  fail: 'bg-red-50 text-red-700 ring-red-600/20',
  suggestion: 'bg-amber-50 text-amber-800 ring-amber-600/20',
};

export function VerdictBadge({ verdict }: { verdict: Verdict }) {
  return (
    <span className={cx('inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-semibold tracking-wide ring-1 ring-inset', VERDICT_STYLES[verdict])}>
      {VERDICT_LABELS[verdict]}
    </span>
  );
}

export function Avatar({ name, color, size = 28 }: { name: string; color?: string; size?: number }) {
  const initials = name
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white"
      style={{ width: size, height: size, background: color || '#6366f1', fontSize: size * 0.38 }}
      aria-hidden
    >
      {initials || '?'}
    </span>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-gray-900">{title}</h1>
        {description && <p className="mt-1 text-sm text-gray-500">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="card flex flex-col items-center justify-center px-6 py-14 text-center">
      {icon && <div className="mb-3 text-gray-300">{icon}</div>}
      <p className="font-medium text-gray-900">{title}</p>
      {children && <div className="mt-1 max-w-md text-sm text-gray-500">{children}</div>}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx('h-4 w-4 animate-spin', className)} aria-hidden />;
}

export function Alert({ tone = 'error', children }: { tone?: 'error' | 'success' | 'info' | 'warning'; children: ReactNode }) {
  const styles = {
    error: 'border-red-200 bg-red-50 text-red-800',
    success: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    info: 'border-sky-200 bg-sky-50 text-sky-800',
    warning: 'border-amber-200 bg-amber-50 text-amber-900',
  }[tone];
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={cx('rounded-lg border px-3 py-2 text-sm', styles)}>
      {children}
    </div>
  );
}

export function StatCard({ label, value, icon, tone = 'gray' }: { label: string; value: number | string; icon: ReactNode; tone?: string }) {
  const tones: Record<string, string> = {
    gray: 'bg-gray-100 text-gray-600',
    amber: 'bg-amber-100 text-amber-700',
    green: 'bg-emerald-100 text-emerald-700',
    red: 'bg-red-100 text-red-700',
    orange: 'bg-orange-100 text-orange-700',
    violet: 'bg-navy-50 text-navy-700',
    cyan: 'bg-brand-50 text-brand-700',
    dark: 'bg-navy-900 text-white',
  };
  return (
    <div className="card flex items-center gap-3 p-4">
      <span className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', tones[tone])}>{icon}</span>
      <div className="min-w-0">
        <p className="truncate text-xs font-medium text-gray-500">{label}</p>
        <p className="text-2xl font-semibold tabular-nums tracking-tight">{value}</p>
      </div>
    </div>
  );
}
