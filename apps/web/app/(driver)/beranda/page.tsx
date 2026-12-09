'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  MapPin,
  Navigation,
  RefreshCw,
  Truck,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api-client';
import { useToast } from '@/components/ui/notification';
import {
  assignmentBadgeVariant,
  assignmentStatusLabel,
  formatPlannedDate,
  notifyDriverJobsChanged,
  stopProgressLabel,
} from '@/components/driver/labels';

function todayInputValue(): string {
  return new Date().toISOString().slice(0, 10);
}

interface SummaryValue {
  assigned: number | null;
  accepted: number | null;
  inProgress: number | null;
  completedToday: number | null;
}

const EMPTY_SUMMARY: SummaryValue = {
  assigned: null,
  accepted: null,
  inProgress: null,
  completedToday: null,
};

export default function DriverHomePage() {
  const router = useRouter();
  const { success: toastSuccess, error: toastError } = useToast();

  const [summary, setSummary] = useState<SummaryValue>(EMPTY_SUMMARY);
  const [assignedJobs, setAssignedJobs] = useState<any[]>([]);
  const [acceptedJobs, setAcceptedJobs] = useState<any[]>([]);
  const [inProgressJobs, setInProgressJobs] = useState<any[]>([]);
  const [completedTodayJobs, setCompletedTodayJobs] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyAssignmentId, setBusyAssignmentId] = useState<string | null>(null);

  const loadHome = useCallback(async () => {
    setIsLoading(true);
    setError('');

    try {
      const today = todayInputValue();
      const [assignedRes, acceptedRes, inProgressRes, completedRes]: any[] = await Promise.all([
        apiFetch('/jobs?assignmentStatus=assigned&limit=20&sort=planned_asc'),
        apiFetch('/jobs?assignmentStatus=accepted&limit=20&sort=planned_asc'),
        apiFetch('/jobs?assignmentStatus=in_progress&limit=10&sort=planned_asc'),
        apiFetch(
          `/jobs?assignmentStatus=completed&limit=10&sort=planned_desc&dateFrom=${today}&dateTo=${today}`
        ),
      ]);

      const assigned = Array.isArray(assignedRes?.data) ? assignedRes.data : [];
      const accepted = Array.isArray(acceptedRes?.data) ? acceptedRes.data : [];
      const inProgress = Array.isArray(inProgressRes?.data) ? inProgressRes.data : [];
      const completed = Array.isArray(completedRes?.data) ? completedRes.data : [];

      setAssignedJobs(assigned);
      setAcceptedJobs(accepted);
      setInProgressJobs(inProgress);
      setCompletedTodayJobs(completed);
      setSummary({
        assigned: Number(assignedRes?.meta?.total ?? assigned.length),
        accepted: Number(acceptedRes?.meta?.total ?? accepted.length),
        inProgress: Number(inProgressRes?.meta?.total ?? inProgress.length),
        completedToday: Number(completedRes?.meta?.total ?? completed.length),
      });
    } catch (err: any) {
      console.error('Failed to load driver home summary:', err);
      setError(err?.message || 'Gagal memuat ringkasan pekerjaan.');
      setSummary(EMPTY_SUMMARY);
      toastError(err?.message || 'Gagal memuat ringkasan pekerjaan');
    } finally {
      setIsLoading(false);
    }
  }, [toastError]);

  useEffect(() => {
    loadHome();
  }, [loadHome]);

  const activeTripJob = useMemo(
    () =>
      inProgressJobs.find(
        (job: any) => job.assignment?.tripId && !job.assignment?.tripEndedAt
      ) || null,
    [inProgressJobs]
  );

  const actionJobs = useMemo(() => {
    return [...assignedJobs, ...acceptedJobs].sort((a: any, b: any) => {
      const statusOrder: Record<string, number> = { assigned: 0, accepted: 1 };
      const diff =
        (statusOrder[a.assignment?.status] ?? 9) - (statusOrder[b.assignment?.status] ?? 9);
      if (diff !== 0) return diff;
      return String(a.plannedDate || '').localeCompare(String(b.plannedDate || ''));
    });
  }, [assignedJobs, acceptedJobs]);

  const handleAccept = async (assignmentId: string) => {
    setBusyAssignmentId(assignmentId);
    try {
      await apiFetch(`/assignments/${assignmentId}/accept`, { method: 'POST' });
      toastSuccess('Penugasan berhasil diterima.');
      notifyDriverJobsChanged();
      await loadHome();
    } catch (err: any) {
      toastError(err?.message || 'Gagal menerima tugas');
    } finally {
      setBusyAssignmentId(null);
    }
  };

  const handleStartTrip = async (assignmentId: string) => {
    setBusyAssignmentId(assignmentId);
    try {
      const res = await apiFetch(`/assignments/${assignmentId}/start-trip`, { method: 'POST' });
      const tripId = res?.tripId || res?.data?.tripId;
      notifyDriverJobsChanged();
      toastSuccess('Trip dimulai. Mengaktifkan telematika GPS...');
      router.push(`/trip?tripId=${tripId}`);
    } catch (err: any) {
      toastError(err?.message || 'Gagal memulai trip');
    } finally {
      setBusyAssignmentId(null);
    }
  };

  const summaryCards = [
    {
      key: 'assigned',
      label: 'Perlu Respons',
      value: summary.assigned,
      icon: AlertTriangle,
      tone: 'amber',
      href: '/my-jobs',
      hint: 'Tugas baru menunggu diterima',
    },
    {
      key: 'accepted',
      label: 'Siap Berangkat',
      value: summary.accepted,
      icon: CheckCircle2,
      tone: 'sky',
      href: '/my-jobs',
      hint: 'Sudah diterima, belum trip',
    },
    {
      key: 'inProgress',
      label: 'Dalam Perjalanan',
      value: summary.inProgress,
      icon: Navigation,
      tone: 'emerald',
      href: '/trip',
      hint: 'Trip dan GPS berjalan',
    },
    {
      key: 'completedToday',
      label: 'Selesai Hari Ini',
      value: summary.completedToday,
      icon: ClipboardList,
      tone: 'slate',
      href: '/riwayat',
      hint: 'Tanggal rencana hari ini',
    },
  ] as const;

  const toneClasses: Record<string, string> = {
    amber: 'border-amber-500/25 bg-amber-500/10 text-amber-300',
    sky: 'border-sky-500/25 bg-sky-500/10 text-sky-300',
    emerald: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300',
    slate: 'border-slate-700 bg-slate-800/60 text-slate-300',
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-slate-800 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-100">Beranda Pengemudi</h1>
          <p className="mt-1 text-xs text-slate-400">
            Ringkasan penugasan yang membutuhkan tindakan dan perjalanan yang sedang berjalan.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={loadHome}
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
            onClick={loadHome}
            className="shrink-0 border-rose-700/60 bg-rose-950/30 text-rose-200 hover:bg-rose-900/40"
          >
            Coba Lagi
          </Button>
        </div>
      )}

      {/* Active trip first */}
      {activeTripJob && (
        <section className="overflow-hidden rounded-2xl border border-emerald-500/35 bg-gradient-to-br from-emerald-950/60 via-slate-900 to-slate-900 shadow-xl">
          <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-300">
                <Navigation className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-400">
                  Perjalanan Aktif
                </p>
                <h2 className="mt-0.5 truncate text-base font-bold text-slate-100">
                  {activeTripJob.title}
                </h2>
                <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
                  <span className="font-mono text-emerald-300">{activeTripJob.referenceNo}</span>
                  <span className="inline-flex items-center gap-1">
                    <Truck className="h-3 w-3" /> {activeTripJob.assignment?.vehicleCode || '-'}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3 w-3" /> {stopProgressLabel(activeTripJob.completedStops, activeTripJob.totalStops)}
                  </span>
                </p>
              </div>
            </div>

            <Link href={`/trip?tripId=${activeTripJob.assignment.tripId}`} className="shrink-0">
              <Button className="h-10 w-full bg-emerald-500 text-xs font-bold text-slate-950 hover:bg-emerald-400 sm:w-auto">
                <Navigation className="mr-2 h-4 w-4" /> Lanjutkan Perjalanan
              </Button>
            </Link>
          </div>
        </section>
      )}

      {/* Summary */}
      <section aria-label="Ringkasan tugas">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {summaryCards.map((card) => {
            const Icon = card.icon;
            return (
              <Link
                key={card.key}
                href={card.href}
                className="group rounded-xl border border-slate-800 bg-slate-900/70 p-4 transition-colors hover:border-slate-700 hover:bg-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-400">{card.label}</span>
                  <span
                    className={`flex h-8 w-8 items-center justify-center rounded-lg border ${toneClasses[card.tone]}`}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                </div>
                <div className="mt-2 text-2xl font-black tabular-nums text-slate-100">
                  {isLoading ? <span className="text-slate-600">—</span> : card.value ?? '—'}
                </div>
                <p className="mt-0.5 text-[10px] text-slate-500">{card.hint}</p>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Action required */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-100">Tugas Membutuhkan Tindakan</h2>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Daftar tugas baru dan tugas yang siap diberangkatkan.
            </p>
          </div>
          <Link
            href="/my-jobs"
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-400 hover:text-amber-300"
          >
            Semua Tugas <ArrowRight className="h-3 w-3" />
          </Link>
        </div>

        {isLoading ? (
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-8 text-center text-xs text-slate-400">
            <RefreshCw className="mx-auto mb-2 h-5 w-5 animate-spin text-amber-400" />
            Memuat tugas yang membutuhkan tindakan...
          </div>
        ) : actionJobs.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-8 text-center text-xs text-slate-400">
            <CheckCircle2 className="mx-auto mb-2 h-7 w-7 text-emerald-400/80" />
            Tidak ada tugas yang menunggu respons saat ini.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
            {actionJobs.slice(0, 6).map((job: any) => {
              const assignment = job.assignment;
              const isAssigned = assignment?.status === 'assigned';
              const isAccepted = assignment?.status === 'accepted';
              const busy = busyAssignmentId === assignment?.id;

              return (
                <article
                  key={job.id}
                  className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-[11px] font-bold text-amber-400">{job.referenceNo}</p>
                      <h3 className="mt-0.5 truncate text-sm font-bold text-slate-100">{job.title}</h3>
                      <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <CalendarDays className="h-3 w-3" /> {formatPlannedDate(job.plannedDate)}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Truck className="h-3 w-3" /> {assignment?.vehicleCode || '-'}
                        </span>
                      </p>
                    </div>
                    <Badge variant={assignmentBadgeVariant(assignment?.status)} className="shrink-0">
                      {assignmentStatusLabel(assignment?.status)}
                    </Badge>
                  </div>

                  <p className="text-[11px] text-slate-400">
                    Pelanggan: <span className="font-semibold text-slate-200">{job.customerName || 'Tugas Internal'}</span>
                    <span className="mx-2 text-slate-600">·</span>
                    {stopProgressLabel(job.completedStops, job.totalStops)}
                  </p>

                  <div className="flex flex-wrap items-center gap-2">
                    {(isAssigned || isAccepted) && (
                      <Button
                        type="button"
                        data-confirm-action=""
                        size="sm"
                        disabled={busy}
                        onClick={() => (isAssigned ? handleAccept(assignment.id) : handleStartTrip(assignment.id))}
                        className={`h-9 flex-1 text-xs font-bold ${
                          isAssigned
                            ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                            : 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                        }`}
                      >
                        {isAssigned ? <CheckCircle2 className="mr-1.5 h-4 w-4" /> : <Navigation className="mr-1.5 h-4 w-4" />}
                        {busy ? 'Memproses...' : isAssigned ? 'Terima Tugas' : 'Mulai Perjalanan'}
                      </Button>
                    )}
                    <Link href={`/my-jobs/${job.id}`}>
                      <Button size="sm" variant="outline" className="h-9 border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700">
                        Detail
                      </Button>
                    </Link>
                    <Link
                      href={`/report-incident?jobId=${job.id}${
                        assignment?.vehicleId ? `&vehicleId=${assignment.vehicleId}` : ''
                      }`}
                      className="inline-flex h-9 items-center gap-1 rounded-md px-2 text-[11px] font-semibold text-rose-400 hover:text-rose-300"
                    >
                      <AlertTriangle className="h-3.5 w-3.5" /> Laporkan
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Completed today / other */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-100">Selesai Hari Ini</h2>
          <Link
            href="/riwayat"
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 hover:text-amber-300"
          >
            Riwayat Perjalanan <ArrowRight className="h-3 w-3" />
          </Link>
        </div>

        {isLoading ? (
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 text-center text-xs text-slate-500">
            Memuat riwayat hari ini...
          </div>
        ) : completedTodayJobs.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 text-center text-xs text-slate-500">
            Belum ada tugas selesai dengan tanggal rencana hari ini.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
            {completedTodayJobs.slice(0, 6).map((job: any) => (
              <Link
                key={job.id}
                href={`/my-jobs/${job.id}`}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 text-xs transition-colors hover:border-slate-700 hover:bg-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold text-slate-100">{job.title}</p>
                  <p className="mt-0.5 font-mono text-[10px] text-slate-500">{job.referenceNo}</p>
                </div>
                <span className="shrink-0 text-[11px] text-slate-400">
                  {stopProgressLabel(job.completedStops, job.totalStops)}
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
