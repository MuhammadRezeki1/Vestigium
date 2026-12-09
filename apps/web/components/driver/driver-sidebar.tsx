'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  ChevronLeft,
  ChevronRight,
  LogOut,
  Truck,
  X,
} from 'lucide-react';
import { cn } from '@/components/ui/button';
import { DRIVER_NAV_ITEMS, isDriverNavActive } from './nav';
import type { DriverMe, DriverNavCounts } from './types';
import { organizationLabel } from '@/lib/organization-label';

interface DriverSidebarProps {
  me: DriverMe | null;
  counts: DriverNavCounts;
  collapsed: boolean;
  mobileOpen: boolean;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
  onLogout: () => void;
  isLoggingOut?: boolean;
}

function initials(name?: string): string {
  if (!name) return 'DR';
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');
}

function NavBadge({
  count,
  tone = 'amber',
  label,
}: {
  count: number;
  tone?: 'amber' | 'emerald';
  label: string;
}) {
  return (
    <span
      aria-label={label}
      className={cn(
        'ml-auto inline-flex min-w-[1.35rem] items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums',
        tone === 'emerald'
          ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
          : 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30'
      )}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

export function DriverSidebar({
  me,
  counts,
  collapsed,
  mobileOpen,
  onToggleCollapse,
  onCloseMobile,
  onLogout,
  isLoggingOut = false,
}: DriverSidebarProps) {
  const pathname = usePathname();

  const activeCountTotal =
    counts.assigned !== null && counts.accepted !== null && counts.inProgress !== null
      ? counts.assigned + counts.accepted + counts.inProgress
      : null;

  const badgeFor = (key: string) => {
    if (key === 'jobs' && activeCountTotal !== null && activeCountTotal > 0) {
      return <NavBadge count={activeCountTotal} label={`${activeCountTotal} tugas aktif`} />;
    }
    if (key === 'active-trip' && counts.inProgress !== null && counts.inProgress > 0) {
      return (
        <NavBadge
          count={counts.inProgress}
          tone="emerald"
          label={`${counts.inProgress} perjalanan aktif`}
        />
      );
    }
    return null;
  };

  return (
    <>
      {mobileOpen && (
        <button
          type="button"
          aria-label="Tutup menu navigasi"
          onClick={onCloseMobile}
          className="fixed inset-0 z-40 bg-slate-950/75 backdrop-blur-sm lg:hidden"
        />
      )}

      <aside
        aria-label="Navigasi pengemudi"
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex w-72 max-w-[86vw] flex-col border-r border-slate-800 bg-slate-950/95 shadow-2xl shadow-black/40 backdrop-blur-xl transition-[transform,width] duration-200 ease-out',
          'lg:z-40 lg:max-w-none lg:translate-x-0',
          collapsed ? 'lg:w-20' : 'lg:w-80',
          mobileOpen ? 'visible translate-x-0' : 'invisible -translate-x-full lg:visible'
        )}
      >
        {/* Brand */}
        <div
          className={cn(
            'flex h-16 shrink-0 items-center border-b border-slate-800 px-3',
            collapsed ? 'lg:justify-center lg:px-2' : 'justify-between'
          )}
        >
          <Link
            href="/beranda"
            className="flex min-w-0 items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950"
            title="FleetOps Driver — Beranda"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-amber-600 text-slate-950 shadow-lg shadow-amber-500/20">
              <Truck className="h-5 w-5" strokeWidth={2.4} />
            </span>
            <span className={cn('min-w-0', collapsed && 'lg:hidden')}>
              <span className="block truncate text-sm font-black tracking-tight text-slate-100">
                Fleet<span className="text-amber-400">Ops</span>
              </span>
              <span className="block truncate text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
                Driver Portal
              </span>
            </span>
          </Link>

          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}
            className="hidden h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 lg:flex"
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Tutup menu"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 space-y-1 overflow-y-auto px-2.5 py-4" aria-label="Menu utama pengemudi">
          {[
            { label: 'Ringkasan', keys: ['home'] },
            { label: 'Pekerjaan', keys: ['jobs', 'active-trip', 'history'] },
            { label: 'Kendala', keys: ['incident', 'my-incidents'] },
            { label: 'Akun', keys: ['profile'] },
          ].map((group) => <div key={group.label} className="pb-3">
            <p className={cn('px-2 pb-1 pt-2 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500', collapsed && 'lg:hidden')}>{group.label}</p>
            {DRIVER_NAV_ITEMS.filter((item) => group.keys.includes(item.key)).map((item) => {
            const Icon = item.icon;
            const active = isDriverNavActive(pathname, item.href);
            const badge = badgeFor(item.key);

            return (
              <Link
                key={item.key}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                title={collapsed ? `${item.label} — ${item.description}` : item.description}
                className={cn(
                  'group relative flex min-h-[44px] items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950',
                  active
                    ? 'bg-amber-500/12 text-amber-200 ring-1 ring-amber-500/25'
                    : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-100',
                  collapsed && 'lg:justify-center lg:px-2'
                )}
              >
                {active && (
                  <span
                    aria-hidden
                    className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-amber-400"
                  />
                )}
                <Icon
                  className={cn(
                    'h-[18px] w-[18px] shrink-0',
                    active ? 'text-amber-400' : 'text-slate-500 group-hover:text-slate-300'
                  )}
                  strokeWidth={2.2}
                />
                <span className={cn('min-w-0 truncate', collapsed && 'lg:hidden')}>{item.label}</span>
                {badge}
              </Link>
            );
            })}
          </div>)}
        </nav>

        {/* Account */}
        <div className="shrink-0 border-t border-slate-800 p-2.5">
          <div
            className={cn(
              'flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/70 p-2',
              collapsed && 'lg:justify-center lg:border-transparent lg:bg-transparent lg:p-0'
            )}
          >
            <Link
              href="/profil"
              className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
              title="Buka Profil & Pengaturan"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-800 text-[11px] font-bold text-amber-300 ring-1 ring-slate-700">
                {initials(me?.user.name)}
              </span>
              <span className={cn('min-w-0', collapsed && 'lg:hidden')}>
                <span className="block truncate text-[12px] font-bold text-slate-100">
                  {me?.user.name || 'Memuat pengguna...'}
                </span>
                <span className="block truncate text-[10px] text-slate-500">
                  {organizationLabel(me?.activeMembership.organizationName)} · Pengemudi
                </span>
              </span>
            </Link>

            <button
              type="button"
              data-confirm-action=""
              onClick={onLogout}
              disabled={isLoggingOut}
              aria-label="Keluar dari akun"
              title="Keluar"
              className={cn(
                'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-rose-950/40 hover:text-rose-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 disabled:opacity-50',
                collapsed && 'lg:mt-1 lg:h-7 lg:w-7'
              )}
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>

        </div>
      </aside>
    </>
  );
}
