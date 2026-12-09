'use client';

import { organizationLabel } from '@/lib/organization-label';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Building2,
  Clock3,
  LogOut,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api-client';
import type { DriverMe } from '@/components/driver/types';

function roleLabel(roleCode?: string): string {
  switch (roleCode) {
    case 'driver':
      return 'Pengemudi';
    case 'operator':
      return 'Operator';
    case 'admin':
      return 'Administrator';
    case 'viewer':
      return 'Viewer';
    default:
      return 'Pengguna';
  }
}

export default function DriverProfilePage() {
  const router = useRouter();
  const [me, setMe] = useState<DriverMe | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [locationState, setLocationState] = useState<'granted' | 'denied' | 'prompt' | 'unknown'>(
    'unknown'
  );

  const loadProfile = async () => {
    setIsLoading(true);
    setError('');
    try {
      const profile = await apiFetch<DriverMe>('/me');
      setMe(profile);
    } catch (err: any) {
      if (err?.status === 401) {
        router.replace('/login');
        return;
      }
      setError(err?.message || 'Gagal memuat profil pengemudi.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadProfile();
  }, []);

  useEffect(() => {
    if (!navigator.permissions?.query) {
      setLocationState('unknown');
      return;
    }

    navigator.permissions
      .query({ name: 'geolocation' as PermissionName })
      .then((status) => {
        setLocationState(status.state as 'granted' | 'denied' | 'prompt');
      })
      .catch(() => setLocationState('unknown'));
  }, []);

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

  const locationLabel =
    locationState === 'granted'
      ? 'Diizinkan'
      : locationState === 'denied'
      ? 'Ditolak browser'
      : locationState === 'prompt'
      ? 'Belum diminta'
      : 'Tidak dapat diperiksa';

  const locationTone =
    locationState === 'granted'
      ? 'success'
      : locationState === 'denied'
      ? 'destructive'
      : 'secondary';

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-slate-800 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-slate-100">
            <UserRound className="h-6 w-6 text-amber-400" />
            Profil & Pengaturan
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Informasi akun dan sesi pengemudi yang sedang aktif.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={loadProfile}
          disabled={isLoading}
          className="h-9 shrink-0 border-slate-700 bg-slate-800 text-xs font-semibold text-slate-200 hover:bg-slate-700"
        >
          <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          Muat Ulang
        </Button>
      </div>

      {error && (
        <div className="flex flex-col gap-3 rounded-xl border border-rose-800/60 bg-rose-950/30 p-4 text-xs text-rose-200 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={loadProfile}
            className="shrink-0 border-rose-700/60 bg-rose-950/30 text-rose-200 hover:bg-rose-900/40"
          >
            Coba Lagi
          </Button>
        </div>
      )}

      {isLoading ? (
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-12 text-center text-xs text-slate-400">
          <RefreshCw className="mx-auto mb-2 h-5 w-5 animate-spin text-amber-400" />
          Memuat profil pengemudi...
        </div>
      ) : me ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 lg:col-span-2">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-slate-800 text-xl font-black text-amber-300 ring-1 ring-slate-700">
                {me.user.name
                  .split(/\s+/)
                  .filter(Boolean)
                  .slice(0, 2)
                  .map((part) => part[0]?.toUpperCase())
                  .join('')}
              </div>
              <div className="min-w-0">
                <h2 className="truncate text-lg font-bold text-slate-100">{me.user.name}</h2>
                <p className="mt-0.5 text-xs text-slate-400">Akun Pengemudi FleetOps</p>
                <Badge variant="success" className="mt-2">
                  Sesi aktif
                </Badge>
              </div>
            </div>

            <dl className="mt-5 grid grid-cols-1 gap-3 border-t border-slate-800 pt-4 text-xs sm:grid-cols-2">
              <div className="flex items-start gap-2">
                <Mail className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                <div className="min-w-0">
                  <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Email</dt>
                  <dd className="truncate text-slate-200">{me.user.email}</dd>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <Phone className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                <div className="min-w-0">
                  <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Telepon</dt>
                  <dd className="truncate font-mono text-slate-200">{me.user.phoneE164 || '-'}</dd>
                </div>
              </div>
            </dl>
          </section>

          <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
            <h2 className="text-sm font-bold text-slate-100">Organisasi & Sesi</h2>
            <div className="space-y-3 text-xs">
              <div className="flex items-start gap-2">
                <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Organisasi</p>
                  <p className="text-slate-200">{organizationLabel(me.activeMembership.organizationName)}</p>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Peran</p>
                  <p className="text-slate-200">{roleLabel(me.activeMembership.roleCode)}</p>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <Clock3 className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Zona waktu</p>
                  <p className="font-mono text-slate-200">{me.activeMembership.timezone}</p>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Izin lokasi</p>
                  <Badge variant={locationTone as any} className="mt-1">
                    {locationLabel}
                  </Badge>
                </div>
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 lg:col-span-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-sm font-bold text-slate-100">Akses Akun</h2>
                <p className="mt-1 text-xs text-slate-400">
                  Pengaturan lain dikelola oleh dispatcher organisasi. Anda dapat keluar dari sesi ini
                  kapan saja.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link href="/my-jobs">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-9 border-slate-700 bg-slate-800 text-xs text-slate-200 hover:bg-slate-700"
                  >
                    Buka Tugas Saya
                  </Button>
                </Link>
                <Button
                  type="button"
                  data-confirm-action=""
                  size="sm"
                  variant="destructive"
                  disabled={isLoggingOut}
                  onClick={handleLogout}
                  className="h-9 text-xs font-bold"
                >
                  <LogOut className="mr-1.5 h-3.5 w-3.5" />
                  {isLoggingOut ? 'Keluar...' : 'Keluar dari Akun'}
                </Button>
              </div>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
