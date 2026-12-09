'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from '@/components/ui/table';
import { apiFetch } from '@/lib/api-client';
import type { TrendDay } from '@/components/dashboard/operations-trend';
import {
  ClipboardList,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Truck,
  ArrowRight,
  TrendingUp,
  MapPin,
  ShieldAlert,
} from 'lucide-react';

const OperationsTrend = dynamic(() => import('@/components/dashboard/operations-trend').then((m) => m.OperationsTrend), { ssr: false });

export default function OperatorDashboardPage() {
  const [jobs, setJobs] = useState<any[]>([]);
  const [incidents, setIncidents] = useState<any[]>([]);
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [summary, setSummary] = useState<any | null>(null);
  const [loadError, setLoadError] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [trend, setTrend] = useState<{ days: TrendDay[]; timezone: string; generatedAt: string } | null>(null);

  useEffect(() => {
    async function loadData() {
      try {
        const [jobsRes, incRes, vehRes, summaryRes, trendRes] = await Promise.all([
          apiFetch('/jobs'),
          apiFetch('/incidents?status=open&page=1&limit=4'),
          apiFetch('/map/vehicles'),
          apiFetch('/dashboard/summary'),
          apiFetch('/dashboard/trend').catch(() => null),
        ]);

        setJobs(jobsRes?.data || jobsRes || []);
        setIncidents(incRes?.data || incRes || []);
        setVehicles(vehRes?.data || vehRes || []);
        setSummary(summaryRes?.data || summaryRes || null);
        if (trendRes) setTrend(trendRes?.data || trendRes);
        setLoadError('');
      } catch (err: any) {
        console.error('Failed to load dashboard data:', err);
        setLoadError(err?.message || 'Gagal memuat ringkasan operasi');
      } finally {
        setIsLoading(false);
      }
    }
    loadData();
    const interval = window.setInterval(loadData, 20000);
    return () => window.clearInterval(interval);
  }, []);

  const kpis = summary?.kpis;
  const totalJobs = kpis?.totalJobs ?? jobs.length;
  const completedJobs = kpis?.completedJobs ?? jobs.filter((j) => j.status === 'completed').length;
  const inProgressJobs = kpis?.inProgressJobs ?? jobs.filter((j) => j.status === 'in_progress').length;
  const openIncidents = kpis?.openIncidents ?? incidents.length;
  const activeVehicles = kpis?.activeVehicles ?? vehicles.filter((v) => v.activeTrip).length;
  const staleVehicles = kpis?.staleVehicles ?? vehicles.filter((v) => v.isStale && v.activeTrip).length;

  return (
    <div className="space-y-6">
      {/* Top Banner / Title */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-800 pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-100 flex items-center gap-2">
            <span>Ringkasan Operasi Armada</span>
            <span className="text-xs px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/30 font-mono font-medium">
              LIVE DISPATCH
            </span>
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Pantau status penugasan pengiriman, armada di lapangan, dan pengecualian operasional hari ini.
          </p>
        </div>

        <div className="flex items-center space-x-2">
          <Link href="/map">
            <Button size="sm" className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs shadow-lg shadow-amber-500/20">
              <MapPin className="w-3.5 h-3.5 mr-1.5" /> Buka Peta Live
            </Button>
          </Link>
        </div>
      </div>

      {loadError && (
        <div className="p-3 rounded-xl border border-rose-800/60 bg-rose-950/30 text-xs text-rose-200">
          {loadError}. Angka dashboard mungkin tidak lengkap; muat ulang halaman untuk mencoba lagi.
        </div>
      )}

      {summary?.period && (
        <p className="text-[11px] text-slate-500 font-mono">
          Periode KPI: {summary.period.dateFrom} s/d {summary.period.dateTo} ({summary.period.timezone})
        </p>
      )}

      {trend && <OperationsTrend days={trend.days} timezone={trend.timezone} generatedAt={trend.generatedAt} />}

      {/* 4 Summary Cards (Clean Report dark theme with gold icons) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="border-slate-800 bg-slate-900/80 backdrop-blur-md relative overflow-hidden group hover:border-slate-700 transition-colors">
          <div className="absolute top-0 left-0 right-0 h-1 bg-amber-500" />
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Tugas Hari Ini</CardTitle>
            <div className="p-2 rounded-lg bg-amber-500/10 text-amber-400">
              <ClipboardList className="w-4 h-4" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-extrabold text-slate-100 font-mono">{totalJobs}</div>
            <p className="text-xs text-slate-400 mt-1">
              <span className="text-amber-400 font-semibold">{inProgressJobs} berjalan</span> • {totalJobs - completedJobs - inProgressJobs} terjadwal
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-800 bg-slate-900/80 backdrop-blur-md relative overflow-hidden group hover:border-slate-700 transition-colors">
          <div className="absolute top-0 left-0 right-0 h-1 bg-emerald-500" />
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Tugas Selesai</CardTitle>
            <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-extrabold text-slate-100 font-mono">{completedJobs}</div>
            <p className="text-xs text-slate-400 mt-1">
              <span className="text-emerald-400 font-semibold">{totalJobs > 0 ? Math.round((completedJobs / totalJobs) * 100) : 0}%</span> completion rate
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-800 bg-slate-900/80 backdrop-blur-md relative overflow-hidden group hover:border-slate-700 transition-colors">
          <div className="absolute top-0 left-0 right-0 h-1 bg-sky-500" />
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Armada Bergerak</CardTitle>
            <div className="p-2 rounded-lg bg-sky-500/10 text-sky-400">
              <Truck className="w-4 h-4" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-extrabold text-slate-100 font-mono">{activeVehicles}</div>
            <p className="text-xs text-slate-400 mt-1">
              {staleVehicles > 0 ? (
                <span className="text-amber-400 font-semibold">{staleVehicles} terindikasi stale (&gt;2m)</span>
              ) : (
                <span className="text-emerald-400 font-semibold">Semua sinyal fresh</span>
              )}
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-800 bg-slate-900/80 backdrop-blur-md relative overflow-hidden group hover:border-slate-700 transition-colors">
          <div className="absolute top-0 left-0 right-0 h-1 bg-rose-500" />
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Insiden Terbuka</CardTitle>
            <div className="p-2 rounded-lg bg-rose-500/10 text-rose-400">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </CardHeader>
          <CardContent>
            <div className={`text-3xl font-extrabold font-mono ${openIncidents > 0 ? 'text-rose-400' : 'text-slate-100'}`}>
              {openIncidents}
            </div>
            <p className="text-xs text-slate-400 mt-1">
              {openIncidents > 0 ? 'Perlu tindakan operator segera' : 'Tidak ada anomali'}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Main Grid: Attention Table (2 cols) & Side Panel (1 col) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: 2 Cols Attention Table */}
        <div className="lg:col-span-2 space-y-6">
          <Card className="border-slate-800 bg-slate-900/80 backdrop-blur-md overflow-hidden">
            <CardHeader className="flex flex-row items-center justify-between border-b border-slate-800 pb-4">
              <div>
                <CardTitle className="text-sm font-bold text-slate-100">Tugas Yang Memerlukan Tindakan</CardTitle>
                <p className="text-xs text-slate-400 mt-0.5">Daftar penugasan aktif dan tertunda untuk hari ini</p>
              </div>
              <Link href="/jobs">
                <Button variant="ghost" size="sm" className="text-xs text-amber-400 hover:text-amber-300 hover:bg-slate-800">
                  Lihat Semua <ArrowRight className="w-3.5 h-3.5 ml-1" />
                </Button>
              </Link>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow className="border-slate-800 hover:bg-transparent">
                    <TableHead>No. Referensi</TableHead>
                    <TableHead>Judul & Pelanggan</TableHead>
                    <TableHead>Armada / Driver</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Stops</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isLoading ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center text-xs text-slate-400 py-8">
                        Memuat data tugas...
                      </TableCell>
                    </TableRow>
                  ) : jobs.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center text-xs text-slate-500 py-8">
                        Belum ada tugas operasional hari ini
                      </TableCell>
                    </TableRow>
                  ) : (
                    jobs.slice(0, 5).map((job) => (
                      <TableRow key={job.id} className="border-slate-800 hover:bg-slate-800/40">
                        <TableCell className="font-mono font-bold text-xs text-amber-400">
                          <Link href={`/jobs/${job.id}`} className="hover:underline">
                            {job.referenceNo}
                          </Link>
                        </TableCell>
                        <TableCell>
                          <div className="font-medium text-slate-200 text-xs">{job.title}</div>
                          <div className="text-[11px] text-slate-400">{job.customerName || 'Tugas Internal'}</div>
                        </TableCell>
                        <TableCell className="text-xs text-slate-300">
                          {job.assignment ? (
                            <div>
                              <div className="font-medium text-slate-200">{job.assignment.driverName}</div>
                              <div className="text-[11px] text-amber-400/80 font-mono">{job.assignment.vehicleCode}</div>
                            </div>
                          ) : (
                            <span className="italic text-slate-500">Belum diassign</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              job.status === 'completed'
                                ? 'success'
                                : job.status === 'in_progress'
                                ? 'default'
                                : 'secondary'
                            }
                          >
                            {job.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs text-slate-300 font-mono">
                          {job.completedStops} / {job.totalStops}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>

        {/* Right: 1 Col Incident Queue & Quick Access */}
        <div className="space-y-6">
          <Card className="border-slate-800 bg-slate-900/80 backdrop-blur-md">
            <CardHeader className="flex flex-row items-center justify-between border-b border-slate-800 pb-3">
              <CardTitle className="text-sm font-bold text-slate-100 flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4 text-rose-400" />
                <span>Antrean Insiden</span>
              </CardTitle>
              <Link href="/incidents">
                <Button variant="ghost" size="sm" className="text-xs text-rose-400 hover:text-rose-300 hover:bg-slate-800">
                  Triage
                </Button>
              </Link>
            </CardHeader>
            <CardContent className="pt-3">
              {incidents.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-400">
                  <CheckCircle2 className="w-7 h-7 mx-auto text-emerald-400 mb-2 opacity-80" />
                  Semua operasi berjalan normal tanpa anomali.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {incidents.slice(0, 4).map((inc) => (
                    <div key={inc.id} className="p-3 rounded-xl border border-rose-900/40 bg-rose-950/20 text-xs">
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-bold text-rose-300 uppercase text-[10px] tracking-wider">
                          {inc.type}
                        </span>
                        <Badge variant="destructive" className="text-[10px] py-0 px-1.5">
                          {inc.severity}
                        </Badge>
                      </div>
                      <p className="text-slate-300 text-xs">{inc.description}</p>
                      <div className="mt-2 text-[10px] text-slate-500 font-mono">
                        {inc.vehicle_code ? `Armada: ${inc.vehicle_code}` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="border-slate-800 bg-gradient-to-br from-slate-900 to-slate-900/90 p-5">
            <div className="flex items-center space-x-2 text-amber-400 font-bold text-sm mb-2">
              <MapPin className="w-4 h-4" />
              <span>Akses Peta Telematika</span>
            </div>
            <p className="text-xs text-slate-400 mb-4 leading-relaxed">
              Pantau lokasi presisi kendaraan, status pergerakan live, dan analisis keterlambatan secara interaktif.
            </p>
            <Link href="/map" className="block">
              <Button className="w-full bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs shadow-lg shadow-amber-500/20">
                Buka Peta Pelacakan <ArrowRight className="w-3.5 h-3.5 ml-1.5" />
              </Button>
            </Link>
          </Card>
        </div>
      </div>
    </div>
  );
}
