'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  MapPin,
  ClipboardList,
  Truck,
  AlertOctagon,
  FileText,
  Settings,
  PlugZap,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  Menu,
  X,
  PanelLeftClose,
  PanelLeft,
} from 'lucide-react';

interface SidebarProps {
  roleCode?: string;
  organizationName?: string;
  isCollapsed?: boolean;
  isHidden?: boolean;
  onToggleCollapse?: () => void;
  onToggleHide?: () => void;
}

interface NavItem {
  label: string;
  href: string;
  icon: React.ElementType;
}

const operatorNavItems: NavItem[] = [
  { label: 'Ringkasan', href: '/dashboard', icon: LayoutDashboard },
  { label: 'Peta Armada', href: '/map', icon: MapPin },
  { label: 'Tugas & Job', href: '/jobs', icon: ClipboardList },
  { label: 'Kendaraan', href: '/vehicles', icon: Truck },
  { label: 'Insiden', href: '/incidents', icon: AlertOctagon },
  { label: 'Laporan', href: '/reports', icon: FileText },
  { label: 'Asisten AI', href: '/ai', icon: Sparkles },
];

const adminNavItems: NavItem[] = [
  ...operatorNavItems,
  { label: 'Pengguna & Akses', href: '/settings', icon: Settings },
  { label: 'Koneksi AI & WhatsApp', href: '/integrations', icon: PlugZap },
];

const viewerNavItems: NavItem[] = operatorNavItems.filter((item) => item.href !== '/ai');

const driverNavItems: NavItem[] = [
  { label: 'Tugas Saya', href: '/my-jobs', icon: ClipboardList },
  { label: 'Trip Aktif', href: '/trip', icon: Truck },
];

export function AppSidebar({
  roleCode = 'operator',
  organizationName = 'FleetOps',
  isCollapsed = false,
  isHidden = false,
  onToggleCollapse,
  onToggleHide,
}: SidebarProps) {
  const pathname = usePathname();
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const getNavItems = () => {
    switch (roleCode) {
      case 'admin':
        return adminNavItems;
      case 'driver':
        return driverNavItems;
      case 'viewer':
        return viewerNavItems;
      default:
        return operatorNavItems;
    }
  };

  const navItems = getNavItems();
  const navGroups = [
    { label: 'Pemantauan', hrefs: ['/dashboard', '/map'] },
    { label: 'Operasional', hrefs: ['/jobs', '/vehicles', '/incidents'] },
    { label: 'Analisis & Laporan', hrefs: ['/reports', '/ai'] },
    { label: 'Administrasi', hrefs: ['/settings', '/integrations'] },
    { label: 'Pengemudi', hrefs: ['/my-jobs', '/trip'] },
  ].map((group) => ({ ...group, items: navItems.filter((item) => group.hrefs.includes(item.href)) })).filter((group) => group.items.length);

  if (isHidden) {
    return null;
  }

  return (
    <aside
      className={`hidden md:flex flex-col h-screen sticky top-0 bg-slate-900 border-r border-slate-800 transition-all duration-300 z-30 select-none ${
        isCollapsed ? 'w-16' : 'w-80 shrink-0'
      }`}
    >
      {/* Brand Header */}
      <div className="h-16 flex items-center justify-between px-4 border-b border-slate-800">
        {!isCollapsed ? (
          <div className="flex items-center space-x-2.5 overflow-hidden">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-amber-500 to-amber-600 flex items-center justify-center text-slate-950 font-black text-sm flex-shrink-0 shadow-md shadow-amber-500/20">
              FO
            </div>
            <div className="min-w-0">
              <div className="font-bold text-sm text-slate-100 leading-tight truncate flex items-center gap-1">
                <span>Fleet</span>
                <span className="text-amber-400">Ops</span>
              </div>
              <div className="text-[10px] text-slate-400 truncate max-w-[140px]">
                {organizationName}
              </div>
            </div>
          </div>
        ) : (
          <div className="w-8 h-8 rounded-lg bg-amber-500 flex items-center justify-center text-slate-950 font-black text-sm mx-auto shadow-md shadow-amber-500/20">
            FO
          </div>
        )}

        {/* Hide/Collapse button in header */}
        <button
          onClick={onToggleCollapse}
          className="text-slate-400 hover:text-slate-100 p-1.5 rounded-lg hover:bg-slate-800 transition-colors"
          title={isCollapsed ? 'Perluas Sidebar' : 'Perkecil Sidebar'}
        >
          {isCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 p-3 space-y-1.5 overflow-y-auto">
        {navGroups.map((group) => <div key={group.label} className="pb-3">
          {!isCollapsed && <p className="px-3 pb-2 pt-3 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">{group.label}</p>}
          {group.items.map((item) => {
          const Icon = item.icon;
          const isActive = pathname === item.href || (item.href !== '/dashboard' && pathname.startsWith(`${item.href}/`));

          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center px-3 py-2.5 text-sm font-medium rounded-lg transition-all ${
                isActive
                  ? 'bg-amber-500/15 text-amber-300 font-semibold border-l-2 border-amber-400 shadow-sm'
                  : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
              }`}
              title={isCollapsed ? item.label : undefined}
            >
              <Icon
                className={`w-4 h-4 flex-shrink-0 transition-colors ${
                  isActive ? 'text-amber-400' : 'text-slate-400'
                }`}
              />
              {!isCollapsed && <span className="ml-3 truncate">{item.label}</span>}
            </Link>
          );
          })}
        </div>)}
      </nav>

      {/* Footer Info & Full Hide Button */}
      <div className="p-3 border-t border-slate-800 text-xs text-slate-400">
        {!isCollapsed && (
          <div className="flex items-center justify-between mb-2">
            <div>
              <div className="text-[11px] font-semibold text-slate-300 capitalize">{roleCode} Mode</div>
              <div className="text-[10px] text-slate-500">FleetOps v1.0 • 2026</div>
            </div>
            {onToggleHide && (
              <button
                onClick={onToggleHide}
                className="text-[11px] text-slate-400 hover:text-amber-400 flex items-center gap-1 p-1 rounded hover:bg-slate-800 transition-colors"
                title="Sembunyikan Sidebar Sepenuhnya"
              >
                <PanelLeftClose className="w-3.5 h-3.5" />
                <span>Hide</span>
              </button>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
