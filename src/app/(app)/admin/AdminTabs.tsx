'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cx } from '@/components/ui';

export function AdminTabs({ tabs }: { tabs: { href: string; label: string }[] }) {
  const pathname = usePathname();
  return (
    <nav className="mb-6 flex gap-1 overflow-x-auto rounded-xl bg-white p-1 shadow-card ring-1 ring-slate-200" aria-label="Admin sections">
      {tabs.map((t) => {
        const active = t.href === '/admin' ? pathname === '/admin' : pathname.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? 'page' : undefined}
            className={cx('whitespace-nowrap rounded-lg px-3.5 py-1.5 text-sm font-medium transition', active ? 'bg-navy-900 text-white' : 'text-slate-600 hover:text-navy-950')}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
