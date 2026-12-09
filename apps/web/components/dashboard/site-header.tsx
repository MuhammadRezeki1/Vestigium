'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { LogOut, Globe, Shield, PanelLeftOpen, PanelLeftClose, Menu } from 'lucide-react';
import { apiFetch } from '@/lib/api-client';

interface HeaderProps {
  user?: { name: string; email: string };
  organization?: { name: string; timezone: string };
  role?: string;
  onToggleSidebar?: () => void;
  isSidebarHidden?: boolean;
}

export function SiteHeader({
  user,
  organization,
  role,
  onToggleSidebar,
  isSidebarHidden,
}: HeaderProps) {
  const router = useRouter();

  const handleLogout = async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch (e) {}
    router.push('/login');
  };

  return (
    <header className="h-16 border-b border-slate-800 bg-slate-900/90 backdrop-blur px-4 md:px-6 flex items-center justify-between sticky top-0 z-20">
      <div className="flex items-center space-x-3">
        {/* Sidebar Toggle Button for BOTH desktop and mobile */}
        {onToggleSidebar && (
          <Button
            variant="outline"
            size="sm"
            onClick={onToggleSidebar}
            className="border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 h-9 px-2.5 flex items-center gap-1.5"
            title={isSidebarHidden ? 'Tampilkan Sidebar' : 'Sembunyikan Sidebar'}
          >
            {isSidebarHidden ? (
              <>
                <PanelLeftOpen className="w-4 h-4 text-amber-400" />
                <span className="text-xs hidden sm:inline">Tampilkan Menu</span>
              </>
            ) : (
              <>
                <PanelLeftClose className="w-4 h-4 text-slate-400" />
                <span className="text-xs hidden sm:inline">Sembunyikan Menu</span>
              </>
            )}
          </Button>
        )}

        <Badge variant="outline" className="font-normal text-xs text-slate-300 border-slate-700 bg-slate-800/80 hidden sm:flex items-center gap-1.5">
          <Globe className="w-3.5 h-3.5 text-amber-400" />
          <span>{organization?.name || 'Memuat organisasi...'}</span>
          <span className="text-slate-500">•</span>
          <span className="text-slate-400">{organization?.timezone || 'Asia/Jakarta'}</span>
        </Badge>

        <Badge variant="secondary" className="text-[11px] uppercase font-bold text-amber-300 bg-amber-500/10 border border-amber-500/20">
          {role || 'Operator'}
        </Badge>
      </div>

      <div className="flex items-center space-x-4">
        <div className="text-right text-xs hidden md:block">
          <div className="font-semibold text-slate-200">{user?.name || 'Memuat pengguna...'}</div>
          <div className="text-slate-400 truncate max-w-[200px] text-[11px]">{user?.email || '-'}</div>
        </div>

        <Button
          size="sm"
          variant="outline"
          data-confirm-action=""
          onClick={handleLogout}
          className="border-slate-700 bg-slate-800/80 hover:bg-rose-950/40 hover:border-rose-700 text-slate-300 hover:text-rose-300 h-8 px-3 text-xs transition-colors"
          title="Keluar"
        >
          <LogOut className="w-3.5 h-3.5 mr-1.5 text-rose-400" />
          <span>Keluar</span>
        </Button>
      </div>
    </header>
  );
}
