'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Pagination, usePagination } from '@/components/ui/pagination';
import { apiFetch } from '@/lib/api-client';
import { useToast } from '@/components/ui/notification';
import {
  Check,
  X,
  Navigation,
  ArrowRight,
  Truck,
  MapPin,
  AlertTriangle,
  Search,
  Calendar,
  RefreshCw,
  ListFilter,
  ChevronDown,
  SlidersHorizontal,
} from 'lucide-react';
import {
  assignmentBadgeVariant,
  assignmentStatusLabel,
  formatPlannedDate,
  jobBadgeVariant,
  jobStatusLabel,
  notifyDriverJobsChanged,
  stopProgressLabel,
} from '@/components/driver/labels';

const JOB_STATUS_OPTIONS = [
  { value: 'all', label: 'Semua status tugas' },
  { value: 'draft', label: 'Draft' },
  { value: 'scheduled', label: 'Terjadwal' },
  { value: 'in_progress', label: 'Sedang berjalan' },
  { value: 'completed', label: 'Selesai' },
  { value: 'canceled', label: 'Dibatalkan' },
];

const ASSIGNMENT_STATUS_OPTIONS = [
  { value: 'all', label: 'Semua status penugasan' },
  { value: 'assigned', label: 'Belum diterima' },
  { value: 'accepted', label: 'Diterima' },
  { value: 'in_progress', label: 'Trip berjalan' },
  { value: 'completed', label: 'Penugasan selesai' },
  { value: 'rejected', label: 'Ditolak' },
  { value: 'canceled', label: 'Penugasan dibatalkan' },
];

const PROGRESS_OPTIONS = [
  { value: 'all', label: 'Semua progres stop' },
  { value: 'none', label: 'Belum ada stop selesai' },
  { value: 'partial', label: 'Sebagian stop selesai' },
  { value: 'complete', label: 'Semua stop selesai' },
];

const SORT_OPTIONS = [
  { value: 'planned_desc', label: 'Tanggal rencana terbaru' },
  { value: 'planned_asc', label: 'Tanggal rencana terlama' },
  { value: 'created_desc', label: 'Terbaru dibuat' },
  { value: 'created_asc', label: 'Terlama dibuat' },
];

const CATEGORY_TABS = [
  { value: 'all', label: 'Semua' },
  { value: 'assigned', label: 'Perlu Respons' },
  { value: 'accepted', label: 'Siap Berangkat' },
  { value: 'in_progress', label: 'Berlangsung' },
  { value: 'completed', label: 'Selesai' },
];

const PAGE_SIZE_OPTIONS = [6, 8, 12, 24];
const FILTER_SELECT_CLASS =
  'w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 h-9 text-xs text-slate-100 focus:outline-none focus:border-amber-400';
const JOB_PAGE_LIMIT = 100;
// Batas aman pengambilan cursor: 5 x 100 tugas. Driver normalnya hanya memiliki
// beberapa penugasan sehingga umumnya cukup satu permintaan saja.
const MAX_JOB_PAGES = 5;

interface JobFilters {
  search: string;
  status: string;
  assignmentStatus: string;
  progress: string;
  vehicleId: string;
  dateFrom: string;
  dateTo: string;
  sort: string;
}

const EMPTY_FILTERS: JobFilters = {
  search: '',
  status: 'all',
  assignmentStatus: 'all',
  progress: 'all',
  vehicleId: 'all',
  dateFrom: '',
  dateTo: '',
  sort: 'planned_desc',
};

function toDateInput(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export default function DriverMyJobsPage() {
  const router = useRouter();
  const { success: toastSuccess, error: toastError } = useToast();
  const [jobs, setJobs] = useState<any[]>([]);
  const [serverTotal, setServerTotal] = useState(0);
  const [vehicleOptions, setVehicleOptions] = useState<{ id: string; code: string }[]>([]);
  const [filters, setFilters] = useState<JobFilters>(EMPTY_FILTERS);
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isFilterActive = useMemo(
    () =>
      filters.search.trim() !== '' ||
      filters.status !== 'all' ||
      filters.assignmentStatus !== 'all' ||
      filters.progress !== 'all' ||
      filters.vehicleId !== 'all' ||
      filters.dateFrom !== '' ||
      filters.dateTo !== '' ||
      filters.sort !== EMPTY_FILTERS.sort,
    [filters]
  );

  const rememberVehicleOptions = useCallback((list: any[]) => {
    setVehicleOptions((prev) => {
      const map = new Map(prev.map((item) => [item.id, item]));
      list.forEach((job) => {
        const assignment = job?.assignment;
        if (assignment?.vehicleId && assignment?.vehicleCode) {
          map.set(assignment.vehicleId, {
            id: assignment.vehicleId,
            code: assignment.vehicleCode,
          });
        }
      });
      return Array.from(map.values()).sort((a, b) => a.code.localeCompare(b.code));
    });
  }, []);

  // Debounce pencarian teks agar API tidak dibanjiri pada setiap ketikan.
  useEffect(() => {
    const timeout = setTimeout(() => setDebouncedSearch(filters.search.trim()), 350);
    return () => clearTimeout(timeout);
  }, [filters.search]);

  const loadJobs = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const baseParams = new URLSearchParams();
      baseParams.set('limit', String(JOB_PAGE_LIMIT));
      baseParams.set('sort', filters.sort);
      if (debouncedSearch) baseParams.set('search', debouncedSearch);
      if (filters.status !== 'all') baseParams.set('status', filters.status);
      if (filters.assignmentStatus !== 'all') {
        baseParams.set('assignmentStatus', filters.assignmentStatus);
      }
      if (filters.progress !== 'all') baseParams.set('progress', filters.progress);
      if (filters.vehicleId !== 'all') baseParams.set('vehicleId', filters.vehicleId);
      if (filters.dateFrom) baseParams.set('dateFrom', filters.dateFrom);
      if (filters.dateTo) baseParams.set('dateTo', filters.dateTo);

      const collected: any[] = [];
      let cursor: string | null = null;
      let total = 0;

      for (let page = 0; page < MAX_JOB_PAGES; page++) {
        const params = new URLSearchParams(baseParams);
        if (cursor) params.set('cursor', cursor);

        const res: any = await apiFetch(`/jobs?${params.toString()}`);
        const list: any[] = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : [];
        collected.push(...list);
        total = Number(res?.meta?.total ?? collected.length);
        cursor = res?.meta?.nextCursor ?? null;

        if (!cursor || list.length === 0) break;
      }

      setJobs(collected);
      setServerTotal(total);
      rememberVehicleOptions(collected);
    } catch (err: any) {
      console.error('Failed to load my jobs:', err);
      const message = err.message || 'Gagal memuat daftar penugasan';
      setError(message);
      toastError(message);
    } finally {
      setIsLoading(false);
    }
  }, [debouncedSearch, filters, rememberVehicleOptions, toastError]);

  useEffect(() => {
    loadJobs();
  }, [loadJobs]);

  // Pagination reusable (komponen + hook yang sudah dipakai halaman operator)
  // di atas hasil filter yang sudah disaring di server.
  const { data: paginatedJobs, pagination, setPage, setItemsPerPage } = usePagination(jobs, 8);

  // Setiap perubahan filter selalu kembali ke halaman pertama.
  useEffect(() => {
    setPage(1);
  }, [
    debouncedSearch,
    filters.assignmentStatus,
    filters.dateFrom,
    filters.dateTo,
    filters.progress,
    filters.sort,
    filters.status,
    filters.vehicleId,
    setPage,
  ]);

  const updateFilter = (patch: Partial<JobFilters>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
  };

  const resetFilters = () => setFilters(EMPTY_FILTERS);

  const handleAccept = async (assignmentId: string) => {
    try {
      await apiFetch(`/assignments/${assignmentId}/accept`, { method: 'POST' });
      toastSuccess('Penugasan berhasil diterima! Silakan mulai trip saat siap.');
      notifyDriverJobsChanged();
      await loadJobs();
    } catch (err: any) {
      toastError(err.message || 'Gagal menerima tugas');
    }
  };

  const handleRejectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectingId || !rejectReason.trim()) {
      toastError('Alasan penolakan tugas wajib diisi');
      return;
    }

    setIsSubmitting(true);
    try {
      await apiFetch(`/assignments/${rejectingId}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: rejectReason.trim() }),
      });
      toastSuccess('Penugasan berhasil ditolak dan dicatat ke dispatcher');
      setRejectingId(null);
      setRejectReason('');
      notifyDriverJobsChanged();
      await loadJobs();
    } catch (err: any) {
      toastError(err.message || 'Gagal menolak tugas');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleStartTrip = async (assignmentId: string) => {
    try {
      const res = await apiFetch(`/assignments/${assignmentId}/start-trip`, { method: 'POST' });
      const tripId = res?.tripId || res?.data?.tripId;
      toastSuccess('Trip perjalanan dimulai! Mengaktifkan telematika GPS...');
      notifyDriverJobsChanged();
      router.push(`/trip?tripId=${tripId}`);
    } catch (err: any) {
      toastError(err.message || 'Gagal memulai trip perjalanan');
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-800 pb-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-slate-100">
              <Truck className="h-6 w-6 text-amber-400" />
              <span>Tugas Saya</span>
            </h1>
            <p className="mt-1 text-xs text-slate-400">
              Seluruh penugasan yang dialokasikan untuk akun pengemudi Anda.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => loadJobs()}
            disabled={isLoading}
            className="h-9 shrink-0 border-slate-700 bg-slate-800 text-xs font-semibold text-slate-200 hover:bg-slate-700"
          >
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            Muat Ulang
          </Button>
        </div>

        <div className="mt-4 flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Kategori tugas">
          {CATEGORY_TABS.map((tab) => {
            const active = filters.assignmentStatus === tab.value;
            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => updateFilter({ assignmentStatus: tab.value })}
                className={`shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                  active
                    ? 'border-amber-400/50 bg-amber-500/15 text-amber-300'
                    : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {error && jobs.length > 0 && (
        <div className="rounded-xl border border-rose-800/60 bg-rose-950/30 p-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Filter utama: pencarian, status, tanggal. Filter lain di panel terpisah. */}
      <Card className="border-slate-800 bg-slate-900/80 backdrop-blur-md">
        <CardContent className="space-y-3 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-slate-400">
              <ListFilter className="h-4 w-4 text-amber-400" /> Filter Tugas
            </span>
            <span className="text-[11px] text-slate-500">
              <span className="font-semibold text-amber-400">{serverTotal}</span> tugas cocok · dimuat{' '}
              {jobs.length} tugas
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-4">
            <div className="relative md:col-span-2 xl:col-span-2">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <Input
                value={filters.search}
                onChange={(e) => updateFilter({ search: e.target.value })}
                placeholder="Cari no. tugas, judul, pelanggan..."
                aria-label="Cari tugas"
                className="h-10 border-slate-700 bg-slate-800 pl-9 text-xs text-slate-100 placeholder:text-slate-500"
              />
            </div>

            <select
              value={filters.status}
              onChange={(e) => updateFilter({ status: e.target.value })}
              aria-label="Filter status tugas"
              className={FILTER_SELECT_CLASS}
            >
              {JOB_STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1.5">
              <Input
                type="date"
                value={filters.dateFrom}
                onChange={(e) => updateFilter({ dateFrom: e.target.value })}
                aria-label="Tanggal rencana dari"
                className="h-10 border-slate-700 bg-slate-800 text-xs text-slate-100"
              />
              <span className="shrink-0 text-slate-500">s/d</span>
              <Input
                type="date"
                value={filters.dateTo}
                onChange={(e) => updateFilter({ dateTo: e.target.value })}
                aria-label="Tanggal rencana sampai"
                className="h-10 border-slate-700 bg-slate-800 text-xs text-slate-100"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-slate-800 pt-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const today = toDateInput(new Date());
                updateFilter({ dateFrom: today, dateTo: today });
              }}
              className="h-8 border-slate-700 bg-slate-800 text-[11px] text-slate-200 hover:bg-slate-700"
            >
              <Calendar className="mr-1 h-3.5 w-3.5" /> Hari Ini
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowMoreFilters((value) => !value)}
              aria-expanded={showMoreFilters}
              aria-controls="driver-more-filters"
              className="h-8 border-slate-700 bg-slate-800 text-[11px] text-slate-200 hover:bg-slate-700"
            >
              <SlidersHorizontal className="mr-1 h-3.5 w-3.5" /> Filter lainnya
              <ChevronDown
                className={`ml-1 h-3.5 w-3.5 transition-transform ${showMoreFilters ? 'rotate-180' : ''}`}
              />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={resetFilters}
              disabled={!isFilterActive}
              className="h-8 border-slate-700 bg-slate-800 text-[11px] text-slate-200 hover:bg-slate-700 disabled:opacity-40"
            >
              <RefreshCw className="mr-1 h-3.5 w-3.5" /> Reset
            </Button>
          </div>

          {showMoreFilters && (
            <div
              id="driver-more-filters"
              className="grid grid-cols-1 gap-2.5 rounded-xl border border-slate-800 bg-slate-950/40 p-3 sm:grid-cols-2 xl:grid-cols-4"
            >
              <label className="space-y-1">
                <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Status penugasan
                </span>
                <select
                  value={filters.assignmentStatus}
                  onChange={(e) => updateFilter({ assignmentStatus: e.target.value })}
                  className={FILTER_SELECT_CLASS}
                >
                  {ASSIGNMENT_STATUS_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Progres stop
                </span>
                <select
                  value={filters.progress}
                  onChange={(e) => updateFilter({ progress: e.target.value })}
                  className={FILTER_SELECT_CLASS}
                >
                  {PROGRESS_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Armada
                </span>
                <select
                  value={filters.vehicleId}
                  onChange={(e) => updateFilter({ vehicleId: e.target.value })}
                  className={FILTER_SELECT_CLASS}
                >
                  <option value="all">Semua armada</option>
                  {vehicleOptions.map((vehicle) => (
                    <option key={vehicle.id} value={vehicle.id}>
                      {vehicle.code}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Urutkan
                </span>
                <select
                  value={filters.sort}
                  onChange={(e) => updateFilter({ sort: e.target.value })}
                  className={FILTER_SELECT_CLASS}
                >
                  {SORT_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </CardContent>
      </Card>

      {isLoading ? (
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-12 text-center text-xs text-slate-400">
          <RefreshCw className="mx-auto mb-2 h-5 w-5 animate-spin text-amber-400" />
          Memeriksa tugas pengemudi Anda...
        </div>
      ) : error && jobs.length === 0 ? (
        <div className="rounded-xl border border-rose-800/60 bg-rose-950/30 p-8 text-center text-xs text-rose-200">
          <AlertTriangle className="mx-auto mb-2 h-7 w-7 text-rose-400" />
          <p className="font-semibold">Daftar tugas gagal dimuat</p>
          <p className="mt-1 text-rose-200/80">{error}</p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => loadJobs()}
            className="mt-4 border-rose-700/60 bg-rose-950/30 text-rose-200 hover:bg-rose-900/40"
          >
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Coba Lagi
          </Button>
        </div>
      ) : jobs.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-12 text-center text-xs text-slate-400">
          <Truck className="mx-auto mb-2 h-9 w-9 text-slate-600" />
          {isFilterActive ? (
            <>
              <p className="text-sm font-semibold text-slate-200">
                Tidak ada tugas yang cocok dengan filter
              </p>
              <p className="mt-1 text-slate-500">
                Ubah kriteria filter atau kembalikan ke kondisi awal untuk melihat seluruh tugas.
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={resetFilters}
                className="mt-4 border-slate-700 bg-slate-800 text-xs font-semibold text-slate-200 hover:bg-slate-700"
              >
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Reset Filter
              </Button>
            </>
          ) : (
            <>
              <p className="text-sm font-semibold text-slate-200">
                Tidak ada tugas aktif atau terjadwal
              </p>
              <p className="mt-1 text-slate-500">
                Anda dapat bersiap atau menunggu dispatcher mengalokasikan penugasan baru.
              </p>
            </>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          {paginatedJobs.map((job) => {
            const assignment = job.assignment;
            const hasActiveAssignment =
              assignment?.status === 'assigned' ||
              assignment?.status === 'accepted' ||
              assignment?.status === 'in_progress';
            const tripHref = assignment?.tripId ? `/trip?tripId=${assignment.tripId}` : '/trip';
            const canContinueTrip =
              assignment?.status === 'in_progress' &&
              Boolean(assignment?.tripId) &&
              !assignment?.tripEndedAt;

            return (
              <article
                key={job.id}
                className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4 text-xs transition-colors hover:border-slate-700"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-mono text-[11px] font-bold text-amber-400">{job.referenceNo}</p>
                    <h2 className="mt-0.5 truncate text-sm font-bold text-slate-100">{job.title}</h2>
                    <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3 w-3" /> {formatPlannedDate(job.plannedDate)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Truck className="h-3 w-3" /> {assignment?.vehicleCode || '-'}
                      </span>
                    </p>
                  </div>
                  <Badge
                    variant={
                      assignment
                        ? assignmentBadgeVariant(assignment.status)
                        : jobBadgeVariant(job.status)
                    }
                    className="shrink-0"
                  >
                    {assignment
                      ? assignmentStatusLabel(assignment.status)
                      : jobStatusLabel(job.status)}
                  </Badge>
                </div>

                <div className="grid grid-cols-1 gap-1.5 rounded-lg border border-slate-800 bg-slate-950/35 px-3 py-2.5 text-[11px] sm:grid-cols-2">
                  <p className="min-w-0 truncate text-slate-400">
                    Pelanggan:{' '}
                    <span className="font-semibold text-slate-200">
                      {job.customerName || 'Tugas Internal'}
                    </span>
                  </p>
                  <p className="flex items-center gap-1 text-slate-400 sm:justify-end">
                    <MapPin className="h-3 w-3 shrink-0" />
                    <span className="font-semibold text-slate-200">
                      {stopProgressLabel(job.completedStops, job.totalStops)}
                    </span>
                  </p>
                </div>

                {assignment?.status === 'in_progress' && assignment?.tripEndedAt && (
                  <p className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                    Trip sudah ditutup pada{' '}
                    {new Date(assignment.tripEndedAt).toLocaleString('id-ID')}. GPS nonaktif sampai
                    dispatcher mengalokasikan trip baru.
                  </p>
                )}

                {assignment?.status === 'in_progress' && !assignment?.tripId && (
                  <p className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                    ID trip belum tersedia pada data penugasan. Muat ulang daftar sebelum membuka
                    pelacakan.
                  </p>
                )}

                {assignment && !hasActiveAssignment && assignment.status !== 'in_progress' && (
                  <p className="text-[11px] text-slate-500">
                    Penugasan sudah berakhir. Detail dan riwayat stop tetap dapat dibuka.
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  {assignment?.status === 'assigned' && (
                    <Button
                      size="sm"
                      data-confirm-action=""
                      onClick={() => handleAccept(assignment.id)}
                      className="h-9 min-w-[140px] flex-1 bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-500"
                    >
                      <Check className="mr-1.5 h-4 w-4" /> Terima Tugas
                    </Button>
                  )}

                  {assignment?.status === 'accepted' && (
                    <Button
                      size="sm"
                      data-confirm-action=""
                      onClick={() => handleStartTrip(assignment.id)}
                      className="h-9 min-w-[160px] flex-1 bg-amber-500 text-xs font-bold text-slate-950 shadow-lg shadow-amber-500/20 hover:bg-amber-400"
                    >
                      <Navigation className="mr-1.5 h-4 w-4" /> Mulai Perjalanan
                    </Button>
                  )}

                  {canContinueTrip && (
                    <Link href={tripHref} className="min-w-[170px] flex-1">
                      <Button
                        size="sm"
                        className="h-9 w-full bg-amber-500 text-xs font-bold text-slate-950 shadow-lg shadow-amber-500/20 hover:bg-amber-400"
                      >
                        <Navigation className="mr-1.5 h-4 w-4" /> Lanjutkan Perjalanan
                      </Button>
                    </Link>
                  )}

                  {assignment?.status === 'assigned' && (
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => setRejectingId(assignment.id)}
                      className="h-9 text-xs font-semibold"
                    >
                      <X className="mr-1.5 h-3.5 w-3.5" /> Tolak
                    </Button>
                  )}

                  <Link href={`/my-jobs/${job.id}`}>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-9 border-slate-700 bg-slate-800 text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
                    >
                      <ArrowRight className="mr-1 h-3.5 w-3.5" /> Detail Tugas
                    </Button>
                  </Link>

                  <Link
                    href={`/report-incident?jobId=${job.id}${
                      assignment?.vehicleId ? `&vehicleId=${assignment.vehicleId}` : ''
                    }`}
                    className="inline-flex h-9 items-center gap-1 rounded-md px-2 text-[11px] font-semibold text-rose-400 transition-colors hover:text-rose-300"
                  >
                    <AlertTriangle className="h-3.5 w-3.5" /> Laporkan
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {!isLoading && jobs.length > 0 && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 flex flex-col sm:flex-row sm:items-center sm:justify-between">
          <Pagination
            className="border-t-0 sm:flex-1"
            totalItems={pagination.totalItems}
            itemsPerPage={pagination.itemsPerPage}
            currentPage={pagination.page}
            onPageChange={setPage}
          />
          <div className="flex items-center gap-2 px-4 pb-3 sm:pb-0 sm:pr-4 text-[11px] text-slate-400">
            <label htmlFor="job-page-size" className="whitespace-nowrap">
              Baris per halaman
            </label>
            <select
              id="job-page-size"
              value={pagination.itemsPerPage}
              onChange={(e) => setItemsPerPage(Number(e.target.value))}
              className={`${FILTER_SELECT_CLASS} w-auto h-8`}
            >
              {PAGE_SIZE_OPTIONS.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* Reject Modal */}
      {rejectingId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4 animate-in fade-in-0 duration-200">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl max-w-sm w-full p-6 space-y-4 text-slate-100">
            <h3 className="font-bold text-slate-100 text-base">Alasan Penolakan Tugas</h3>
            <p className="text-xs text-slate-400">
              Penolakan penugasan membutuhkan keterangan alasan resmi untuk audit dispatcher armada.
            </p>
            <form onSubmit={handleRejectSubmit} className="space-y-4 text-xs">
              <textarea
                required
                rows={3}
                placeholder="Kendaraan kendala mesin / sakit / jalan terputus..."
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-800 p-3 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-amber-400"
              />
              <div className="flex justify-end space-x-2 pt-2 border-t border-slate-800">
                <Button type="button" variant="outline" size="sm" onClick={() => setRejectingId(null)} className="border-slate-700 text-slate-300">
                  Batal
                </Button>
                <Button type="submit" variant="destructive" size="sm" disabled={isSubmitting} className="font-bold">
                  {isSubmitting ? 'Memproses...' : 'Konfirmasi Tolak'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
