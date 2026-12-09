'use client';

import React, { useEffect, useState, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { apiFetch } from '@/lib/api-client';
import { notifyMapChanged } from '@/lib/map-refresh';
import { CreateCustomerSchema, UpdateCustomerSchema, CreateJobSchema } from '@fleetops/contracts';
import { useToast } from '@/components/ui/notification';
import { useConfirm } from '@/components/ui/confirm-dialog';
import {
  ArrowLeft,
  Plus,
  Trash2,
  Save,
  MapPin,
  ClipboardList,
  Building2,
  Calendar,
  Layers,
  CheckCircle2,
  Truck,
  UserCheck,
  User,
  Package,
} from 'lucide-react';

// Dynamic import for MapLibre (client-only)
const StopPickerMap = dynamic(
  () => import('@/components/fleet-map/stop-picker-map').then((m) => m.StopPickerMap),
  {
    ssr: false,
    loading: () => (
      <div className="h-80 w-full rounded-xl border border-slate-700 bg-slate-900 flex flex-col items-center justify-center text-slate-400 text-xs gap-2">
        <div className="w-6 h-6 rounded-full border-2 border-amber-400 border-t-transparent animate-spin" />
        <span>Memuat Peta Pemilih Lokasi...</span>
      </div>
    ),
  }
);

const DEFAULT_CARGO_OPTIONS = [
  'Semen Gresik 50kg (Semen)',
  'Bahan Pokok & Sembako',
  'Kardus Makanan & Minuman',
  'Alat Kesehatan & Obat Farmasi',
  'Elektronik & Sparepart Otomotif',
  'Material Besi & Konstruksi',
  'Tekstil & Pakaian Jadi',
  'Dokumen Penting & Faktur',
  'Frozen Food & Daging Beku',
];

interface StopFormItem {
  id: string;
  sequenceNo: number;
  stopType: 'pickup' | 'dropoff';
  address: string;
  itemsDescription?: string;
  lat: number | null;
  lng: number | null;
}

function withPickupCargo(stops: StopFormItem[]): StopFormItem[] {
  let pickupCargo = '';
  return stops.map((stop) => {
    if (stop.stopType === 'pickup') {
      pickupCargo = stop.itemsDescription || '';
      return stop;
    }
    return { ...stop, itemsDescription: pickupCargo };
  });
}

export default function NewJobPage() {
  const confirm = useConfirm();
  const router = useRouter();
  const { success: toastSuccess, error: toastError } = useToast();

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [customers, setCustomers] = useState<any[]>([]);
  const [drivers, setDrivers] = useState<any[]>([]);
  const [vehicles, setVehicles] = useState<any[]>([]);

  // Driver & Vehicle assignment states
  const [assignedDriverId, setAssignedDriverId] = useState<string>('');
  const [assignedVehicleId, setAssignedVehicleId] = useState<string>('');

  // Form states
  const [referenceNo, setReferenceNo] = useState('');
  const [title, setTitle] = useState('');
  const [customerId, setCustomerId] = useState<string>('');
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerAddress, setNewCustomerAddress] = useState('');
  const [newCustomerLocation, setNewCustomerLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [isCreatingCustomer, setIsCreatingCustomer] = useState(false);
  const [isGeocodingCustomer, setIsGeocodingCustomer] = useState(false);
  const [editingCustomerId, setEditingCustomerId] = useState<string | null>(null);
  const [editCustomerName, setEditCustomerName] = useState('');
  const [editCustomerAddress, setEditCustomerAddress] = useState('');
  const [editCustomerLocation, setEditCustomerLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [isSavingCustomer, setIsSavingCustomer] = useState(false);
  const geocodeRequestRef = useRef(0);
  const [plannedDate, setPlannedDate] = useState(new Date().toISOString().slice(0, 10));

  // Cargo presets in dropdown (can be dynamically added by operator)
  const [cargoOptions, setCargoOptions] = useState<string[]>(DEFAULT_CARGO_OPTIONS);

  const handleAddCargoOption = (newCargo: string) => {
    const trimmed = newCargo.trim();
    if (!trimmed) return;
    if (!cargoOptions.includes(trimmed)) {
      setCargoOptions((prev) => [...prev, trimmed]);
      toastSuccess(`"${trimmed}" berhasil ditambahkan ke daftar pilihan komoditas barang!`);
    }
  };

  // Active stop being edited on map
  const [activeStopIndex, setActiveStopIndex] = useState<number>(0);

  const [stops, setStops] = useState<StopFormItem[]>([]);
  const displayStops = withPickupCargo(stops);

  // Ref wrappers to avoid stale closure
  const activeStopIndexRef = useRef(activeStopIndex);
  activeStopIndexRef.current = activeStopIndex;

  const stopsRef = useRef(stops);
  stopsRef.current = stops;

  // Generate unique Reference No on load & fetch master data
  useEffect(() => {
    apiFetch<{ activeMembership: { roleCode: string } }>('/me').then((profile) => {
      const permitted = ['admin', 'operator'].includes(profile.activeMembership.roleCode);
      setAuthorized(permitted);
      if (!permitted) return;
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const randomCode = Math.random().toString(36).substring(2, 6).toUpperCase();
    setReferenceNo(`JOB-${today}-${randomCode}`);

    // Load customers
    apiFetch('/customers')
      .then((res: any) => {
        const list = res?.data || res || [];
        setCustomers(Array.isArray(list) ? list : []);
      })
      .catch((e) => console.log('Could not load customers', e));

    // Load drivers
    apiFetch('/memberships')
      .then((res: any) => {
        const list = res?.data || res || [];
        const driverList = Array.isArray(list) ? list.filter((m: any) => m.roleCode === 'driver') : [];
        setDrivers(driverList);
      })
      .catch((e) => console.log('Could not load drivers', e));

    // Load vehicles
    apiFetch('/vehicles')
      .then((res: any) => {
        const list = res?.data || res || [];
        setVehicles(Array.isArray(list) ? list : []);
      })
      .catch((e) => console.log('Could not load vehicles', e));
    }).catch(() => setAuthorized(false));
  }, []);

  const selectCustomer = (id: string, list = customers) => {
    setCustomerId(id);
    setEditingCustomerId(null);
    if (!id || id === '__new') return;
    const customer = list.find((item: any) => item.id === id);
    if (customer?.latitude == null || customer?.longitude == null) {
      toastError('Pelanggan ini belum memiliki titik lokasi. Pilih titik pickup di peta.');
      return;
    }
    const pickup: StopFormItem = {
      id: crypto.randomUUID(), sequenceNo: 1, stopType: 'pickup',
      address: customer.address || customer.name, itemsDescription: '',
      lat: customer.latitude, lng: customer.longitude,
    };
    setStops(previous => {
      const next = [...previous];
      if (next[0]?.stopType === 'pickup') next[0] = { ...next[0], ...pickup, id: next[0].id, itemsDescription: next[0].itemsDescription };
      else next.unshift(pickup);
      return next.map((stop, index) => ({ ...stop, sequenceNo: index + 1 }));
    });
    setActiveStopIndex(0);
  };

  const applyNewCustomerLocation = (lat: number, lng: number, address = newCustomerAddress.trim()) => {
    setNewCustomerLocation({ lat, lng });
    setStops(previous => {
      const pickup: StopFormItem = { id: crypto.randomUUID(), sequenceNo: 1, stopType: 'pickup',
        address, itemsDescription: previous[0]?.itemsDescription || '', lat, lng };
      const next = previous[0]?.stopType === 'pickup'
        ? [{ ...pickup, id: previous[0].id }, ...previous.slice(1)] : [pickup, ...previous];
      return next.map((stop, index) => ({ ...stop, sequenceNo: index + 1 }));
    });
    setActiveStopIndex(0);
  };

  const geocodeCustomerAddress = async (address: string, editing = false) => {
    const query = address.trim();
    if (query.length < 8) return;
    const request = ++geocodeRequestRef.current;
    setIsGeocodingCustomer(true);
    try {
      const location = await apiFetch<{ latitude: number; longitude: number; label: string }>(
        `/customers/geocode?address=${encodeURIComponent(query)}`);
      if (request !== geocodeRequestRef.current) return;
      if (editing) setEditCustomerLocation({ lat: location.latitude, lng: location.longitude });
      else applyNewCustomerLocation(location.latitude, location.longitude, query);
      toastSuccess(`Perkiraan titik ditemukan: ${location.label}. Periksa di peta sebelum menyimpan.`);
    } catch (error: any) {
      if (request === geocodeRequestRef.current) toastError(error.message || 'Alamat tidak ditemukan; pilih titik di peta.');
    } finally { if (request === geocodeRequestRef.current) setIsGeocodingCustomer(false); }
  };

  const beginEditCustomer = () => {
    const customer = customers.find(item => item.id === customerId);
    if (!customer) return;
    setEditingCustomerId(customer.id);
    setEditCustomerName(customer.name);
    setEditCustomerAddress(customer.address || '');
    setEditCustomerLocation(customer.latitude == null || customer.longitude == null
      ? null : { lat: customer.latitude, lng: customer.longitude });
  };

  const saveCustomer = async () => {
    if (!editingCustomerId || !editCustomerName.trim() || !editCustomerAddress.trim()) {
      toastError('Nama dan alamat pelanggan wajib diisi.'); return;
    }
    const payload = { name: editCustomerName.trim(), address: editCustomerAddress.trim(),
      latitude: editCustomerLocation?.lat ?? null, longitude: editCustomerLocation?.lng ?? null };
    const checked = UpdateCustomerSchema.safeParse(payload);
    if (!checked.success) { toastError(checked.error.issues[0]?.message || 'Data pelanggan tidak valid.'); return; }
    setIsSavingCustomer(true);
    try {
      const previousCustomer = customers.find(item => item.id === editingCustomerId);
      const response = await apiFetch<any>(`/customers/${editingCustomerId}`, { method: 'PATCH', body: JSON.stringify(checked.data) });
      const updated = response.data || response;
      setCustomers(previous => previous.map(item => item.id === updated.id ? updated : item));
      if (stops[0]?.stopType === 'pickup' && previousCustomer &&
          stops[0].address === (previousCustomer.address || previousCustomer.name) &&
          stops[0].lat === previousCustomer.latitude && stops[0].lng === previousCustomer.longitude) {
        setStops(previous => previous.map((stop, index) => index === 0 ? { ...stop, address: updated.address,
          lat: updated.latitude, lng: updated.longitude } : stop));
      }
      setEditingCustomerId(null);
      toastSuccess('Pelanggan diperbarui.');
    } catch (error: any) { toastError(error.message || 'Gagal memperbarui pelanggan.'); }
    finally { setIsSavingCustomer(false); }
  };

  const deleteCustomer = async () => {
    const customer = customers.find(item => item.id === customerId);
    if (!customer || !await confirm({ message: `Hapus pelanggan ${customer.name}? Pelanggan pada tugas yang sudah ada tidak dapat dihapus.`, confirmLabel: 'Hapus pelanggan', danger: true })) return;
    try {
      await apiFetch(`/customers/${customer.id}`, { method: 'DELETE' });
      setCustomers(previous => previous.filter(item => item.id !== customer.id));
      setCustomerId('');
      setEditingCustomerId(null);
      toastSuccess('Pelanggan dihapus.');
    } catch (error: any) { toastError(error.message || 'Gagal menghapus pelanggan.'); }
  };

  const createCustomer = async () => {
    if (!newCustomerName.trim() || !newCustomerAddress.trim() || !newCustomerLocation) {
      toastError('Isi nama dan alamat, lalu periksa hasil pencarian lokasi atau pilih titik di peta.');
      return;
    }
    const payload = { name: newCustomerName.trim(), address: newCustomerAddress.trim(),
      latitude: newCustomerLocation.lat, longitude: newCustomerLocation.lng };
    const checked = CreateCustomerSchema.safeParse(payload);
    if (!checked.success) { toastError(checked.error.issues[0]?.message || 'Data pelanggan tidak valid.'); return; }
    setIsCreatingCustomer(true);
    try {
      const response = await apiFetch('/customers', { method: 'POST', body: JSON.stringify(checked.data) });
      const customer = response.data || response;
      const next = [...customers, customer];
      setCustomers(next);
      selectCustomer(customer.id, next);
      setNewCustomerLocation(null);
      setNewCustomerName('');
      setNewCustomerAddress('');
      toastSuccess('Pelanggan dan titik pickup berhasil ditambahkan.');
    } catch (error: any) {
      toastError(error.message || 'Gagal menambahkan pelanggan.');
    } finally { setIsCreatingCustomer(false); }
  };

  const handleAddStop = (type: 'pickup' | 'dropoff' = 'dropoff') => {
    if (type === 'dropoff' && !stops.some(stop => stop.stopType === 'pickup')) {
      toastError('Titik pertama harus pickup. Tambahkan pickup dahulu.');
      return;
    }
    const nextSeq = stops.length + 1;
    const newStop: StopFormItem = {
      id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
      sequenceNo: nextSeq,
      stopType: type,
      address: '',
      itemsDescription: type === 'pickup' ? '' : undefined,
      lat: null,
      lng: null,
    };
    const next = [...stops, newStop];
    setStops(next);
    setActiveStopIndex(next.length - 1);
    toastSuccess(`Stop #${nextSeq} (${type.toUpperCase()}) ditambahkan ke peta rute`);
  };

  const handleAddNewStop = (stopType: 'pickup' | 'dropoff', lat?: number, lng?: number, address?: string) => {
    if (stopType === 'dropoff' && !stops.some(stop => stop.stopType === 'pickup')) {
      toastError('Titik pertama harus pickup. Tambahkan pickup dahulu.');
      return;
    }
    const nextSeq = stops.length + 1;
    const newStop: StopFormItem = {
      id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
      sequenceNo: nextSeq,
      stopType: stopType,
      address: address || `Titik ${stopType === 'pickup' ? 'Pickup' : 'Dropoff'} #${nextSeq}`,
      itemsDescription: stopType === 'pickup' ? '' : undefined,
      lat: lat ?? null,
      lng: lng ?? null,
    };
    const next = [...stops, newStop];
    setStops(next);
    setActiveStopIndex(next.length - 1);
    toastSuccess(`Titik ${stopType.toUpperCase()} #${nextSeq} berhasil ditambahkan di peta!`);
  };

  const handleRemoveStop = (index: number) => {
    if (index === 0 && stops.length > 1) {
      toastError('Hapus dropoff lain dahulu; titik pertama harus pickup.');
      return;
    }
    const updated = stops.filter((_, i) => i !== index).map((s, idx) => ({
      ...s,
      sequenceNo: idx + 1,
    }));
    setStops(updated);
    setActiveStopIndex(Math.max(0, Math.min(activeStopIndex, updated.length - 1)));
  };

  const handleUpdateStopField = (index: number, field: keyof StopFormItem, value: any) => {
    if (field === 'itemsDescription' && stops[index]?.stopType === 'dropoff') return;
    if (index === 0 && field === 'stopType' && value !== 'pickup') {
      toastError('Titik pertama harus pickup.');
      return;
    }
    const updated = [...stops];
    updated[index] = { ...updated[index], [field]: value };
    setStops(updated);
  };

  const handleSelectLocation = (lat: number, lng: number, suggestedAddress?: string) => {
    const curIdx = activeStopIndexRef.current;
    const curStops = [...stopsRef.current];
    if (curIdx < 0 || curIdx >= curStops.length) return;
    const target = curStops[curIdx];

    curStops[curIdx] = {
      ...target,
      lat,
      lng,
      address: suggestedAddress || target.address,
    };
    setStops(curStops);
    toastSuccess(`Titik Stop #${curIdx + 1} (${target.stopType.toUpperCase()}) diubah ke [${lat}, ${lng}]`);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!title.trim()) {
      toastError('Judul penugasan rute wajib diisi');
      return;
    }

    if (stops.length < 2 || stops[0].stopType !== 'pickup' || !stops.some(stop => stop.stopType === 'dropoff')) {
      toastError('Rute harus dimulai pickup dan memiliki minimal satu dropoff.');
      return;
    }
    if (customerId === '__new') {
      toastError('Simpan pelanggan baru sebelum membuat job.');
      return;
    }
    if (Boolean(assignedDriverId) !== Boolean(assignedVehicleId)) {
      toastError('Pilih pengemudi dan armada bersama, atau alokasikan nanti.');
      return;
    }

    // Validate stops
    for (let i = 0; i < stops.length; i++) {
      const s = stops[i];
      if (!s.address.trim()) {
        toastError(`Alamat untuk Stop #${i + 1} tidak boleh kosong`);
        return;
      }
      if (typeof s.lat !== 'number' || !Number.isFinite(s.lat) || s.lat < -90 || s.lat > 90) {
        toastError(`Latitude untuk Stop #${i + 1} tidak valid (-90 s/d 90)`);
        return;
      }
      if (typeof s.lng !== 'number' || !Number.isFinite(s.lng) || s.lng < -180 || s.lng > 180) {
        toastError(`Longitude untuk Stop #${i + 1} tidak valid (-180 s/d 180)`);
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const payload = {
        referenceNo: referenceNo.trim() || `JOB-${Date.now().toString(36).toUpperCase()}`,
        title: title.trim(),
        customerId: customerId ? customerId : null,
        plannedDate: plannedDate,
        stops: displayStops.map((s, idx) => ({
          sequenceNo: idx + 1,
          stopType: s.stopType,
          address: s.address.trim(),
          itemsDescription: s.itemsDescription?.trim() || undefined,
          latitude: s.lat,
          longitude: s.lng,
        })),
      };

      const checked = CreateJobSchema.safeParse(payload);
      if (!checked.success) {
        toastError(checked.error.issues[0]?.message || 'Rute penugasan tidak valid.');
        return;
      }

      const createdRes = await apiFetch('/jobs', {
        method: 'POST',
        body: JSON.stringify(checked.data),
      });
      notifyMapChanged();

      const newJobId = createdRes?.data?.id || createdRes?.id;

      // If driver and vehicle are assigned, create assignment immediately
      if (assignedDriverId && assignedVehicleId && newJobId) {
        try {
          await apiFetch(`/jobs/${newJobId}/assignments`, {
            method: 'POST',
            body: JSON.stringify({
              driverMembershipId: assignedDriverId,
              vehicleId: assignedVehicleId,
            }),
          });
          notifyMapChanged();
          toastSuccess(`Penugasan ${payload.referenceNo} berhasil dibuat & dialokasikan ke Driver!`);
        } catch (assignErr: any) {
          console.error('Assignment error:', assignErr);
          toastError(`Penugasan rute dibuat, tetapi alokasi driver gagal: ${assignErr.message}`);
          router.push(`/jobs/${newJobId}`);
          return;
        }
      } else {
        toastSuccess(`Penugasan rute ${payload.referenceNo} berhasil dibuat!`);
      }

      router.push('/jobs');
    } catch (err: any) {
      console.error('Job creation error:', err);
      toastError(err.message || 'Gagal membuat penugasan rute baru. Periksa kembali form.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (authorized !== true) return <div className="rounded-xl border border-slate-800 p-6 text-slate-300">{authorized === null ? 'Memeriksa izin...' : 'Hanya admin dan operator dapat membuat tugas.'}</div>;

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          <Link href="/jobs">
            <Button variant="outline" size="sm" className="h-9 px-3 border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-300">
              <ArrowLeft className="w-4 h-4 mr-1.5" /> Kembali
            </Button>
          </Link>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-100 flex items-center gap-2">
              <ClipboardList className="w-6 h-6 text-amber-400" />
              <span>Buat Penugasan Rute Baru</span>
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              Rencanakan rute operasional, tentukan titik pickup & dropoff via peta interaktif atau preset lokasi.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => router.push('/jobs')}
            className="border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs"
          >
            Batal
          </Button>
          <Button
            type="button"
            data-confirm-action=""
            onClick={handleSubmit}
            disabled={isSubmitting}
            className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs shadow-lg shadow-amber-500/20"
          >
            {isSubmitting ? (
              <span className="flex items-center gap-1.5">
                <span className="w-3.5 h-3.5 border-2 border-slate-950 border-t-transparent rounded-full animate-spin" />
                Menyimpan...
              </span>
            ) : (
              <span className="flex items-center gap-1.5">
                <Save className="w-4 h-4" /> Simpan & Jadwalkan Tugas
              </span>
            )}
          </Button>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Form Details */}
        <div className="lg:col-span-5 space-y-6">
          {/* Metadata Card */}
          <Card className="bg-slate-900/90 border-slate-800 text-slate-100">
            <CardHeader className="pb-3 border-b border-slate-800/80">
              <CardTitle className="text-sm font-semibold text-slate-200 flex items-center gap-2">
                <ClipboardList className="w-4 h-4 text-amber-400" /> Informasi Penugasan
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-4 space-y-4 text-xs">
              <div>
                <label className="block text-slate-300 mb-1 font-medium">
                  Nomor Referensi (Reference No) *
                </label>
                <Input
                  required
                  value={referenceNo}
                  onChange={(e) => setReferenceNo(e.target.value)}
                  placeholder="JOB-20261117-XXXX"
                  className="bg-slate-800 border-slate-700 text-slate-100 font-mono text-xs h-9"
                />
              </div>

              <div>
                <label className="block text-slate-300 mb-1 font-medium">
                  Judul Penugasan Operasional *
                </label>
                <Input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Misal: Distribusi Semen Gresik Tahap II"
                  className="bg-slate-800 border-slate-700 text-slate-100 text-xs h-9"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 mb-1 font-medium flex items-center gap-1">
                    <Building2 className="w-3.5 h-3.5 text-slate-400" /> Klien / Pelanggan
                  </label>
                  <select
                    value={customerId}
                    onChange={(e) => selectCustomer(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-amber-400"
                  >
                    <option value="">-- Umum / Tanpa Klien --</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                    <option value="__new">+ Pelanggan lainnya...</option>
                  </select>
                  {customerId === '__new' && (
                    <div className="mt-2 space-y-2 rounded-lg border border-slate-700 p-2">
                      <Input value={newCustomerName} onChange={e => setNewCustomerName(e.target.value)} placeholder="Nama pelanggan baru" className="bg-slate-800 border-slate-700 text-slate-100" />
                      <Input value={newCustomerAddress} onChange={e => {
                        geocodeRequestRef.current++;
                        setNewCustomerAddress(e.target.value);
                        setNewCustomerLocation(null);
                      }} onBlur={e => geocodeCustomerAddress(e.target.value)} placeholder="Alamat lengkap PT / pelanggan" className="bg-slate-800 border-slate-700 text-slate-100" />
                      <p className="text-[11px] text-slate-400">{isGeocodingCustomer ? 'Mencari titik alamat...' : newCustomerLocation
                        ? `Perkiraan titik ${newCustomerLocation.lat.toFixed(5)}, ${newCustomerLocation.lng.toFixed(5)}. Periksa atau koreksi di peta.`
                        : 'Setelah alamat diisi, titik pickup #1 dicari otomatis. Jika tidak ditemukan, pilih Lokasi Pelanggan di peta.'}</p>
                      <Button type="button" data-confirm-action="" size="sm" disabled={isCreatingCustomer || isGeocodingCustomer} onClick={createCustomer}>Simpan pelanggan dan titik pickup</Button>
                    </div>
                  )}
                  {customerId && customerId !== '__new' && (() => {
                    const customer = customers.find(item => item.id === customerId);
                    if (!customer) return null;
                    return <div className="mt-2 space-y-2 rounded-lg border border-slate-700 p-2">
                      {editingCustomerId === customer.id ? <>
                        <Input value={editCustomerName} onChange={e => setEditCustomerName(e.target.value)} placeholder="Nama pelanggan" className="bg-slate-800 border-slate-700 text-slate-100" />
                        <Input value={editCustomerAddress} onChange={e => {
                          geocodeRequestRef.current++;
                          setEditCustomerAddress(e.target.value);
                          setEditCustomerLocation(null);
                        }} onBlur={e => geocodeCustomerAddress(e.target.value, true)} placeholder="Alamat lengkap" className="bg-slate-800 border-slate-700 text-slate-100" />
                        <p className="text-[11px] text-slate-400">{editCustomerLocation
                          ? `Titik ${editCustomerLocation.lat.toFixed(5)}, ${editCustomerLocation.lng.toFixed(5)}; periksa di peta.`
                          : 'Alamat belum memiliki titik. Ketik alamat lengkap atau pilih Lokasi Pelanggan di peta.'}</p>
                        <div className="flex gap-2"><Button type="button" data-confirm-action="" size="sm" disabled={isSavingCustomer || isGeocodingCustomer} onClick={saveCustomer}>Simpan perubahan</Button>
                          <Button type="button" size="sm" variant="outline" onClick={() => setEditingCustomerId(null)}>Batal</Button></div>
                      </> : <>
                        <p className="text-[11px] text-slate-300">{customer.address || 'Alamat belum diisi'}</p>
                        <div className="flex flex-wrap gap-2">
                          <Button type="button" size="sm" variant="outline" onClick={beginEditCustomer}>Ubah pelanggan</Button>
                          <Button type="button" size="sm" variant="outline" onClick={deleteCustomer}>Hapus pelanggan</Button>
                          {customer.latitude != null && customer.longitude != null &&
                            <Button type="button" size="sm" onClick={() => handleAddNewStop('dropoff', customer.latitude, customer.longitude, customer.address || customer.name)}>+ Dropoff di PT ini</Button>}
                        </div>
                      </>}
                    </div>;
                  })()}
                </div>

                <div>
                  <label className="block text-slate-300 mb-1 font-medium flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-slate-400" /> Tanggal Rencana *
                  </label>
                  <Input
                    type="date"
                    required
                    value={plannedDate}
                    onChange={(e) => setPlannedDate(e.target.value)}
                    className="bg-slate-800 border-slate-700 text-slate-100 text-xs h-9"
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Driver & Vehicle Assignment Card */}
          <Card className="bg-slate-900/90 border-slate-800 text-slate-100">
            <CardHeader className="pb-3 border-b border-slate-800/80">
              <CardTitle className="text-sm font-semibold text-slate-200 flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <Truck className="w-4 h-4 text-amber-400" /> Alokasi Pengemudi & Armada
                </span>
                <span className="text-[10px] font-normal text-slate-400">
                  {drivers.length} Driver Tersedia
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-4 space-y-3 text-xs">
              <div>
                <label className="block text-slate-300 mb-1 font-medium flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-sky-400" /> Tugaskan ke Pengemudi (Driver)
                </label>
                <select
                  value={assignedDriverId}
                  onChange={(e) => setAssignedDriverId(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-amber-400"
                >
                  <option value="">-- Alokasikan Nanti (Unassigned) --</option>
                  {drivers.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.userName} ({d.userPhone || d.userEmail})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-300 mb-1 font-medium flex items-center gap-1.5">
                  <Truck className="w-3.5 h-3.5 text-amber-400" /> Kendaraan / Armada
                </label>
                <select
                  value={assignedVehicleId}
                  onChange={(e) => setAssignedVehicleId(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-amber-400"
                >
                  <option value="">-- Pilih Armada Kendaraan --</option>
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id} disabled={v.status !== 'available'}>
                      Armada {v.code} - {v.plateNumber || 'No Plate'} ({v.status})
                    </option>
                  ))}
                </select>
              </div>
            </CardContent>
          </Card>

          {/* Stops List Card */}
          <Card className="bg-slate-900/90 border-slate-800 text-slate-100">
            <CardHeader className="pb-3 border-b border-slate-800/80 flex flex-row items-center justify-between">
              <CardTitle className="text-sm font-semibold text-slate-200 flex items-center gap-2">
                <MapPin className="w-4 h-4 text-amber-400" /> Titik Singgah ({stops.length} Stop)
              </CardTitle>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => handleAddStop('pickup')}
                  className="h-7 text-xs bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-500/40"
                >
                  <Plus className="w-3.5 h-3.5 mr-1" /> +Pickup
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => handleAddStop('dropoff')}
                  className="h-7 text-xs bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40"
                >
                  <Plus className="w-3.5 h-3.5 mr-1" /> +Dropoff
                </Button>
              </div>
            </CardHeader>
            <CardContent className="pt-4 space-y-3">
              {displayStops.map((stop, idx) => {
                const isActive = idx === activeStopIndex;
                return (
                  <div
                    key={stop.id}
                    onClick={() => setActiveStopIndex(idx)}
                    className={`p-3 rounded-xl border transition-all cursor-pointer ${
                      isActive
                        ? stop.stopType === 'pickup'
                          ? 'bg-sky-500/10 border-sky-500 ring-1 ring-sky-500/50'
                          : 'bg-amber-500/10 border-amber-500 ring-1 ring-amber-500/50'
                        : 'bg-slate-800/50 border-slate-700/80 hover:bg-slate-800 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
                            isActive
                              ? stop.stopType === 'pickup' ? 'bg-sky-500 text-slate-950' : 'bg-amber-500 text-slate-950'
                              : 'bg-slate-700 text-slate-200'
                          }`}
                        >
                          #{idx + 1}
                        </span>

                        {/* Segmented Buttons for PICKUP / DROPOFF */}
                        <div className="flex items-center gap-0.5 bg-slate-900/90 p-0.5 rounded-lg border border-slate-700">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleUpdateStopField(idx, 'stopType', 'pickup');
                              setActiveStopIndex(idx);
                            }}
                            className={`px-2 py-0.5 rounded text-[10px] font-bold transition-all ${
                              stop.stopType === 'pickup'
                                ? 'bg-sky-500 text-slate-950 shadow-sm'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            PICKUP
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleUpdateStopField(idx, 'stopType', 'dropoff');
                              setActiveStopIndex(idx);
                            }}
                            className={`px-2 py-0.5 rounded text-[10px] font-bold transition-all ${
                              stop.stopType === 'dropoff'
                                ? 'bg-amber-500 text-slate-950 shadow-sm'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            DROPOFF
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {isActive ? (
                          <Badge variant="outline" className={`text-[10px] font-bold ${stop.stopType === 'pickup' ? 'text-sky-400 border-sky-500/60 bg-sky-500/10' : 'text-amber-400 border-amber-500/60 bg-amber-500/10'}`}>
                            ✓ Aktif di Peta
                          </Badge>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setActiveStopIndex(idx)}
                            className="text-[10px] text-slate-400 hover:text-amber-300 font-semibold px-2 py-0.5 rounded bg-slate-800 border border-slate-700"
                          >
                            Pilih Stop
                          </button>
                        )}
                        {stops.length > 0 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRemoveStop(idx);
                            }}
                            className="p-1 text-slate-400 hover:text-rose-400 transition-colors"
                            title="Hapus Stop Ini"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="space-y-2 text-xs">
                      <div>
                        <Input
                          placeholder="Nama lokasi / alamat snapshot..."
                          value={stop.address}
                          onFocus={() => setActiveStopIndex(idx)}
                          onChange={(e) =>
                            handleUpdateStopField(idx, 'address', e.target.value)
                          }
                          className="bg-slate-800/90 border-slate-700 text-slate-100 text-xs h-8"
                        />
                      </div>

                      {/* Muatan dropoff selalu mengikuti pickup sebelumnya. */}
                      <div className="bg-slate-900/80 p-2.5 rounded-lg border border-slate-700/80 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <label className="text-[11px] font-semibold text-amber-400 flex items-center gap-1">
                            <Package className="w-3.5 h-3.5 text-amber-400" />
                            <span>Deskripsi Barang / Muatan:</span>
                          </label>
                          <span className="text-[10px] text-slate-400">{stop.stopType === 'pickup' ? 'Pilih atau Ketik Bebas' : 'Otomatis dari pickup sebelumnya'}</span>
                        </div>

                        {stop.stopType === 'dropoff' ? (
                          <p className="rounded-md border border-slate-700 bg-slate-800 px-3 py-2 text-xs text-slate-200">
                            {stop.itemsDescription || 'Isi muatan pada pickup sebelumnya'}
                          </p>
                        ) : (
                        <>
                        {/* Dropdown pilihan komoditas */}
                        <div className="flex items-center gap-1.5">
                          <select
                            value={cargoOptions.includes(stop.itemsDescription || '') ? stop.itemsDescription : ''}
                            onChange={(e) => {
                              if (e.target.value) {
                                handleUpdateStopField(idx, 'itemsDescription', e.target.value);
                              }
                            }}
                            className="bg-slate-800 border border-slate-700 rounded-md px-2 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-amber-400 flex-1 truncate"
                          >
                            <option value="">-- Pilih dari Dropdown Komoditas --</option>
                            {cargoOptions.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        </div>

                        {/* Input teks kustom */}
                        <div className="flex items-center gap-1.5">
                          <Input
                            placeholder="Atau ketik spesifik, misal: 100 Sak Semen Gresik 50kg..."
                            value={stop.itemsDescription || ''}
                            onFocus={() => setActiveStopIndex(idx)}
                            onChange={(e) =>
                              handleUpdateStopField(idx, 'itemsDescription', e.target.value)
                            }
                            className="bg-slate-800/90 border-slate-700 text-slate-100 text-xs h-7 flex-1"
                          />
                          {stop.itemsDescription && !cargoOptions.includes(stop.itemsDescription.trim()) && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => handleAddCargoOption(stop.itemsDescription!)}
                              className="h-7 px-2 text-[10px] bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border-amber-500/40 shrink-0"
                              title="Tambahkan teks barang ini ke daftar dropdown"
                            >
                              <Plus className="w-3 h-3 mr-0.5" /> + Dropdown
                            </Button>
                          )}
                        </div>
                        </>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
                        <div>
                          <label className="text-[10px] text-slate-400 block mb-0.5">Latitude</label>
                          <Input
                            type="number"
                            step="any"
                            value={stop.lat ?? ''}
                            onFocus={() => setActiveStopIndex(idx)}
                            onChange={(e) =>
                              handleUpdateStopField(idx, 'lat', e.target.value === '' ? null : Number(e.target.value))
                            }
                            className="bg-slate-800/90 border-slate-700 text-slate-100 text-[11px] h-7 font-mono"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-slate-400 block mb-0.5">Longitude</label>
                          <Input
                            type="number"
                            step="any"
                            value={stop.lng ?? ''}
                            onFocus={() => setActiveStopIndex(idx)}
                            onChange={(e) =>
                              handleUpdateStopField(idx, 'lng', e.target.value === '' ? null : Number(e.target.value))
                            }
                            className="bg-slate-800/90 border-slate-700 text-slate-100 text-[11px] h-7 font-mono"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Interactive Map & Location Presets */}
        <div className="lg:col-span-7 space-y-4">
          <Card className="bg-slate-900/90 border-slate-800 text-slate-100">
            <CardHeader className="pb-3 border-b border-slate-800/80">
              <CardTitle className="text-sm font-semibold text-slate-200 flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-amber-400" />
                  Peta Titik Lokasi & Presets Gudang
                </span>
                <span className="text-[11px] font-normal text-slate-400">
                  {stops.length ? `Stop #${activeStopIndex + 1} (${stops[activeStopIndex]?.stopType.toUpperCase()})` : 'Belum ada titik'}
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-4">
              <StopPickerMap
                stops={displayStops}
                activeStopIndex={activeStopIndex}
                onSelectLocation={handleSelectLocation}
                onSelectActiveIndex={setActiveStopIndex}
                onAddNewStop={handleAddNewStop}
                onSelectCustomerLocation={(lat, lng) => {
                  if (editingCustomerId) setEditCustomerLocation({ lat, lng });
                  else if (customerId === '__new') applyNewCustomerLocation(lat, lng);
                }}
                customerLocation={editingCustomerId ? editCustomerLocation : newCustomerLocation}
              />
            </CardContent>
          </Card>
        </div>
      </form>
    </div>
  );
}
