'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api-client';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Pagination } from '@/components/ui/pagination';
import { AlertTriangle, Plus, RefreshCw } from 'lucide-react';

interface IncidentRow {
  id: string; type: string; type_detail: string | null; severity: string; status: string;
  description: string; created_at: string; job_reference: string | null;
  vehicle_code: string | null; vehicle_plate: string | null;
}

export function IncidentListView({ operator }: { operator: boolean }) {
  const [incidents, setIncidents] = useState<IncidentRow[]>([]);
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const search = new URLSearchParams({ page: String(page), limit: '10' });
      if (filter !== 'all') search.set('status', filter);
      const result = await apiFetch<{ data: IncidentRow[]; meta: { total: number } }>(`/incidents?${search}`);
      setIncidents(result.data);
      setTotal(result.meta.total);
      setError('');
    } catch (cause: any) { setError(cause.message || 'Gagal memuat insiden.'); }
    finally { setLoading(false); }
  }, [filter, page]);
  useEffect(() => { void load(); }, [load]);

  const detailRoot = operator ? '/incidents' : '/my-incidents';

  return <div className="space-y-5 text-slate-100">
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
      <div><h1 className="flex items-center gap-2 text-2xl font-bold"><AlertTriangle className="h-6 w-6 text-rose-400" /> {operator ? 'Insiden Operasional' : 'Insiden Saya'}</h1>
        <p className="mt-1 text-sm text-slate-400">{operator ? 'Seluruh laporan pada organisasi aktif.' : 'Laporan yang Anda buat beserta status penanganannya.'}</p></div>
      <div className="flex gap-2"><Button type="button" variant="outline" onClick={load} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" /> Segarkan</Button>
        {!operator && <Link href="/report-incident" className="inline-flex items-center rounded-lg bg-amber-500 px-4 text-sm font-bold text-slate-950 hover:bg-amber-400"><Plus className="mr-1 h-4 w-4" /> Lapor kendala</Link>}</div>
    </div>
    <div className="flex flex-wrap gap-2">{['all', 'open', 'acknowledged', 'resolved'].map(status =>
      <button key={status} type="button" onClick={() => { setPage(1); setFilter(status); }}
        className={`rounded-lg border px-3 py-1.5 text-xs capitalize ${filter === status ? 'border-amber-400 bg-amber-500 text-slate-950' : 'border-slate-700 bg-slate-800 text-slate-300'}`}>{status === 'all' ? 'Semua' : status}</button>)}</div>
    {error && <p role="alert" className="rounded-lg border border-rose-700 bg-rose-950/40 p-4 text-sm text-rose-200">{error}</p>}
    <Card className="border-slate-800 bg-slate-900"><CardContent className="p-0">
      {loading ? <p role="status" className="p-6 text-slate-400">Memuat insiden...</p>
        : incidents.length === 0 ? <p className="p-6 text-slate-400">Belum ada insiden pada filter ini.</p>
        : <div className="divide-y divide-slate-800">{incidents.map(item => <Link key={item.id} href={`${detailRoot}/${item.id}`} className="block p-4 hover:bg-slate-800/70 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 flex-1">
              <p className="font-semibold text-slate-100">{item.type_detail || item.type}</p>
              <p className="mt-1 line-clamp-2 text-sm text-slate-300">{item.description}</p>
              <p className="mt-2 text-xs text-slate-400">{item.vehicle_code ? `${item.vehicle_code}${item.vehicle_plate ? ` · ${item.vehicle_plate}` : ''}` : item.job_reference || 'Belum ada armada'} · {new Date(item.created_at).toLocaleString('id-ID')}</p>
            </div><div className="flex gap-2"><Badge variant={item.status === 'resolved' ? 'success' : item.status === 'open' ? 'destructive' : 'default'}>{item.status}</Badge><Badge variant={['critical', 'high'].includes(item.severity) ? 'destructive' : 'secondary'}>{item.severity}</Badge></div></div>
          </Link>)}</div>}
    </CardContent></Card>
    <Pagination totalItems={total} itemsPerPage={10} currentPage={page} onPageChange={setPage} />
  </div>;
}
