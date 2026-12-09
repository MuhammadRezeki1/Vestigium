'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from '@/components/ui/table';
import { Pagination, usePagination } from '@/components/ui/pagination';
import { apiFetch } from '@/lib/api-client';
import { useToast } from '@/components/ui/notification';
import {
  ClipboardList,
  Plus,
  Search,
  Filter,
  ArrowRight,
  Truck,
  MapPin,
  Calendar,
  X,
  Clock,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';

export default function OperatorJobsPage() {
  const { success: toastSuccess, error: toastError } = useToast();
  const [jobs, setJobs] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [canManage, setCanManage] = useState(false);

  const loadJobs = async () => {
    setIsLoading(true);
    try {
      const res = await apiFetch('/jobs');
      const list = res?.data || res || [];
      setJobs(Array.isArray(list) ? list : []);
    } catch (err: any) {
      console.error('Failed to load jobs:', err);
      toastError(err.message || 'Gagal memuat daftar penugasan');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadJobs();
    apiFetch<{ activeMembership: { roleCode: string } }>('/me')
      .then((profile) => setCanManage(['admin', 'operator'].includes(profile.activeMembership.roleCode)))
      .catch(() => setCanManage(false));
  }, []);

  // Filtered jobs
  const filteredJobs = jobs.filter((j) => {
    const matchSearch =
      (j.referenceNo && j.referenceNo.toLowerCase().includes(search.toLowerCase())) ||
      (j.title && j.title.toLowerCase().includes(search.toLowerCase())) ||
      (j.customerName && j.customerName.toLowerCase().includes(search.toLowerCase()));

    const matchStatus = statusFilter === 'all' || j.status === statusFilter;
    return matchSearch && matchStatus;
  });

  // Reusable Pagination Hook
  const { data: paginatedJobs, pagination, setPage } = usePagination(filteredJobs, 8);

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'completed':
        return <Badge variant="success">completed</Badge>;
      case 'in_progress':
        return <Badge variant="default" className="bg-sky-500 text-slate-950 font-bold">in_progress</Badge>;
      case 'scheduled':
        return <Badge variant="warning">scheduled</Badge>;
      case 'failed':
      case 'cancelled':
        return <Badge variant="destructive">{status}</Badge>;
      default:
        return <Badge variant="secondary">{status}</Badge>;
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-100 flex items-center gap-2">
            <ClipboardList className="w-6 h-6 text-amber-400" />
            <span>Manajemen Tugas & Penugasan Armada</span>
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Kelola rute pengiriman, alokasi armada dan pengemudi, serta lacak status penyelesaian per stop.
          </p>
        </div>

        {canManage && <Link href="/jobs/new">
          <Button
            className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs h-9 shadow-lg shadow-amber-500/20"
          >
            <Plus className="w-4 h-4 mr-1.5" /> Buat Tugas Baru
          </Button>
        </Link>}
      </div>

      {/* Filter and Search Bar */}
      <Card className="border-slate-800 bg-slate-900/80 backdrop-blur-md">
        <CardContent className="p-4 flex flex-col md:flex-row gap-3 items-center justify-between">
          <div className="relative w-full md:w-80">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              placeholder="Cari no referensi, judul, atau pelanggan..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 h-9 text-xs bg-slate-800/90 border-slate-700 text-slate-100 placeholder:text-slate-500"
            />
          </div>

          <div className="flex items-center gap-2 w-full md:w-auto overflow-x-auto pb-1 md:pb-0">
            <span className="text-xs text-slate-400 flex items-center gap-1 font-medium whitespace-nowrap">
              <Filter className="w-3.5 h-3.5 text-amber-400" /> Filter Status:
            </span>
            {['all', 'draft', 'scheduled', 'in_progress', 'completed'].map((st) => (
              <button
                key={st}
                onClick={() => {
                  setStatusFilter(st);
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                  statusFilter === st
                    ? 'bg-amber-500 text-slate-950 font-bold shadow-sm'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700 border border-slate-700/60'
                }`}
              >
                {st === 'all' ? 'Semua' : st.replace('_', ' ')}
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Main Data Table */}
      <Card className="border-slate-800 bg-slate-900/80 backdrop-blur-md overflow-hidden">
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow className="border-slate-800 hover:bg-transparent">
                <TableHead>No. Referensi</TableHead>
                <TableHead>Judul & Pelanggan</TableHead>
                <TableHead>Tanggal Rencana</TableHead>
                <TableHead>Armada / Driver</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Kemajuan Stop</TableHead>
                <TableHead className="text-right">Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-center py-12 text-slate-400 text-xs">
                    <div className="w-6 h-6 border-2 border-amber-400 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                    Memuat data tugas armada...
                  </TableCell>
                </TableRow>
              ) : paginatedJobs.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-center py-12 text-slate-400 text-xs">
                    <ClipboardList className="w-8 h-8 text-slate-600 mx-auto mb-2" />
                    Tidak ada tugas yang sesuai dengan kriteria pencarian.
                  </TableCell>
                </TableRow>
              ) : (
                paginatedJobs.map((job) => (
                  <TableRow key={job.id} className="border-slate-800/80 hover:bg-slate-800/50">
                    <TableCell className="font-mono font-bold text-xs text-amber-400">
                      <Link href={`/jobs/${job.id}`} className="hover:underline flex items-center gap-1">
                        {job.referenceNo}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <div className="font-semibold text-slate-100 text-xs">{job.title}</div>
                      <div className="text-[11px] text-slate-400">{job.customerName || 'Tugas Internal'}</div>
                    </TableCell>
                    <TableCell className="text-xs text-slate-300 font-mono">
                      {job.plannedDate || '-'}
                    </TableCell>
                    <TableCell className="text-xs text-slate-300">
                      {job.assignment ? (
                        <div>
                          <div className="font-medium text-slate-200">{job.assignment.driverName}</div>
                          <div className="text-[11px] text-amber-400/80 font-mono">{job.assignment.vehicleCode}</div>
                        </div>
                      ) : (
                        <span className="text-slate-500 italic">Belum diassign</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {getStatusBadge(job.status)}
                    </TableCell>
                    <TableCell className="text-xs text-slate-300">
                      <span className="font-semibold text-slate-100">{job.completedStops || 0}</span> / {job.totalStops || 0} stop
                    </TableCell>
                    <TableCell className="text-right">
                      <Link href={`/jobs/${job.id}`}>
                        <Button size="sm" variant="outline" className="h-7 text-xs border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200">
                          Detail <ArrowRight className="w-3.5 h-3.5 ml-1" />
                        </Button>
                      </Link>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>

          {/* Reusable Uniform Pagination */}
          <Pagination
            totalItems={pagination.totalItems}
            itemsPerPage={pagination.itemsPerPage}
            currentPage={pagination.page}
            onPageChange={setPage}
          />
        </CardContent>
      </Card>

    </div>
  );
}
