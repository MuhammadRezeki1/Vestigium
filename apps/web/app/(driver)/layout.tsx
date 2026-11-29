'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { MapPin, ShieldAlert, WifiOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api-client';
import { useToast } from '@/components/ui/notification';
import { DriverSidebar } from '@/components/driver/driver-sidebar';
import { DriverTopbar } from '@/components/driver/driver-topbar';
import { driverSectionTitle } from '@/components/driver/nav';
import { useDriverNavCounts } from '@/components/driver/use-driver-nav-counts';
import type { DriverMe } from '@/components/driver/types';

export default function DriverLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { info: toastInfo, success: toastSuccess } = useToast();

  const [isOnline, setIsOnline] = useState(true);
  const [me, setMe] = useState<DriverMe | null>(null);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // GPS permission is required for arrival verification, but route data remains visible.
  const [locationPermission, setLocationPermission] = useState<
    'checking' | 'prompt' | 'granted' | 'denied'
  >('checking');
  const [geoErrorMessage, setGeoErrorMessage] = useState<string>('');

  const counts = useDriverNavCounts(pathname);

  const checkOrRequestLocation = useCallback(() => {
    if (typeof window === 'undefined' || !navigator.geolocation) {
      setGeoErrorMessage('Browser Anda tidak mendukung Geolocation API.');
      setLocationPermission('denied');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      () => {
        setLocationPermission('granted');
        setGeoErrorMessage('');
        toastSuccess('Izin lokasi GPS aktif. Selamat bertugas!');
      },
      (err) => {
        console.warn('Geolocation permission error:', err);
        setLocationPermission('denied');
        if (err.code === err.PERMISSION_DENIED) {
          setGeoErrorMessage('Izin akses lokasi ditolak oleh pengguna atau pengaturan browser.');
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          setGeoErrorMessage('Sinyal lokasi tidak tersedia pada perangkat saat ini.');
        } else {
          setGeoErrorMessage('Gagal memperoleh lokasi GPS (waktu habis).');
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }, [toastSuccess]);

  useEffect(() => {
    let cancelled = false;

    apiFetch<DriverMe>('/me')
      .then((profile) => {
        if (!cancelled) setMe(profile);
      })
      .catch((err: any) => {
        if (cancelled) return;
        if (err?.status === 401) {
          router.replace('/login');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [router]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setIsOnline(navigator.onLine);

      const onOnline = () => {
        setIsOnline(true);
        toastInfo('Koneksi internet terhubung kembali');
      };
      const onOffline = () => setIsOnline(false);

      window.addEventListener('online', onOnline);
      window.addEventListener('offline', onOffline);

      if (navigator.permissions && navigator.permissions.query) {
        navigator.permissions
          .query({ name: 'geolocation' as PermissionName })
          .then((permissionStatus) => {
            if (permissionStatus.state === 'granted') {
              setLocationPermission('granted');
            } else if (permissionStatus.state === 'denied') {
              setLocationPermission('denied');
            } else {
              setLocationPermission('prompt');
            }

            permissionStatus.onchange = () => {
              if (permissionStatus.state === 'granted') {
                setLocationPermission('granted');
              } else if (permissionStatus.state === 'denied') {
                setLocationPermission('denied');
              } else {
                setLocationPermission('prompt');
              }
            };
          })
          .catch(() => setLocationPermission('prompt'));
      } else {
        setLocationPermission('prompt');
      }

      return () => {
        window.removeEventListener('online', onOnline);
        window.removeEventListener('offline', onOffline);
      };
    }
  }, [toastInfo]);

  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [pathname]);

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // Tetap arahkan ke login seperti perilaku sebelumnya.
    } finally {
      router.push('/login');
      setIsLoggingOut(false);
    }
  };

  const sectionTitle = driverSectionTitle(pathname);

  return (
    <div className="min-h-screen bg-[#0b1120] text-slate-100">
      <DriverSidebar
        me={me}
        counts={counts}
        collapsed={isSidebarCollapsed}
        mobileOpen={isMobileMenuOpen}
        onToggleCollapse={() => setIsSidebarCollapsed((value) => !value)}
        onCloseMobile={() => setIsMobileMenuOpen(false)}
        onLogout={handleLogout}
        isLoggingOut={isLoggingOut}
      />

      <div
        className={`min-w-0 transition-[padding] duration-200 ease-out ${
          isSidebarCollapsed ? 'lg:pl-20' : 'lg:pl-64'
        }`}
      >
        <DriverTopbar
          sectionTitle={sectionTitle}
          me={me}
          isOnline={isOnline}
          onOpenMobile={() => setIsMobileMenuOpen(true)}
          onReload={() => window.location.reload()}
        />

        {!isOnline && (
          <div className="flex items-center justify-center gap-2 border-b border-amber-800/50 bg-amber-600/90 px-4 py-2 text-[11px] font-bold text-slate-950">
            <WifiOff className="h-3.5 w-3.5" />
            Koneksi terputus. Titik GPS dan status disimpan lokal di IndexedDB.
          </div>
        )}

        {locationPermission !== 'granted' && (
          <div role="status" className="mx-auto flex w-full max-w-7xl flex-wrap items-center gap-3 border-b border-amber-700/60 bg-amber-950/60 px-4 py-3 text-xs text-amber-100">
            <ShieldAlert className="h-5 w-5 shrink-0 text-amber-400" />
            <span className="min-w-0 flex-1">GPS belum aktif. Rute dan tugas tetap dapat dilihat; verifikasi kedatangan memerlukan lokasi yang diterima server. {geoErrorMessage}</span>
            <Button type="button" onClick={checkOrRequestLocation}
              className="h-11 bg-amber-500 text-xs font-bold text-slate-950 hover:bg-amber-400">
              <MapPin className="mr-2 h-4 w-4" />
              {locationPermission === 'denied' ? 'Coba Periksa Ulang Lokasi' : 'Izinkan GPS'}
            </Button>
          </div>
        )}
        <main className="mx-auto w-full max-w-7xl p-4 pb-20 sm:p-6 lg:pb-8">{children}</main>
      </div>
    </div>
  );
}
