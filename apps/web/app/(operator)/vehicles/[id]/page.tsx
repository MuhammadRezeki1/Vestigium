'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useParams } from 'next/navigation';
import { apiFetch } from '@/lib/api-client';
import { useToast } from '@/components/ui/notification';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ArrowLeft, Camera, Star, Trash2, Truck } from 'lucide-react';

const PoolPickerMap = dynamic(() => import('@/components/fleet-map/pool-picker-map').then((m) => m.PoolPickerMap), { ssr: false });

interface VehiclePhoto { id: string; angle: string; isPrimary: boolean; url: string; width: number; height: number }
interface VehicleDetail {
  id: string; code: string; plateNumber: string | null; status: string; vehicleType: string | null;
  brand: string | null; model: string | null; productionYear: number | null;
  chassisNumber?: string | null; engineNumber?: string | null; capacityValue: number | null; capacityUnit: string | null;
  poolLocation: string | null; poolLatitude: number | null; poolLongitude: number | null; initialOdometer: number | null; odometerUnit: string | null;
  operationalNotes: string | null; registrationExpiresOn: string | null; inspectionExpiresOn: string | null;
  insuranceExpiresOn: string | null; photos: VehiclePhoto[];
}
const formatValue = (value: unknown) => value === null || value === undefined || value === '' ? '—' : String(value);

export default function VehicleDetailPage() {
  const confirm = useConfirm();
  const { id } = useParams<{ id: string }>();
  const { success: toastSuccess, error: toastError } = useToast();
  const [vehicle, setVehicle] = useState<VehicleDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [angle, setAngle] = useState('other');
  const [canManage, setCanManage] = useState(false);
  useEffect(() => {
    apiFetch<{ activeMembership: { roleCode: string } }>('/me')
      .then((profile) => setCanManage(['admin','operator'].includes(profile.activeMembership.roleCode)))
      .catch(() => setCanManage(false));
  }, []);
  const load = useCallback(async () => {
    try { setVehicle(await apiFetch<VehicleDetail>(`/vehicles/${id}`)); }
    catch (error: any) { toastError(error.message || 'Gagal memuat armada'); }
  }, [id, toastError]);
  useEffect(() => { load(); }, [load]);

  const upload = async (file?: File) => {
    if (!file || busy) return;
    if (!['image/jpeg','image/png','image/webp'].includes(file.type) || !file.size || file.size > 5 * 1024 * 1024) { toastError('Foto harus JPEG, PNG, atau WebP dan maksimal 5 MB'); return; }
    setBusy(true);
    try {
      const form = new FormData(); form.append('photo',file); form.append('angle',angle);
      await apiFetch(`/vehicles/${id}/photos`, { method: 'POST', body: form });
      await load(); toastSuccess('Foto tersimpan');
    } catch (error: any) { toastError(error.message || 'Gagal mengunggah foto'); }
    finally { setBusy(false); }
  };
  const setPrimary = async (photoId: string) => {
    if (busy) return; setBusy(true);
    try { await apiFetch(`/vehicles/${id}/photos/${photoId}/primary`, { method: 'PATCH', body: '{}' }); await load(); toastSuccess('Foto utama diperbarui'); }
    catch (error: any) { toastError(error.message || 'Gagal mengubah foto utama'); }
    finally { setBusy(false); }
  };
  const remove = async (photoId: string) => {
    if (busy || !await confirm({ message: 'Hapus foto armada ini?', confirmLabel: 'Hapus foto', danger: true })) return; setBusy(true);
    try { await apiFetch(`/vehicles/${id}/photos/${photoId}`, { method: 'DELETE' }); await load(); toastSuccess('Foto dihapus'); }
    catch (error: any) { toastError(error.message || 'Gagal menghapus foto'); }
    finally { setBusy(false); }
  };

  if (!vehicle) return <div className="py-16 text-center text-slate-400">Memuat detail armada...</div>;
  const detail = (label: string, value: unknown) => <div><dt className="text-xs text-slate-400">{label}</dt><dd className="mt-1 break-words text-sm text-slate-100">{formatValue(value)}</dd></div>;
  return <div className="mx-auto max-w-5xl space-y-6 pb-12 text-slate-100">
    <div className="flex flex-col gap-4 border-b border-slate-800 pb-5 sm:flex-row sm:items-start sm:justify-between">
      <div><nav className="mb-2 text-sm text-slate-400"><Link href="/vehicles" className="hover:text-amber-400">Armada</Link> / <span className="text-slate-200">{vehicle.code}</span></nav>
        <h1 className="flex items-center gap-2 text-2xl font-bold"><Truck className="h-6 w-6 text-amber-400" />{vehicle.code}</h1>
        <div className="mt-2"><Badge variant={vehicle.status === 'available' ? 'success' : vehicle.status === 'in_service' ? 'default' : 'destructive'}>{vehicle.status}</Badge></div></div>
      <Button asChild variant="outline"><Link href="/vehicles"><ArrowLeft className="mr-2 h-4 w-4" />Kembali ke daftar</Link></Button>
    </div>
    <section className="rounded-xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6"><h2 className="mb-4 text-lg font-semibold">Identitas kendaraan</h2><dl className="grid gap-4 sm:grid-cols-3">
      {detail('Kode armada',vehicle.code)}{detail('Nomor plat',vehicle.plateNumber)}{detail('Jenis',vehicle.vehicleType)}
      {detail('Merek',vehicle.brand)}{detail('Model',vehicle.model)}{detail('Tahun',vehicle.productionYear)}
      {'chassisNumber' in vehicle && detail('Nomor rangka',vehicle.chassisNumber)}
      {'engineNumber' in vehicle && detail('Nomor mesin',vehicle.engineNumber)}
    </dl></section>
    <section className="rounded-xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6"><h2 className="mb-4 text-lg font-semibold">Operasional dan kelengkapan</h2><dl className="grid gap-4 sm:grid-cols-3">
      {detail('Kapasitas',vehicle.capacityValue === null ? null : `${vehicle.capacityValue} ${vehicle.capacityUnit}`)}
      {detail('Pool awal',vehicle.poolLocation)}{detail('Odometer awal',vehicle.initialOdometer === null ? null : `${vehicle.initialOdometer} ${vehicle.odometerUnit}`)}
      {detail('STNK berlaku sampai',vehicle.registrationExpiresOn)}{detail('KIR berlaku sampai',vehicle.inspectionExpiresOn)}{detail('Asuransi berlaku sampai',vehicle.insuranceExpiresOn)}
      <div className="sm:col-span-3">{detail('Catatan',vehicle.operationalNotes)}</div>
    </dl></section>
    {vehicle.poolLatitude !== null && vehicle.poolLongitude !== null && <section className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6"><h2 className="text-lg font-semibold">Titik pool awal</h2><p className="text-sm text-slate-300">{vehicle.poolLocation}</p><PoolPickerMap point={{ latitude: vehicle.poolLatitude, longitude: vehicle.poolLongitude }} /><a href={`https://www.google.com/maps/search/?api=1&query=${vehicle.poolLatitude},${vehicle.poolLongitude}`} target="_blank" rel="noopener noreferrer" className="inline-block text-sm text-amber-300 underline">Buka di Google Maps</a><p className="text-xs text-slate-400">Lokasi awal kendaraan; bukan posisi GPS terkini.</p></section>}
    <section className="rounded-xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6"><h2 className="mb-4 flex items-center gap-2 text-lg font-semibold"><Camera className="h-5 w-5 text-amber-400" />Foto armada</h2>
      <p className="mb-4 text-sm text-slate-400">{vehicle.photos.length}/6 foto. JPEG, PNG, atau WebP; maksimal 5 MB.</p>
      {canManage && <div className="mb-4 flex flex-wrap gap-2"><select value={angle} onChange={(event) => setAngle(event.target.value)} className="rounded-md border border-slate-700 bg-slate-800 px-3 text-sm"><option value="other">Lainnya</option><option value="front">Depan</option><option value="rear">Belakang</option><option value="side">Samping</option><option value="interior">Interior</option></select>
        <label className={`cursor-pointer rounded-md border border-amber-500/60 px-4 py-2 text-sm text-amber-300 ${busy || vehicle.photos.length >= 6 ? 'pointer-events-none opacity-50' : ''}`}>Tambah foto<input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy || vehicle.photos.length >= 6} onChange={(event) => { upload(event.target.files?.[0]); event.target.value = ''; }} /></label></div>}
      {vehicle.photos.length === 0 ? <p className="text-sm text-slate-400">Belum ada foto.</p> : <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{vehicle.photos.map((photo) => <div key={photo.id} className="overflow-hidden rounded-lg border border-slate-700 bg-slate-800"><img src={photo.url} alt={`Foto ${photo.angle} ${vehicle.code}`} className="h-44 w-full object-cover" /><div className="space-y-2 p-3"><p className="text-sm text-slate-200">{photo.angle}{photo.isPrimary ? ' · Foto utama' : ''}</p>{canManage && <div className="flex gap-2"><button type="button" data-confirm-action="" data-confirm-message="Jadikan foto utama?" disabled={busy || photo.isPrimary} onClick={() => setPrimary(photo.id)} className="flex items-center gap-1 rounded bg-slate-700 px-2 py-1 text-xs disabled:opacity-50"><Star className="h-3 w-3" />Utama</button><button type="button" disabled={busy} onClick={() => remove(photo.id)} className="flex items-center gap-1 rounded bg-rose-900/50 px-2 py-1 text-xs text-rose-200 disabled:opacity-50"><Trash2 className="h-3 w-3" />Hapus</button></div>}</div></div>)}</div>}
    </section>
  </div>;
}
