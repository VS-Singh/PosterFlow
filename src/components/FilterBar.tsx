'use client';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { Search, X } from 'lucide-react';
import { PLATFORMS, ROLE_LABELS, STATUS_LABELS, STATUS_ORDER, type Profile } from '@/lib/types';
import { Spinner } from './ui';

export function FilterBar({
  team,
  showSearch = true,
  campaigns,
}: {
  team: Pick<Profile, 'id' | 'full_name' | 'role'>[];
  showSearch?: boolean;
  /** When given, adds a campaign filter (used by the Video Gallery). */
  campaigns?: string[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [q, setQ] = useState(sp.get('q') ?? '');

  function set(key: string, value: string) {
    const next = new URLSearchParams(sp.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete('page'); // new filters start from the first page
    startTransition(() => router.replace(`${pathname}?${next.toString()}`, { scroll: false }));
  }

  useEffect(() => {
    const t = setTimeout(() => {
      if ((sp.get('q') ?? '') !== q) set('q', q);
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const designers = team.filter((m) => m.role === 'designer' || m.role === 'admin' || m.role === 'super_admin');
  const reviewers = team.filter((m) => m.role === 'social_media_manager' || m.role === 'graphics_reviewer');
  const active = ['from', 'to', 'designer', 'reviewer', 'platform', 'status', 'q', 'campaign'].some((k) => sp.get(k));

  return (
    <div className="card mb-6 p-3">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-7">
        {showSearch && (
          <div className="relative col-span-2 md:col-span-4 xl:col-span-1">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-gray-400" />
            <input className="input pl-8" placeholder="Search title, campaign, ID" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
          </div>
        )}
        <input type="date" className="input" value={sp.get('from') ?? ''} onChange={(e) => set('from', e.target.value)} aria-label="From date" title="From date" />
        <input type="date" className="input" value={sp.get('to') ?? ''} onChange={(e) => set('to', e.target.value)} aria-label="To date" title="To date" />
        <select className="input" value={sp.get('designer') ?? ''} onChange={(e) => set('designer', e.target.value)} aria-label="Designer">
          <option value="">All designers</option>
          {designers.map((m) => (
            <option key={m.id} value={m.id}>{m.full_name}</option>
          ))}
        </select>
        {campaigns && (
          <select className="input" value={sp.get('campaign') ?? ''} onChange={(e) => set('campaign', e.target.value)} aria-label="Campaign">
            <option value="">All campaigns</option>
            {campaigns.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        )}
        <select className="input" value={sp.get('reviewer') ?? ''} onChange={(e) => set('reviewer', e.target.value)} aria-label="Reviewer">
          <option value="">All reviewers</option>
          {reviewers.map((m) => (
            <option key={m.id} value={m.id}>{m.full_name} · {ROLE_LABELS[m.role].split(' ')[0]}</option>
          ))}
        </select>
        <select className="input" value={sp.get('platform') ?? ''} onChange={(e) => set('platform', e.target.value)} aria-label="Platform">
          <option value="">All platforms</option>
          {PLATFORMS.map((p) => (
            <option key={p.value} value={p.value}>{p.label}</option>
          ))}
        </select>
        <select className="input" value={sp.get('status') ?? ''} onChange={(e) => set('status', e.target.value)} aria-label="Approval status">
          <option value="">All statuses</option>
          <option value="pending">Pending review</option>
          {STATUS_ORDER.map((s) => (
            <option key={s} value={s}>{STATUS_LABELS[s]}</option>
          ))}
        </select>
      </div>
      {(active || pending) && (
        <div className="mt-2 flex items-center gap-3 text-xs text-gray-500">
          {pending && (
            <span className="inline-flex items-center gap-1"><Spinner className="h-3 w-3" /> Updating…</span>
          )}
          {active && (
            <button
              className="inline-flex items-center gap-1 font-medium text-gray-700 hover:text-gray-900"
              onClick={() => {
                setQ('');
                startTransition(() => router.replace(pathname, { scroll: false }));
              }}
            >
              <X className="h-3 w-3" /> Clear filters
            </button>
          )}
        </div>
      )}
    </div>
  );
}
