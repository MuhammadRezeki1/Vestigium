'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import dynamic from 'next/dynamic';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api-client';
import { notifyMapChanged } from '@/lib/map-refresh';
import { JobStopInputSchema, UpdateJobStopSchema } from '@fleetops/contracts';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  MapPin,
  Truck,
  AlertCircle,
  Calendar,
  Hash,
  Plus,
  Compass,
  X,
  Navigation,
  Package,
} from 'lucide-react';
import { useToast } from '@/components/ui/notification';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { PRESET_HUBS, LocationPreset } from '@/components/fleet-map/stop-picker-map';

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

// Dynamic import for MapLibre (client-only)
const StopPickerMap = dynamic(
  () => import('@/components/fleet-map/stop-picker-map').then((m) => m.StopPickerMap),
  {
    ssr: false,
    loading: () => (
      <div className="h-80 w-full rounded-xl border border-slate-700 bg-slate-900 flex flex-col items-center justify-center text-slate-400 text-xs gap-2">
        <div className="w-6 h-6 rounded-full border-2 border-amber-400 border-t-transparent animate-spin" />
        <span>Memuat Peta Rute Penugasan...</span>
      </div>
    ),
  }
);

export default function JobDetailPage() {
  const confirm = useConfirm();
  const params = useParams();
  const id = params?.id as string;
  const { success: toastSuccess, error: toastError } = useToast();

  const [job, setJob] = useState<any | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [drivers, setDrivers] = useState<any[]>([]);
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [selectedDriverId, setSelectedDriverId] = useState('');
  const [selectedVehicleId, setSelectedVehicleId] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [isAssignmentBusy, setIsAssignmentBusy] = useState(false);
  const [canManage, setCanManage] = useState(false);
  const [activeSection, setActiveSection] = useState<'details' | 'route'>('details');

  // Active stop selected on map
  const [activeStopIndex, setActiveStopIndex] = useState<number>(0);

  // Add Stop Modal State
  const [showAddStopModal, setShowAddStopModal] = useState(false);
  const [editingStopId, setEditingStopId] = useState<string | null>(null);
  const [newStopType, setNewStopType] = useState<'pickup' | 'dropoff'>('dropoff');
  const [newStopAddress, setNewStopAddress] = useState('');
  const [newStopItemsDescription, setNewStopItemsDescription] = useState('');
  const [cargoOptions, setCargoOptions] = useState<string[]>(DEFAULT_CARGO_OPTIONS);
  const [newStopLat, setNewStopLat] = useState<number>(NaN);
  const [newStopLng, setNewStopLng] = useState<number>(NaN);
  const [isSubmittingStop, setIsSubmittingStop] = useState(false);

  const handleAddCargoOption = (cargo: string) => {
    const trimmed = cargo.trim();
    if (!trimmed) return;
    if (!cargoOptions.includes(trimmed)) {
      setCargoOptions((prev) => [...prev, trimmed]);
      toastSuccess(`"${trimmed}" berhasil ditambahkan ke pilihan komoditas barang!`);
    }
  };

  const load = async () => {
    try {
      const res = await apiFetch(`/jobs/${id}`);
      const data = res?.data || res;
      setJob(data);
    } catch (err: any) {
      const msg = err.message || 'Gagal memuat rincian tugas';
      setError(msg);
      toastError(msg);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!id) return;
    load();

    apiFetch<{ activeMembership: { roleCode: string } }>('/me').then(async (profile) => {
      const permitted = ['admin', 'operator'].includes(profile.activeMembership.roleCode);
      setCanManage(permitted);
      if (!permitted) return;
      const [memberRes, vehicleRes]: any[] = await Promise.all([apiFetch('/memberships'), apiFetch('/vehicles')]);
        const memberList = Array.isArray(memberRes?.data) ? memberRes.data : [];
        const vehicleList = Array.isArray(vehicleRes?.data) ? vehicleRes.data : [];
        setDrivers(
          memberList.filter((m: any) => m.roleCode === 'driver' && m.status === 'active')
        );
        setVehicles(vehicleList.filter((v: any) => v.status === 'available'));
      })
      .catch((err) => console.warn('Failed to load assignment options:', err));
  }, [id]);

  const handleAssign = async () => {
    if (!job) return;
    if (!selectedDriverId || !selectedVehicleId) {
      toastError('Pilih pengemudi dan kendaraan terlebih dahulu.');
      return;
    }
    setIsAssignmentBusy(true);
    try {
      await apiFetch(`/jobs/${job.id}/assignments`, {
        method: 'POST',
        body: JSON.stringify({
          driverMembershipId: selectedDriverId,
          vehicleId: selectedVehicleId,
        }),
      });
      notifyMapChanged();
      toastSuccess('Penugasan pengemudi & armada berhasil dibuat.');
      setSelectedDriverId('');
      setSelectedVehicleId('');
      await load();
    } catch (err: any) {
      toastError(err.message || 'Gagal membuat penugasan');
    } finally {
      setIsAssignmentBusy(false);
    }
  };

  const handleCancelAssignment = async () => {
    if (!job?.assignment) return;
    if (cancelReason.trim().length < 3) {
      toastError('Alasan pembatalan minimal 3 karakter.');
      return;
    }
    setIsAssignmentBusy(true);
    try {
      await apiFetch(`/assignments/${job.assignment.id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: cancelReason.trim() }),
      });
      notifyMapChanged();
      toastSuccess('Assignment dibatalkan dengan alasan tercatat.');
      setCancelReason('');
      await load();
    } catch (err: any) {
      toastError(err.message || 'Gagal membatalkan assignment');
    } finally {
      setIsAssignmentBusy(false);
    }
  };

  // Formatted stops for StopPickerMap
  const mapStops = (job?.stops || []).map((s: any, idx: number) => ({
    id: s.id,
    sequenceNo: s.sequenceNo || idx + 1,
    stopType: s.stopType as 'pickup' | 'dropoff',
    address: s.address,
    itemsDescription: s.itemsDescription,
    lat: Number(s.latitude),
    lng: Number(s.longitude),
    status: s.status,
  }));

  const handleSelectLocation = (lat: number, lng: number, suggestedAddress?: string) => {
    // If modal is open, fill modal coordinates
    if (showAddStopModal) {
      setNewStopLat(lat);
      setNewStopLng(lng);
      if (suggestedAddress) {
        setNewStopAddress(suggestedAddress);
      }
    }
  };

  const handleAddStopSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStopAddress.trim()) {
      toastError('Alamat / nama lokasi stop wajib diisi');
      return;
    }

    if (!Number.isFinite(newStopLat) || newStopLat < -90 || newStopLat > 90 ||
        !Number.isFinite(newStopLng) || newStopLng < -180 || newStopLng > 180) {
      toastError('Koordinat latitude & longitude tidak valid');
      return;
    }

    setIsSubmittingStop(true);
    try {
      const nextSeq = (job?.stops?.length || 0) + 1;
      const payload = {
        sequenceNo: nextSeq,
        stopType: newStopType,
        address: newStopAddress.trim(),
        itemsDescription: newStopType === 'pickup' ? newStopItemsDescription.trim() || undefined : undefined,
        latitude: newStopLat,
        longitude: newStopLng,
      };

      if (editingStopId) {
        const checked = UpdateJobStopSchema.safeParse({ stopType: newStopType, address: payload.address,
          itemsDescription: newStopType === 'pickup' ? payload.itemsDescription ?? null : undefined,
          latitude: newStopLat, longitude: newStopLng });
        if (!checked.success) throw new Error(checked.error.issues[0]?.message || 'Data stop tidak valid.');
        await apiFetch(`/jobs/${id}/stops/${editingStopId}`, { method: 'PATCH', body: JSON.stringify(checked.data) });
      } else {
        const checked = JobStopInputSchema.safeParse(payload);
        if (!checked.success) throw new Error(checked.error.issues[0]?.message || 'Data stop tidak valid.');
        await apiFetch(`/jobs/${id}/stops`, { method: 'POST', body: JSON.stringify(checked.data) });
      }

      notifyMapChanged();

      toastSuccess(`Titik ${newStopType.toUpperCase()} #${nextSeq} berhasil ditambahkan ke penugasan!`);
      setShowAddStopModal(false);
      setEditingStopId(null);
      setNewStopAddress('');
      setNewStopItemsDescription('');
      await load();
      setActiveStopIndex(nextSeq - 1);
    } catch (err: any) {
      console.error('Failed to add stop to job:', err);
      toastError(err.message || 'Gagal menambahkan titik stop baru');
    } finally {
      setIsSubmittingStopStop(false);
    }
  };

  const setIsSubmittingStopStop = (val: boolean) => {
    setIsSubmittingStop(val);
  };

  const handleQuickAddFromMap = (stopType: 'pickup' | 'dropoff', lat: number, lng: number, address?: string) => {
    setEditingStopId(null);
    setNewStopType(stopType);
    setNewStopLat(lat);
    setNewStopLng(lng);
    setNewStopAddress(address || `Lokasi Titik ${stopType.toUpperCase()}`);
    setShowAddStopModal(true);
  };

  const beginEditStop = (stop: any) => {
    setEditingStopId(stop.id);
    setNewStopType(stop.stopType);
    setNewStopAddress(stop.address);
    setNewStopItemsDescription(stop.itemsDescription || '');
    setNewStopLat(Number(stop.latitude));
    setNewStopLng(Number(stop.longitude));
    setShowAddStopModal(true);
  };

  const deleteStop = async (stop: any) => {
    if (!await confirm({ message: `Hapus stop #${stop.sequenceNo} (${stop.address})?`, confirmLabel: 'Hapus stop', danger: true })) return;
    try {
      await apiFetch(`/jobs/${id}/stops/${stop.id}`, { method: 'DELETE' });
      notifyMapChanged();
      toastSuccess('Titik dihapus dan urutan rute diperbarui.');
      setActiveStopIndex(0);
      await load();
    } catch (err: any) { toastError(err.message || 'Gagal menghapus titik.'); }
  };

  const editedStopSequence = editingStopId
    ? job?.stops?.find((stop: any) => stop.id === editingStopId)?.sequenceNo
    : (job?.stops?.length || 0) + 1;
  const cargoPickup = [...(job?.stops || [])]
    .filter((stop: any) => stop.stopType === 'pickup' && stop.sequenceNo < editedStopSequence)
    .sort((a: any, b: any) => b.sequenceNo - a.sequenceNo)[0];

  if (isLoading) {
    return (
      <div className="p-12 text-center text-slate-400 text-xs">
        <div className="w-6 h-6 border-2 border-amber-400 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
        Memuat detail tugas operasional...
      </div>
    );
  }

  if (error || !job) {
    return (
      <div className="p-8 text-center text-rose-400 text-sm border border-rose-900/50 bg-rose-950/20 rounded-xl max-w-lg mx-auto mt-8">
        <AlertCircle className="w-8 h-8 text-rose-400 mx-auto mb-2" />
        {error || 'Tugas tidak ditemukan atau berada di luar organisasi Anda.'}
        <div className="mt-4">
          <Link href="/jobs">
            <Button variant="outline" size="sm" className="border-slate-700 text-slate-300">
              <ArrowLeft className="w-3.5 h-3.5 mr-1" /> Kembali ke Daftar Tugas
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  const isJobEditable = canManage && (job.status === 'draft' || job.status === 'scheduled');

  return (
    <div className="space-y-6 max-w-[1500px] mx-auto pb-12">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div className="flex items-center space-x-3">
          <Link href="/jobs">
            <Button variant="outline" size="sm" className="h-8 border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200">
              <ArrowLeft className="w-3.5 h-3.5 mr-1" /> Kembali
            </Button>
          </Link>
          <span className="text-slate-600">|</span>
          <h1 className="text-xl font-bold text-amber-400 font-mono tracking-tight">{job.referenceNo}</h1>
          <Badge
            variant={
              job.status === 'completed'
                ? 'success'
                : job.status === 'in_progress'
                ? 'default'
                : job.status === 'scheduled'
                ? 'warning'
                : 'secondary'
            }
          >
            {job.status}
          </Badge>
        </div>

        <div className="flex items-center gap-3">
          {isJobEditable && (
            <Button
              size="sm"
              onClick={() => {
                setEditingStopId(null);
                setNewStopType('dropoff');
                setNewStopAddress('');
                setNewStopLat(NaN);
                setNewStopLng(NaN);
                setShowAddStopModal(true);
              }}
              className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs h-8 shadow-md shadow-amber-500/20"
            >
              <Plus className="w-3.5 h-3.5 mr-1" /> + Tambah Titik Stop Baru
            </Button>
          )}

          <div className="text-xs text-slate-400 font-mono">
            v{job.version}
          </div>
        </div>
      </div>

      <nav aria-label="Bagian detail tugas" className="flex gap-2 border-b border-slate-800 pb-3">
        <Button type="button" variant={activeSection === 'details' ? 'default' : 'outline'} onClick={() => setActiveSection('details')}>Rincian & titik</Button>
        <Button type="button" variant={activeSection === 'route' ? 'default' : 'outline'} onClick={() => setActiveSection('route')}>Peta rute</Button>
      </nav>
      {activeSection === 'details' ? <div className="grid grid-cols-1 gap-6">
        {/* Left Column: Job Info & Stops Timeline */}
        <div className="space-y-6">
          <Card className="border-slate-800 bg-slate-900/90 backdrop-blur-md">
            <CardHeader className="border-b border-slate-800 pb-3">
              <CardTitle className="text-base font-bold text-slate-100 flex items-center justify-between">
                <span>{job.title}</span>
                <span className="text-xs font-normal text-slate-400 font-mono">
                  {job.plannedDate || '-'}
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-4 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3 bg-slate-800/50 p-3 rounded-xl border border-slate-800">
                <div>
                  <span className="text-slate-400 block mb-0.5">Pelanggan:</span>
                  <span className="font-semibold text-slate-200">{job.customer?.name || 'Internal / Umum'}</span>
                </div>
                <div>
                  <span className="text-slate-400 block mb-0.5">Total Titik Singgah:</span>
                  <span className="font-semibold text-amber-400 font-mono">{job.stops?.length || 0} Lokasi</span>
                </div>
                <div>
                  <span className="text-slate-400 block mb-0.5">Waktu Mulai:</span>
                  <span className="font-semibold text-slate-200 font-mono">
                    {job.startedAt ? new Date(job.startedAt).toLocaleString('id-ID') : '-'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block mb-0.5">Waktu Selesai:</span>
                  <span className="font-semibold text-slate-200 font-mono">
                    {job.completedAt ? new Date(job.completedAt).toLocaleString('id-ID') : '-'}
                  </span>
                </div>
              </div>

              {/* Assignment & Driver Section */}
              <div className="p-3 bg-slate-800/40 rounded-xl border border-slate-800 space-y-3">
                <span className="text-slate-400 font-semibold flex items-center gap-1.5">
                  <Truck className="w-3.5 h-3.5 text-amber-400" /> Alokasi Pengemudi & Armada:
                </span>

                {job.assignment ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs pt-1">
                      <div>
                        <span className="font-bold text-slate-100 block">{job.assignment.driverName}</span>
                        <span className="text-[11px] text-slate-400 font-mono">{job.assignment.driverPhone || '-'}</span>
                      </div>
                      <div className="text-right">
                        <span className="font-mono font-bold text-amber-400 block">{job.assignment.vehicleCode}</span>
                        <span className="text-[10px] text-slate-400">{job.assignment.vehiclePlate || 'No Plate'}</span>
                        <Badge variant="secondary" className="mt-1 block text-[10px]">
                          {job.assignment.status}
                        </Badge>
                      </div>
                    </div>

                    {canManage && ['assigned', 'accepted'].includes(job.assignment.status) && (
                      <div className="pt-2 border-t border-slate-800 space-y-2">
                        <label className="block text-[11px] text-slate-300 font-medium">
                          Batalkan assignment sebelum reassign (alasan wajib)
                        </label>
                        <Input
                          value={cancelReason}
                          onChange={(e) => setCancelReason(e.target.value)}
                          placeholder="Alasan pembatalan, mis. driver sakit"
                          className="h-8 text-xs bg-slate-900 border-slate-700 text-slate-100"
                        />
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={isAssignmentBusy}
                          data-confirm-action=""
                          onClick={handleCancelAssignment}
                          className="h-8 text-xs w-full"
                        >
                          <X className="w-3.5 h-3.5 mr-1" /> Batalkan Assignment
                        </Button>
                      </div>
                    )}

                    {job.assignment.status === 'in_progress' && (
                      <p className="text-[11px] text-amber-300 bg-amber-950/30 border border-amber-800/50 rounded-lg p-2">
                        Trip sedang berjalan. Akhiri atau batalkan trip terlebih dahulu sebelum reassign.
                      </p>
                    )}
                  </div>
                ) : isJobEditable ? (
                  <div className="space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <select
                        value={selectedDriverId}
                        onChange={(e) => setSelectedDriverId(e.target.value)}
                        className="h-8 rounded-lg border border-slate-700 bg-slate-900 px-2 text-xs text-slate-100"
                      >
                        <option value="">Pilih Driver</option>
                        {drivers.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.userName} ({d.userEmail})
                          </option>
                        ))}
                      </select>
                      <select
                        value={selectedVehicleId}
                        onChange={(e) => setSelectedVehicleId(e.target.value)}
                        className="h-8 rounded-lg border border-slate-700 bg-slate-900 px-2 text-xs text-slate-100"
                      >
                        <option value="">Pilih Kendaraan</option>
                        {vehicles.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.code} {v.plateNumber ? `- ${v.plateNumber}` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                    <Button
                      size="sm"
                      disabled={isAssignmentBusy}
                      data-confirm-action=""
                      onClick={handleAssign}
                      className="h-8 text-xs w-full bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold"
                    >
                      <Navigation className="w-3.5 h-3.5 mr-1" /> Tugaskan Driver & Kendaraan
                    </Button>
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-500 italic">Belum ada pengemudi yang dialokasikan.</p>
                )}
              </div>

              {/* Stops Timeline */}
              <div className="space-y-3 pt-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-amber-400" />
                    <span>Urutan Rute Titik Singgah ({job.stops?.length || 0} Titik)</span>
                  </h3>
                  {isJobEditable && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setEditingStopId(null); setNewStopAddress('');
                        setNewStopLat(NaN); setNewStopLng(NaN); setShowAddStopModal(true);
                      }}
                      className="h-6 text-[10px] border-slate-700 bg-slate-800 text-amber-300 hover:bg-slate-700"
                    >
                      <Plus className="w-3 h-3 mr-1" /> Tambah Titik
                    </Button>
                  )}
                </div>

                <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
                  {job.stops && job.stops.map((s: any, idx: number) => {
                    const isPickup = s.stopType === 'pickup';
                    const isActive = idx === activeStopIndex;
                    return (
                      <div
                        key={s.id}
                        onClick={() => setActiveStopIndex(idx)}
                        className={`p-3 rounded-xl border transition-all cursor-pointer text-xs ${
                          isActive
                            ? 'bg-amber-500/10 border-amber-500/60 shadow-sm'
                            : 'bg-slate-800/40 border-slate-800 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-start space-x-3">
                          <div
                            className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-xs shrink-0 mt-0.5 ${
                              isActive
                                ? 'bg-amber-500 text-slate-950'
                                : isPickup
                                ? 'bg-sky-500/20 text-sky-400 border border-sky-500/30'
                                : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                            }`}
                          >
                            {s.sequenceNo || idx + 1}
                          </div>

                          <div className="flex-1">
                            <div className="flex items-center justify-between mb-1">
                              <span
                                className={`font-bold uppercase tracking-wide text-[10px] ${
                                  isPickup ? 'text-sky-400' : 'text-emerald-400'
                                }`}
                              >
                                {s.stopType}
                              </span>
                              <Badge
                                variant={
                                  s.status === 'completed'
                                    ? 'success'
                                    : s.status === 'failed'
                                    ? 'destructive'
                                    : s.status === 'arrived'
                                    ? 'default'
                                    : 'secondary'
                                }
                              >
                                {s.status}
                              </Badge>
                            </div>

                            <div className="text-slate-200 font-medium">{s.address}</div>
                            {isJobEditable && <div className="mt-2 flex gap-2" onClick={event => event.stopPropagation()}>
                              <Button type="button" size="sm" variant="outline" onClick={() => beginEditStop(s)}>Ubah titik</Button>
                              <Button type="button" size="sm" variant="outline" disabled={job.stops.length <= 2 || idx === 0}
                                onClick={() => deleteStop(s)}>Hapus titik</Button>
                            </div>}

                            {s.itemsDescription && (
                              <div className="mt-1 flex items-center gap-1.5 text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded-md">
                                <Package className="w-3 h-3 text-amber-400 shrink-0" />
                                <span className="font-semibold text-amber-400">Muatan:</span>
                                <span className="truncate">{s.itemsDescription}</span>
                              </div>
                            )}

                            {s.proofFileId && (
                              <a
                                href={`/api/v1/proof-files/${s.proofFileId}/download`}
                                target="_blank"
                                rel="noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="mt-1 inline-flex text-[10px] font-semibold text-emerald-400 hover:text-emerald-300"
                              >
                                Lihat foto bukti ↗
                              </a>
                            )}

                            <div className="text-[10px] text-slate-500 mt-1 flex flex-wrap gap-3 font-mono">
                              <span>Lat: {Number(s.latitude).toFixed(4)}, Lng: {Number(s.longitude).toFixed(4)}</span>
                              {s.completedAt && (
                                <span className="text-emerald-400">
                                  Selesai: {new Date(s.completedAt).toLocaleTimeString('id-ID')}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

      </div> : <div className="space-y-4">
        {/* Route map gets the full content width. */}
        <div className="space-y-4">
          <Card className="border-slate-800 bg-slate-900/90 backdrop-blur-md">
            <CardHeader className="pb-3 border-b border-slate-800/80">
              <CardTitle className="text-sm font-semibold text-slate-200 flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <Navigation className="w-4 h-4 text-amber-400" />
                  Peta Rute & Lintasan Titik Singgah
                </span>
                <span className="text-[11px] font-normal text-slate-400">
                  {mapStops.length} Titik Terpasang
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-4">
              <StopPickerMap
                stops={mapStops}
                activeStopIndex={activeStopIndex}
                onSelectLocation={handleSelectLocation}
                onSelectActiveIndex={setActiveStopIndex}
                onAddNewStop={isJobEditable ? handleQuickAddFromMap : undefined}
                readOnly={!isJobEditable}
                expanded
              />
            </CardContent>
          </Card>
        </div>
      </div>}

      {/* Modal Add Stop to Existing Job */}
      {isJobEditable && showAddStopModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4 overflow-y-auto animate-in fade-in-0 duration-200">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl max-w-md w-full p-6 space-y-4 text-slate-100">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center space-x-2">
                <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center font-bold">
                  <MapPin className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-100 text-sm">{editingStopId ? 'Ubah Titik Singgah' : 'Tambah Titik Singgah Baru'}</h3>
                  <p className="text-[11px] text-slate-400">Tugas: {job.referenceNo}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAddStopModal(false)}
                className="text-slate-400 hover:text-slate-200 p-1 rounded-lg hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddStopSubmit} className="space-y-4 text-xs">
              <div>
                <label className="block text-slate-300 mb-1.5 font-medium">Tipe Titik Singgah *</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setNewStopType('pickup')}
                    className={`p-2.5 rounded-lg border text-center font-bold text-xs transition-all ${
                      newStopType === 'pickup'
                        ? 'bg-sky-500/20 border-sky-400 text-sky-300 shadow-sm'
                        : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    PICKUP (Titik Muat)
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewStopType('dropoff')}
                    className={`p-2.5 rounded-lg border text-center font-bold text-xs transition-all ${
                      newStopType === 'dropoff'
                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300 shadow-sm'
                        : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    DROPOFF (Titik Bongkar)
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-slate-300 mb-1 font-medium">
                  Alamat / Nama Lokasi Titik Singgah *
                </label>
                <Input
                  required
                  placeholder="Contoh: Gudang Bahan Baku MM2100 Blok C-3..."
                  value={newStopAddress}
                  onChange={(e) => setNewStopAddress(e.target.value)}
                  className="bg-slate-800 border-slate-700 text-slate-100 text-xs h-9"
                />
              </div>

              {/* Deskripsi Barang / Muatan */}
              <div className="bg-slate-800/60 p-2.5 rounded-lg border border-slate-700 space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-semibold text-amber-400 flex items-center gap-1">
                    <Package className="w-3.5 h-3.5 text-amber-400" />
                    <span>Deskripsi Barang / Muatan:</span>
                  </label>
                  <span className="text-[10px] text-slate-400">{newStopType === 'pickup' ? 'Pilih / Ketik Kustom' : 'Otomatis dari pickup sebelumnya'}</span>
                </div>

                {newStopType === 'dropoff' ? (
                  <p className="rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-200">
                    {cargoPickup?.itemsDescription || 'Pickup sebelumnya belum memiliki muatan'}
                  </p>
                ) : (
                <>
                <div className="flex items-center gap-1.5">
                  <select
                    value={cargoOptions.includes(newStopItemsDescription) ? newStopItemsDescription : ''}
                    onChange={(e) => {
                      if (e.target.value) {
                        setNewStopItemsDescription(e.target.value);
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

                <div className="flex items-center gap-1.5">
                  <Input
                    placeholder="Atau ketik muatan, misal: 50 Dus Obat & Vaksin..."
                    value={newStopItemsDescription}
                    onChange={(e) => setNewStopItemsDescription(e.target.value)}
                    className="bg-slate-800 border-slate-700 text-slate-100 text-xs h-8 flex-1"
                  />
                  {newStopItemsDescription && !cargoOptions.includes(newStopItemsDescription.trim()) && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => handleAddCargoOption(newStopItemsDescription)}
                      className="h-8 px-2 text-[10px] bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border-amber-500/40 shrink-0"
                    >
                      <Plus className="w-3 h-3 mr-0.5" /> + Dropdown
                    </Button>
                  )}
                </div>
                </>
                )}
              </div>

              {/* Preset Hubs Quick Pick */}
              <div>
                <label className="block text-slate-400 mb-1 font-medium text-[11px] flex items-center gap-1">
                  <Compass className="w-3.5 h-3.5 text-amber-400" />
                  Pilih Cepat dari Hub / Gudang Tersedia:
                </label>
                <div className="grid grid-cols-2 gap-1.5 max-h-28 overflow-y-auto pr-1">
                  {PRESET_HUBS.slice(0, 6).map((preset) => (
                    <button
                      key={preset.name}
                      type="button"
                      onClick={() => {
                        setNewStopAddress(preset.name);
                        setNewStopLat(preset.lat);
                        setNewStopLng(preset.lng);
                      }}
                      className="text-left p-1.5 rounded bg-slate-800/80 border border-slate-700/80 hover:bg-slate-700 text-[10px] text-slate-200 truncate"
                      title={preset.name}
                    >
                      {preset.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
                <div>
                  <label className="text-[10px] text-slate-400 block mb-0.5">Latitude</label>
                  <Input
                    type="number"
                    step="any"
                    required
                    value={Number.isFinite(newStopLat) ? newStopLat : ''}
                    onChange={(e) => setNewStopLat(e.target.value === '' ? NaN : Number(e.target.value))}
                    className="bg-slate-800 border-slate-700 text-slate-100 text-xs h-8 font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 block mb-0.5">Longitude</label>
                  <Input
                    type="number"
                    step="any"
                    required
                    value={Number.isFinite(newStopLng) ? newStopLng : ''}
                    onChange={(e) => setNewStopLng(e.target.value === '' ? NaN : Number(e.target.value))}
                    className="bg-slate-800 border-slate-700 text-slate-100 text-xs h-8 font-mono"
                  />
                </div>
              </div>

              <div className="flex justify-end space-x-2 pt-3 border-t border-slate-800">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowAddStopModal(false)}
                  className="border-slate-700 bg-slate-800 text-slate-300 text-xs"
                >
                  Batal
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={isSubmittingStop}
                  className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs"
                >
                  {isSubmittingStop ? 'Menyimpan...' : 'Simpan Titik Baru'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
