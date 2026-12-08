'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from '@/components/ui/table';
import { apiFetch } from '@/lib/api-client';
import { useToast } from '@/components/ui/notification';
import { Plus, Truck, Search } from 'lucide-react';

interface VehicleRow {
  id: string; code: string; plateNumber: string | null; status: string;
  vehicleType: string | null; brand: string | null; model: string | null;
  primaryPhotoUrl: string | null; createdAt: string;
}

export default function OperatorVehiclesPage() {
  const { error: toastError } = useToast();
  const [vehicles, setVehicles] = useState<VehicleRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [canManage, setCanManage] = useState(false);

  useEffect(() => {
    apiFetch<{ activeMembership: { roleCode: string } }>('/me')
      .then((profile) => setCanManage(['admin','operator'].includes(profile.activeMembership.roleCode)))
      .catch(() => setCanManage(false));
  }, []);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsLoading(true);
      try {
        const list = await apiFetch<VehicleRow[]>(`/vehicles?search=${encodeURIComponent(search)}`);
        if (!cancelled) setVehicles(list);
      } catch (err: any) {
        if (!cancelled) toastError(err.message || 'Gagal memuat data armada');
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }, search ? 250 : 0);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [search, toastError]);

  return <div className="space-y-6">
    <div className="flex flex-col gap-4 border-b border-slate-800 pb-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-100"><Truck className="h-6 w-6 text-amber-400" />Manajemen Armada Kendaraan</h1>
        <p className="mt-1 text-xs text-slate-400">Daftar armada, foto, dan status operasional organisasi Anda.</p>
      </div>
      {canManage && <Button asChild className="bg-amber-500 font-bold text-slate-950 hover:bg-amber-400"><Link href="/vehicles/new"><Plus className="mr-2 h-4 w-4" />Tambah Armada</Link></Button>}
    </div>
    <Card className="overflow-hidden border-slate-800 bg-slate-900/80">
      <div className="flex flex-col gap-3 border-b border-slate-800 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full max-w-sm"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cari kode atau plat..." className="border-slate-700 bg-slate-800 pl-9 text-slate-100" />
        </div>
        <span className="text-xs text-slate-400">Total terdaftar: <b className="text-amber-400">{vehicles.length}</b></span>
      </div>
      <CardContent className="p-0"><div className="overflow-x-auto"><Table>
        <TableHeader><TableRow className="border-slate-800"><TableHead>Armada</TableHead><TableHead>Plat</TableHead><TableHead>Jenis / model</TableHead><TableHead>Status</TableHead><TableHead>Didaftarkan</TableHead></TableRow></TableHeader>
        <TableBody>{isLoading ? <TableRow><TableCell colSpan={5} className="py-12 text-center text-slate-400">Memuat armada...</TableCell></TableRow>
          : vehicles.length === 0 ? <TableRow><TableCell colSpan={5} className="py-12 text-center text-slate-400">Tidak ada armada yang cocok.</TableCell></TableRow>
          : vehicles.map((vehicle) => <TableRow key={vehicle.id} className="border-slate-800 hover:bg-slate-800/40">
            <TableCell><Link href={`/vehicles/${vehicle.id}`} className="flex items-center gap-3 font-bold text-amber-400 hover:underline">
              {vehicle.primaryPhotoUrl ? <img src={vehicle.primaryPhotoUrl} alt={`Foto ${vehicle.code}`} className="h-12 w-16 rounded-md object-cover" /> : <span className="flex h-12 w-16 items-center justify-center rounded-md bg-slate-800"><Truck className="h-5 w-5 text-slate-500" /></span>}
              {vehicle.code}</Link></TableCell>
            <TableCell className="font-mono text-xs text-slate-300">{vehicle.plateNumber || '—'}</TableCell>
            <TableCell className="text-xs text-slate-300">{[vehicle.vehicleType,vehicle.brand,vehicle.model].filter(Boolean).join(' · ') || '—'}</TableCell>
            <TableCell><Badge variant={vehicle.status === 'available' ? 'success' : vehicle.status === 'in_service' ? 'default' : 'destructive'}>{vehicle.status}</Badge></TableCell>
            <TableCell className="text-xs text-slate-400">{new Date(vehicle.createdAt).toLocaleDateString('id-ID')}</TableCell>
          </TableRow>)}</TableBody>
      </Table></div></CardContent>
    </Card>
  </div>;
}
