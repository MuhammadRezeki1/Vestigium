'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  History,
  RefreshCw,
  Truck,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Pagination, usePagination } from '@/components/ui/pagination';
import { apiFetch } from '@/lib/api-client';
import { useToast } from '@/components/ui/notification';
import {
  assignmentBadgeVariant,
  assignmentStatusLabel,
  formatPlannedDate,
  stopProgressLabel,
} from '@/components/driver/labels';

const HISTORY_STATUSES = ['completed', 'canceled', 'rejected'];

export default function DriverHistoryPage() {
  const { error: toastError } = useToast();
  const [jobs, setJobs] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  const loadHistory = useCallback(async () => {
    setIsLoading(true);
    setError('');

    try {
      const responses: any[] = await Promise.all(
        HISTORY_STATUSES.map((status) =>
          apiFetch(`/jobs?assignmentStatus=${status}&limit=100&sort=planned_desc`)
        )
      );

      const byId = new Map<string, any>();
      responses.forEach((res) => {
        const list: any[] = Array.isArray(res?.data) ? res.data : [];
        list.forEach((job) => {
          if (!job?.id) return;
          if (!byId.has(job.id)) byId.set(job.id, job);
        });
      });

      const combined = Array.from(byId.values()).sort((a, b) => {
        const dateDiff = String(b.plannedDate || '').localeCompare(String(a.plannedDate || ''));
        if (dateDiff !== 0) return dateDiff;
        return String(b.id).localeCompare(String(a.id));
      });

      setJobs(combined);
    } catch (err: any) {
      console.error('Failed to load driver history:', err);
      setError(err?.message || 'Gagal memuat riwayat perjalanan.');
      toastError(err?.message || 'Gagal memuat riwayat perjalanan');
    } finally {
      setIsLoading(false);
    }
  }, [toastError]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const sortedJobs = useMemo(() => jobs, [jobs]);
  const { data: paginatedJobs, pagination, setPage } = usePagination(sortedJobs, 8);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-slate-800 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-slate-100">
            <History className="h-6 w-6 text-amber-400" />
            Riwayat Perjalanan
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Tugas dan penugasan yang telah berakhir, termasuk yang selesai, dibatalkan, atau ditolak.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={loadHistory}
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
            onClick={loadHistory}
            className="shrink-0 border-rose-700/60 bg-rose-950/30 text-rose-200 hover:bg-rose-900/40"
          >
            Coba Lagi
          </Button>
        </div>
      )}

      {isLoading ? (
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-12 text-center text-xs text-slate-400">
          <RefreshCw className="mx-auto mb-2 h-5 w-5 animate-spin text-amber-400" />
          Memuat riwayat perjalanan...
        </div>
      ) : jobs.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-12 text-center text-xs text-slate-400">
          <History className="mx-auto mb-2 h-8 w-8 text-slate-600" />
          <p className="font-semibold text-slate-200">Belum ada riwayat perjalanan</p>
          <p className="mt-1 text-slate-500">
            Tugas yang telah selesai atau berakhir akan tampil di halaman ini.
          </p>
          <Link href="/my-jobs" className="mt-4 inline-block">
            <Button size="sm" className="bg-amber-500 text-xs font-bold text-slate-950 hover:bg-amber-400">
              Buka Tugas Saya
            </Button>
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          {paginatedJobs.map((job: any) => {
            const assignment = job.assignment;
            const endedAt = assignment?.tripEndedAt;
            return (
              <article
                key={job.id}
                className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 text-xs"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] font-bold text-amber-400">
                        {job.referenceNo}
                      </span>
                      <Badge variant={assignmentBadgeVariant(assignment?.status)}>
                        {assignmentStatusLabel(assignment?.status)}
                      </Badge>
                    </div>
                    <h2 className="mt-1 truncate text-sm font-bold text-slate-100">{job.title}</h2>
                    <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <CalendarDays className="h-3 w-3" /> {formatPlannedDate(job.plannedDate)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Truck className="h-3 w-3" /> {assignment?.vehicleCode || '-'}
                      </span>
                      <span>{job.customerName || 'Tugas Internal'}</span>
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <span className="rounded-lg border border-slate-800 bg-slate-800/60 px-2.5 py-1 text-[10px] font-semibold text-slate-300">
                      {stopProgressLabel(job.completedStops, job.totalStops)}
                    </span>
                    <Link href={`/my-jobs/${job.id}`}>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 border-slate-700 bg-slate-800 text-[11px] text-slate-200 hover:bg-slate-700"
                      >
                        Detail Tugas
                      </Button>
                    </Link>
                    <Link
                      href={`/report-incident?jobId=${job.id}${
                        assignment?.vehicleId ? `&vehicleId=${assignment.vehicleId}` : ''
                      }`}
                      className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-[11px] font-semibold text-rose-400 hover:text-rose-300"
                    >
                      <AlertTriangle className="h-3.5 w-3.5" /> Laporkan
                    </Link>
                  </div>
                </div>

                {endedAt && (
                  <p className="mt-3 flex items-center gap-1.5 border-t border-slate-800 pt-2.5 text-[10px] text-slate-500">
                    <CheckCircle2 className="h-3 w-3 text-emerald-400/80" />
                    Trip berakhir {new Date(endedAt).toLocaleString('id-ID')}
                  </p>
                )}
              </article>
            );
          })}

          <div className="rounded-xl border border-slate-800 bg-slate-900/60">
            <Pagination
              className="border-t-0"
              totalItems={pagination.totalItems}
              itemsPerPage={pagination.itemsPerPage}
              currentPage={pagination.page}
              onPageChange={setPage}
            />
          </div>
        </div>
      )}
    </div>
  );
}
