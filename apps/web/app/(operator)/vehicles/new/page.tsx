'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { CreateVehicleSchema } from '@fleetops/contracts';
import { apiFetch, ApiError } from '@/lib/api-client';
import { useToast } from '@/components/ui/notification';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ArrowLeft, Camera, MapPin, Search, Star, Trash2, Truck } from 'lucide-react';

const PoolPickerMap = dynamic(() => import('@/components/fleet-map/pool-picker-map').then((m) => m.PoolPickerMap), { ssr: false });

type Angle = 'front' | 'rear' | 'side' | 'interior' | 'other';
type SelectedPhoto = { id: string; file: File; url: string; angle: Angle };
const photoLimit = { count: 6, bytes: 5 * 1024 * 1024 };
const inputClass = 'border-slate-700 bg-slate-800 text-slate-100 placeholder:text-slate-500';
const labelClass = 'mb-1 block text-sm font-medium text-slate-300';
const sectionClass = 'rounded-xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6';

export default function NewVehiclePage() {
  const confirm = useConfirm();
  const router = useRouter();
  const { success: toastSuccess, error: toastError } = useToast();
  const [fields, setFields] = useState<Record<string, string>>({ code: '', plateNumber: '', vehicleType: '', brand: '', model: '', productionYear: '', chassisNumber: '', engineNumber: '', capacityValue: '', capacityUnit: '', poolLocation: '', initialOdometer: '', operationalNotes: '', registrationExpiresOn: '', inspectionExpiresOn: '', insuranceExpiresOn: '' });
  const [photos, setPhotos] = useState<SelectedPhoto[]>([]);
  const [poolPoint, setPoolPoint] = useState<{ latitude: number; longitude: number } | null>(null);
  const [searchingPool, setSearchingPool] = useState(false);
  const [primaryId, setPrimaryId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [authorized, setAuthorized] = useState(false);
  const submittingRef = useRef(false);
  const poolSearchRef = useRef(0);
  const objectUrls = useRef<string[]>([]);

  useEffect(() => {
    apiFetch<{ activeMembership: { roleCode: string } }>('/me')
      .then((profile) => {
        if (['admin','operator'].includes(profile.activeMembership.roleCode)) setAuthorized(true);
        else router.replace('/vehicles');
      })
      .catch(() => router.replace('/login'));
  }, [router]);

  useEffect(() => () => { objectUrls.current.forEach((url) => URL.revokeObjectURL(url)); }, []);
  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    const onClick = (event: MouseEvent) => {
      const anchor = (event.target as HTMLElement).closest('a[href]') as HTMLAnchorElement | null;
      if (anchor && anchor.origin === window.location.origin && anchor.pathname !== window.location.pathname && !anchor.hasAttribute('download') && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        event.stopPropagation();
        void confirm({ message: 'Perubahan armada belum disimpan. Tinggalkan halaman?', confirmLabel: 'Tinggalkan halaman' }).then((approved) => { if (approved) { setDirty(false); router.push(anchor.pathname + anchor.search + anchor.hash); } });
      }
    };
    // Browser Back uses history navigation and does not trigger beforeunload in Next.js.
    window.history.pushState({ vehicleFormGuard: true }, '', window.location.href);
    const onPopState = () => {
      void confirm({ message: 'Perubahan armada belum disimpan. Tinggalkan halaman?', confirmLabel: 'Tinggalkan halaman' }).then((approved) => {
      if (approved) {
        window.removeEventListener('popstate', onPopState);
        setDirty(false);
        window.history.back();
      } else {
        window.history.pushState({ vehicleFormGuard: true }, '', window.location.href);
      }
      });
    };
    window.addEventListener('beforeunload', beforeUnload);
    window.addEventListener('popstate', onPopState);
    document.addEventListener('click', onClick, true);
    return () => { window.removeEventListener('beforeunload', beforeUnload); window.removeEventListener('popstate', onPopState); document.removeEventListener('click', onClick, true); };
  }, [dirty, confirm, router]);

  const update = (key: string, value: string) => { setFields((previous) => ({ ...previous, [key]: value })); if (key === 'poolLocation') { poolSearchRef.current++; setSearchingPool(false); setPoolPoint(null); } setDirty(true); };
  const findPool = async () => {
    const address = fields.poolLocation.trim();
    if (address.length < 8) { toastError('Masukkan alamat pool minimal 8 karakter'); return; }
    const request = ++poolSearchRef.current;
    setSearchingPool(true);
    try {
      const found = await apiFetch<{ latitude: number; longitude: number }>(`/customers/geocode?address=${encodeURIComponent(address)}`);
      if (request === poolSearchRef.current) { setPoolPoint({ latitude: found.latitude, longitude: found.longitude }); setDirty(true); }
    } catch (error: any) { if (request === poolSearchRef.current) toastError(error.message || 'Alamat belum ditemukan. Pilih titik di peta.'); }
    finally { if (request === poolSearchRef.current) setSearchingPool(false); }
  };
  const input = (key: string, label: string, options: { type?: string; placeholder?: string; required?: boolean; maxLength?: number; min?: number; max?: number; step?: string } = {}) =>
    <div><label htmlFor={key} className={labelClass}>{label}{options.required ? ' *' : ''}</label><Input id={key} value={fields[key]} onChange={(event) => update(key, event.target.value)} className={inputClass} {...options} /></div>;

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const next = Array.from(list);
    if (photos.length + next.length > photoLimit.count) { toastError('Maksimal 6 foto per armada'); return; }
    if (next.some((file) => !['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > photoLimit.bytes || file.size === 0)) { toastError('Foto harus JPEG, PNG, atau WebP dan maksimal 5 MB'); return; }
    const added = next.map((file) => { const url = URL.createObjectURL(file); objectUrls.current.push(url); return { id: crypto.randomUUID(), file, url, angle: 'other' as Angle }; });
    setPhotos((current) => [...current, ...added]);
    if (!primaryId && added[0]) setPrimaryId(added[0].id);
    setDirty(true);
  };
  const removePhoto = (id: string) => {
    const current = photos.find((photo) => photo.id === id);
    if (current) URL.revokeObjectURL(current.url);
    const remaining = photos.filter((photo) => photo.id !== id);
    setPhotos(remaining);
    if (primaryId === id) setPrimaryId(remaining[0]?.id || null);
    setDirty(true);
  };
  const replacePhoto = (id: string, file?: File) => {
    if (!file) return;
    if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > photoLimit.bytes || !file.size) { toastError('Foto harus JPEG, PNG, atau WebP dan maksimal 5 MB'); return; }
    const url = URL.createObjectURL(file); objectUrls.current.push(url);
    setPhotos((current) => current.map((photo) => { if (photo.id !== id) return photo; URL.revokeObjectURL(photo.url); return { ...photo, file, url }; }));
    setDirty(true);
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submittingRef.current) return;
    const candidate: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(fields)) if (value.trim()) candidate[key] = ['productionYear','capacityValue','initialOdometer'].includes(key) ? Number(value) : value;
    if (candidate.initialOdometer !== undefined) candidate.odometerUnit = 'km';
    if (poolPoint) { candidate.poolLatitude = poolPoint.latitude; candidate.poolLongitude = poolPoint.longitude; }
    const checked = CreateVehicleSchema.safeParse(candidate);
    if (!checked.success) { toastError(checked.error.issues[0]?.message || 'Periksa data armada'); return; }
    submittingRef.current = true; setSubmitting(true);
    try {
      const form = new FormData();
      for (const [key, value] of Object.entries(checked.data)) if (value !== undefined && value !== null) form.append(key, String(value));
      photos.forEach((photo) => form.append('photos', photo.file));
      form.append('photoAngles', JSON.stringify(photos.map((photo) => photo.angle)));
      if (primaryId) form.append('primaryPhotoIndex', String(photos.findIndex((photo) => photo.id === primaryId)));
      const created = await apiFetch<{ id: string; code: string }>('/vehicles', { method: 'POST', body: form });
      setDirty(false);
      toastSuccess(`Armada ${created.code} berhasil disimpan`);
      router.replace(`/vehicles/${created.id}?created=1`);
    } catch (error: any) {
      const issue = error instanceof ApiError ? error.details?.issues?.[0]?.message : null;
      toastError(issue || error.message || 'Gagal menyimpan armada');
    } finally { submittingRef.current = false; setSubmitting(false); }
  };

  if (!authorized) return <div className="py-16 text-center text-slate-400">Memeriksa izin armada...</div>;
  return <form onSubmit={save} className="mx-auto max-w-5xl space-y-6 pb-12 text-slate-100">
    <div className="flex flex-col gap-4 border-b border-slate-800 pb-5 sm:flex-row sm:items-start sm:justify-between">
      <div><nav className="mb-2 text-sm text-slate-400"><Link href="/vehicles" className="hover:text-amber-400">Armada</Link> / <span className="text-slate-200">Tambah Armada</span></nav>
        <h1 className="flex items-center gap-2 text-2xl font-bold"><Truck className="h-6 w-6 text-amber-400" />Tambah Armada</h1>
        <p className="mt-1 text-sm text-slate-400">Armada langsung tersedia setelah server menyimpan data.</p></div>
      <Button type="button" variant="outline" onClick={async () => { if (!dirty || await confirm({ message: 'Perubahan armada belum disimpan. Tinggalkan halaman?', confirmLabel: 'Tinggalkan halaman' })) { setDirty(false); router.push('/vehicles'); } }}><ArrowLeft className="mr-2 h-4 w-4" />Kembali</Button>
    </div>

    <section className={sectionClass}><h2 className="mb-4 text-lg font-semibold">Identitas kendaraan</h2><div className="grid gap-4 sm:grid-cols-2">
      {input('code','Kode armada',{ required: true, maxLength: 50, placeholder: 'TRK-08' })}
      {input('plateNumber','Nomor plat polisi',{ maxLength: 30, placeholder: 'B 9876 NUA' })}
      <div><label htmlFor="vehicleType" className={labelClass}>Jenis kendaraan</label><select id="vehicleType" value={fields.vehicleType} onChange={(event) => update('vehicleType', event.target.value)} className={`h-10 w-full rounded-md border px-3 ${inputClass}`}><option value="">Pilih jenis (opsional)</option><option value="truck">Truk</option><option value="van">Van</option><option value="pickup">Pickup</option><option value="motorcycle">Motor</option><option value="other">Lainnya</option></select></div>
      {input('productionYear','Tahun kendaraan',{ type: 'number', min: 1900, max: new Date().getFullYear() + 1 })}
      {input('brand','Merek',{ maxLength: 80, placeholder: 'Toyota' })}{input('model','Model',{ maxLength: 80, placeholder: 'HiAce' })}
      {input('chassisNumber','Nomor rangka (terbatas)',{ maxLength: 80 })}{input('engineNumber','Nomor mesin (terbatas)',{ maxLength: 80 })}
    </div></section>

    <section className={sectionClass}><h2 className="mb-4 text-lg font-semibold">Informasi operasional</h2><div className="grid gap-4 sm:grid-cols-2">
      {input('capacityValue','Kapasitas angkut',{ type: 'number', min: 0.01, max: 1000000, step: '0.01' })}
      <div><label htmlFor="capacityUnit" className={labelClass}>Satuan kapasitas</label><select id="capacityUnit" value={fields.capacityUnit} onChange={(event) => update('capacityUnit',event.target.value)} className={`h-10 w-full rounded-md border px-3 ${inputClass}`}><option value="">Pilih satuan</option><option value="kg">kg</option><option value="ton">ton</option></select></div>
      <div><label htmlFor="poolLocation" className={labelClass}>Lokasi / pool awal</label><div className="flex gap-2"><Input id="poolLocation" value={fields.poolLocation} onChange={(event) => update('poolLocation', event.target.value)} maxLength={160} placeholder="Nama atau alamat pool" className={inputClass} /><Button type="button" variant="outline" disabled={searchingPool} onClick={findPool}><Search className="mr-1 h-4 w-4" />{searchingPool ? 'Mencari...' : 'Cari'}</Button></div></div>
      {input('initialOdometer','Odometer awal (km)',{ type: 'number', min: 0, max: 10000000, step: '0.1' })}
      <div className="space-y-2 sm:col-span-2"><p className="text-sm text-slate-400">Cari alamat atau klik peta untuk memilih titik pool. Setelah memilih titik, isi nama atau alamat pool. Titik ini adalah lokasi awal, bukan posisi GPS kendaraan.</p>
        <PoolPickerMap point={poolPoint} onSelect={(latitude, longitude) => { poolSearchRef.current++; setSearchingPool(false); setPoolPoint({ latitude, longitude }); setDirty(true); }} />
        {poolPoint && <div className="flex flex-wrap items-center gap-3 text-xs text-amber-300"><span className="inline-flex items-center gap-1"><MapPin className="h-4 w-4" />Titik pool terpilih: {poolPoint.latitude.toFixed(6)}, {poolPoint.longitude.toFixed(6)}</span><a href={`https://www.google.com/maps/search/?api=1&query=${poolPoint.latitude},${poolPoint.longitude}`} target="_blank" rel="noopener noreferrer" className="underline">Lihat di Google Maps</a><button type="button" className="underline" onClick={() => { setPoolPoint(null); setDirty(true); }}>Hapus titik</button></div>}
      </div>
      <div className="sm:col-span-2"><label htmlFor="operationalNotes" className={labelClass}>Catatan operasional</label><textarea id="operationalNotes" value={fields.operationalNotes} onChange={(event) => update('operationalNotes',event.target.value)} maxLength={1000} rows={3} className={`w-full rounded-md border p-3 ${inputClass}`} /></div>
    </div></section>

    <section className={sectionClass}><h2 className="mb-1 flex items-center gap-2 text-lg font-semibold"><Camera className="h-5 w-5 text-amber-400" />Foto armada</h2>
      <p className="mb-4 text-sm text-slate-400">Maksimal 6 foto; JPEG, PNG, atau WebP; maksimal 5 MB per foto. Foto disimpan privat oleh server.</p>
      <label className="inline-flex cursor-pointer items-center rounded-md border border-dashed border-amber-500/60 px-4 py-3 text-sm text-amber-300 hover:bg-amber-500/10">Pilih foto<input type="file" multiple accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => { addFiles(event.target.files); event.target.value = ''; }} /></label>
      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{photos.map((photo) => <div key={photo.id} className="overflow-hidden rounded-lg border border-slate-700 bg-slate-800">
        <img src={photo.url} alt={`Pratinjau ${photo.file.name}`} className="h-40 w-full object-cover" /><div className="space-y-2 p-3">
          <p className="truncate text-xs text-slate-300">{photo.file.name}</p>
          <select aria-label="Sudut foto" value={photo.angle} onChange={(event) => { setPhotos((current) => current.map((item) => item.id === photo.id ? { ...item, angle: event.target.value as Angle } : item)); setDirty(true); }} className={`h-9 w-full rounded-md border px-2 text-sm ${inputClass}`}><option value="other">Lainnya</option><option value="front">Depan</option><option value="rear">Belakang</option><option value="side">Samping</option><option value="interior">Interior</option></select>
          <div className="flex flex-wrap gap-2"><button type="button" onClick={() => { setPrimaryId(photo.id); setDirty(true); }} className={`flex items-center gap-1 rounded px-2 py-1 text-xs ${primaryId === photo.id ? 'bg-amber-500 text-slate-950' : 'bg-slate-700 text-slate-200'}`}><Star className="h-3 w-3" />{primaryId === photo.id ? 'Foto utama' : 'Jadikan utama'}</button>
            <label className="cursor-pointer rounded bg-slate-700 px-2 py-1 text-xs">Ganti<input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => { replacePhoto(photo.id,event.target.files?.[0]); event.target.value = ''; }} /></label>
            <button type="button" onClick={() => removePhoto(photo.id)} className="flex items-center gap-1 rounded bg-rose-900/50 px-2 py-1 text-xs text-rose-200"><Trash2 className="h-3 w-3" />Hapus</button></div>
        </div></div>)}</div>
    </section>

    <section className={sectionClass}><h2 className="mb-1 text-lg font-semibold">Kelengkapan opsional</h2><p className="mb-4 text-sm text-slate-400">Isi tanggal yang relevan untuk kendaraan ini.</p><div className="grid gap-4 sm:grid-cols-3">
      {input('registrationExpiresOn','STNK berlaku sampai',{ type: 'date' })}{input('inspectionExpiresOn','KIR berlaku sampai',{ type: 'date' })}{input('insuranceExpiresOn','Asuransi berlaku sampai',{ type: 'date' })}
    </div></section>

    <div className="flex justify-end border-t border-slate-800 pt-5"><Button type="submit" disabled={submitting} className="w-full bg-amber-500 font-bold text-slate-950 hover:bg-amber-400 sm:w-auto">{submitting ? 'Menyimpan...' : 'Simpan Armada'}</Button></div>
  </form>;
}
