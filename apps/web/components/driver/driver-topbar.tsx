'use client';

import { organizationLabel } from '@/lib/organization-label';

import React from 'react';
import Link from 'next/link';
import { Menu, RefreshCw, UserRound, Wifi, WifiOff } from 'lucide-react';
import { cn } from '@/components/ui/button';
import type { DriverMe } from './types';

interface DriverTopbarProps {
  sectionTitle: string;
  me: DriverMe | null;
  isOnline: boolean;
  isRefreshing?: boolean;
  onOpenMobile: () => void;
  onReload: () => void;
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

export function DriverTopbar({
  sectionTitle,
  me,
  isOnline,
  isRefreshing = false,
  onOpenMobile,
  onReload,
}: DriverTopbarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/90 backdrop-blur-xl">
      <div className="flex h-16 items-center gap-3 px-3 sm:px-5">
        <button
          type="button"
          onClick={onOpenMobile}
          aria-label="Buka menu navigasi"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-slate-300 transition-colors hover:bg-slate-800 hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 lg:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="min-w-0 flex-1">
          <p className="truncate text-[11px] font-semibold uppercase tracking-[0.16em] text-amber-400/90">
            Portal Pengemudi
          </p>
          <div className="flex min-w-0 items-center gap-2">
            <h1 className="truncate text-sm font-bold text-slate-100 sm:text-base">{sectionTitle}</h1>
            <span className="hidden h-1 w-1 rounded-full bg-slate-600 sm:inline-block" aria-hidden />
            <span className="hidden truncate text-[11px] text-slate-500 sm:inline">
              {organizationLabel(me?.activeMembership.organizationName)}
              {me?.activeMembership.timezone ? ` · ${me.activeMembership.timezone}` : ''}
            </span>
          </div>
        </div>

        <span
          className={cn(
            'hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold sm:inline-flex',
            isOnline
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
          )}
          title={isOnline ? 'Terhubung ke server' : 'Koneksi terputus; data disimpan lokal'}
        >
          {isOnline ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
          {isOnline ? 'Online' : 'Offline'}
        </span>

        <button
          type="button"
          onClick={onReload}
          className="flex h-10 items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-2.5 text-xs font-semibold text-slate-300 transition-colors hover:bg-slate-800 hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          title="Muat ulang halaman"
          aria-label="Muat ulang halaman"
        >
          <RefreshCw className={cn('h-4 w-4', isRefreshing && 'animate-spin')} />
          <span className="hidden md:inline">Muat Ulang</span>
        </button>

        <Link
          href="/profil"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-800 text-[11px] font-bold text-amber-300 ring-1 ring-slate-700 transition-colors hover:bg-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          title={me?.user.name ? `Profil ${me.user.name}` : 'Profil & Pengaturan'}
          aria-label="Buka profil dan pengaturan"
        >
          {me?.user.name ? (
            initials(me.user.name)
          ) : (
            <UserRound className="h-4 w-4" aria-hidden />
          )}
        </Link>
      </div>
    </header>
  );
}
