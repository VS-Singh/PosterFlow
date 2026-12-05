'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  LayoutDashboard,
  UploadCloud,
  Images,
  Clapperboard,
  MessagesSquare,
  Trophy,
  Send,
  ShieldCheck,
  Share2,
  BarChart3,
  HardDrive,
  LogOut,
  KeyRound,
  Menu,
  X,
} from 'lucide-react';
import { Avatar, cx } from './ui';
import { createClient } from '@/lib/supabase/client';
import { ROLE_LABELS, type Role } from '@/lib/types';
import type { Permission } from '@/lib/permissions';

/** `anyOf`: shown when the member has at least one of these permissions (none = everyone). */
type NavItem = { href: string; label: string; icon: typeof Images; anyOf?: Permission[] };

const GROUPS: { title: string; items: NavItem[] }[] = [
  {
    title: 'Overview',
    items: [{ href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard }],
  },
  {
    title: 'Content',
    items: [
      { href: '/upload', label: 'Upload Posters', icon: UploadCloud, anyOf: ['upload_posters'] },
      { href: '/posters', label: 'Poster Gallery', icon: Images },
      { href: '/videos', label: 'Videos', icon: Clapperboard },
      { href: '/feedback', label: 'Feedback', icon: MessagesSquare },
    ],
  },
  {
    title: 'Publishing',
    items: [
      { href: '/final-four', label: 'Final Four', icon: Trophy },
      { href: '/publishing', label: 'Publishing', icon: Send },
      { href: '/publishing/history', label: 'Social History', icon: Share2 },
    ],
  },
  {
    title: 'Admin',
    items: [
      { href: '/admin', label: 'Admin Settings', icon: ShieldCheck, anyOf: ['manage_team', 'manage_integrations', 'manage_settings'] },
      { href: '/reports', label: 'Reports', icon: BarChart3, anyOf: ['view_reports'] },
      { href: '/settings/drive', label: 'Google Drive', icon: HardDrive, anyOf: ['manage_integrations'] },
    ],
  },
];

function Logo({ className }: { className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src="/brand/getsetfix-logo.png" alt="GetSetFix" className={cx('h-auto select-none', className)} draggable={false} />
  );
}

export function Sidebar({ name, role, color, perms }: { name: string; role: Role; color: string; perms: Permission[] }) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  async function signOut() {
    setSigningOut(true);
    await createClient().auth.signOut();
    router.replace('/login');
    router.refresh();
  }

  // The most specific matching link is active (e.g. /publishing/history over /publishing).
  const activeHref = GROUPS.flatMap((g) => g.items.map((i) => i.href))
    .filter((h) => pathname === h || pathname.startsWith(h + '/'))
    .sort((a, b) => b.length - a.length)[0];
  // Navigation only hides links; every page and API checks permissions on the server too.
  const groups = GROUPS.map((g) => ({ ...g, items: g.items.filter((n) => !n.anyOf || n.anyOf.some((p) => perms.includes(p))) })).filter((g) => g.items.length);

  const nav = (
    <nav className="flex-1 space-y-5 overflow-y-auto px-3 pb-4" aria-label="Main">
      {groups.map((g) => (
        <div key={g.title}>
          <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-navy-300">{g.title}</p>
          <div className="space-y-0.5">
            {g.items.map(({ href, label, icon: Icon }) => {
              const active = href === activeHref;
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setOpen(false)}
                  className={cx(
                    'group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition',
                    active ? 'bg-white/10 text-white' : 'text-navy-100 hover:bg-white/5 hover:text-white',
                  )}
                >
                  {active && <span className="absolute inset-y-1.5 left-0 w-1 rounded-r bg-brand-500" aria-hidden />}
                  <Icon className={cx('h-[18px] w-[18px] shrink-0', active ? 'text-brand-500' : 'text-navy-300 group-hover:text-brand-400')} />
                  {label}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );

  const footer = (
    <div className="border-t border-white/10 p-3">
      <div className="flex items-center gap-3 rounded-xl bg-white/5 px-3 py-2.5">
        <Avatar name={name} color={color} size={34} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-white">{name}</p>
          <p className="truncate text-xs text-navy-300">{ROLE_LABELS[role]}</p>
        </div>
        <Link
          href="/account/password"
          className="rounded-lg p-2 text-navy-200 transition hover:bg-white/10 hover:text-white"
          title="Change password"
          aria-label="Change password"
        >
          <KeyRound className="h-4 w-4" />
        </Link>
        <button
          onClick={signOut}
          disabled={signingOut}
          className="rounded-lg p-2 text-navy-200 transition hover:bg-white/10 hover:text-white disabled:opacity-50"
          title="Sign out"
          aria-label="Sign out"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    </div>
  );

  const brand = (
    <Link href="/" className="block px-6 pb-5 pt-6" aria-label="GetSetFix PosterFlow home">
      <Logo className="w-36" />
      <span className="mt-1.5 block text-[11px] font-semibold uppercase tracking-[0.22em] text-brand-500">PosterFlow</span>
    </Link>
  );

  return (
    <>
      {/* Mobile top bar */}
      <div className="sticky top-0 z-30 flex items-center justify-between bg-navy-900 px-4 py-3 shadow-md lg:hidden">
        <Link href="/" className="flex items-center gap-2" aria-label="GetSetFix PosterFlow home">
          <Logo className="w-28" />
          <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-brand-500">PosterFlow</span>
        </Link>
        <button className="rounded-lg p-2 text-white hover:bg-white/10" onClick={() => setOpen(true)} aria-label="Open menu">
          <Menu className="h-5 w-5" />
        </button>
      </div>

      {/* Mobile drawer */}
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-navy-950/60" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-72 flex-col bg-navy-900 shadow-xl">
            <div className="flex items-start justify-between pr-3">
              {brand}
              <button className="mt-5 rounded-lg p-2 text-white hover:bg-white/10" onClick={() => setOpen(false)} aria-label="Close menu">
                <X className="h-5 w-5" />
              </button>
            </div>
            {nav}
            {footer}
          </aside>
        </div>
      )}

      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col bg-navy-900 lg:flex">
        {brand}
        {nav}
        {footer}
      </aside>
    </>
  );
}
