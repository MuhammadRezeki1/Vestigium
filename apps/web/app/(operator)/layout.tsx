'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AppSidebar } from '@/components/dashboard/app-sidebar';
import { SiteHeader } from '@/components/dashboard/site-header';
import { apiFetch } from '@/lib/api-client';
import { organizationLabel } from '@/lib/organization-label';

interface MeResponse {
  user: { id: string; name: string; email: string; phoneE164?: string | null };
  activeMembership: {
    id: string;
    organizationId: string;
    organizationName: string;
    timezone: string;
    roleCode: string;
    roleName: string;
    status: string;
  };
  memberships: Array<{ organizationId: string; organizationName: string }>;
}

export default function OperatorLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isSidebarHidden, setIsSidebarHidden] = useState(false);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let cancelled = false;

    apiFetch<MeResponse>('/me')
      .then((profile) => {
        if (!cancelled) {
          setMe(profile);
          setLoadError(false);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        if (err?.status === 401) {
          router.replace('/login');
          return;
        }
        // Jangan menampilkan identitas palsu; tampilkan status error netral.
        setLoadError(true);
      });

    return () => {
      cancelled = true;
    };
  }, [router]);

  if (!me) {
    return (
      <div className="min-h-screen bg-[#0b1120] text-slate-300 flex items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-xs">
          <div className="w-7 h-7 rounded-full border-2 border-amber-500 border-t-transparent animate-spin" />
          <span>{loadError ? 'Gagal memuat profil sesi. Muat ulang halaman.' : 'Memuat profil operator...'}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-[#0b1120] text-slate-100">
      <AppSidebar
        organizationName={organizationLabel(me.activeMembership.organizationName)}
        roleCode={me.activeMembership.roleCode}
        isCollapsed={isSidebarCollapsed}
        isHidden={isSidebarHidden}
        onToggleCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
        onToggleHide={() => setIsSidebarHidden(true)}
      />
      <div className="flex-1 flex flex-col min-w-0 transition-all duration-300">
        <SiteHeader
          user={{ name: me.user.name, email: me.user.email }}
          organization={{
            name: organizationLabel(me.activeMembership.organizationName),
            timezone: me.activeMembership.timezone,
          }}
          role={me.activeMembership.roleCode}
          onToggleSidebar={() => setIsSidebarHidden(!isSidebarHidden)}
          isSidebarHidden={isSidebarHidden}
        />
        <main className="flex-1 p-4 md:p-6 overflow-y-auto max-w-[1600px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
