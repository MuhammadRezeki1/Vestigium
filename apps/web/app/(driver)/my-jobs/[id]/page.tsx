'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useParams } from 'next/navigation';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api-client';
import { useToast } from '@/components/ui/notification';
import { ArrowLeft, CheckCircle2, XCircle, MapPin, Camera, X, AlertTriangle, Navigation, Package } from 'lucide-react';

// Dynamic import for MapLibre
const DriverTripMap = dynamic(
  () => import('@/components/fleet-map/driver-trip-map').then((m) => m.DriverTripMap),
  {
    ssr: false,
    loading: () => (
      <div className="h-72 w-full rounded-2xl border border-slate-800 bg-slate-900 flex flex-col items-center justify-center text-slate-400 text-xs gap-2">
        <div className="w-6 h-6 rounded-full border-2 border-amber-400 border-t-transparent animate-spin" />
        <span>Memuat Peta Rute Penugasan...</span>
      </div>
    ),
  }
);

export default function DriverJobDetailPage() {
  const params = useParams();
  const id = params?.id as string;
  const { success: toastSuccess, error: toastError } = useToast();

  const [job, setJob] = useState<any | null>(null);
  const [activeStopIndex, setActiveStopIndex] = useState<number>(0);
  const [isLoading, setIsLoading] = useState(true);

  // Complete Modal State
  const [completingStop, setCompletingStop] = useState<any | null>(null);
  const [recipientName, setRecipientName] = useState('');
  const [completionNote, setCompletionNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Fail Modal State
  const [failingStop, setFailingStop] = useState<any | null>(null);
  const [failureReason, setFailureReason] = useState('');

  const loadJob = async () => {
    try {
      const res = await apiFetch(`/jobs/${id}`);
      setJob(res?.data || res);
    } catch (err: any) {
      console.error('Failed to load job stops:', err);
      toastError(err.message || 'Gagal memuat detail stop');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (id) loadJob();
  }, [id]);

  const handleArrive = async (stopId: string) => {
    try {
      await apiFetch(`/stops/${stopId}/events`, {
        method: 'POST',
        body: JSON.stringify({
          clientEventId: crypto.randomUUID(),
          eventType: 'arrived',
          occurredAt: new Date().toISOString(),
        }),
      });
      toastSuccess('Status kedatangan (Arrived) berhasil dicatat!');
      await loadJob();
    } catch (err: any) {
      toastError(err.message || 'Gagal mencatat kedatangan');
    }
  };

  const handleCompleteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completingStop) return;

    setIsSubmitting(true);
    try {
      await apiFetch(`/stops/${completingStop.id}/events`, {
        method: 'POST',
        body: JSON.stringify({
          clientEventId: crypto.randomUUID(),
          eventType: 'completed',
          occurredAt: new Date().toISOString(),
          recipientName: recipientName.trim() || undefined,
          note: completionNote.trim() || undefined,
        }),
      });

      toastSuccess(`Stop #${completingStop.sequenceNo} berhasil diselesaikan!`);
      setCompletingStop(null);
      setRecipientName('');
      setCompletionNote('');
      await loadJob();
    } catch (err: any) {
      toastError(err.message || 'Gagal menyelesaikan stop');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleFailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!failingStop || !failureReason.trim()) {
      toastError('Alasan kegagalan wajib diisi');
      return;
    }

    setIsSubmitting(true);
    try {
      await apiFetch(`/stops/${failingStop.id}/events`, {
        method: 'POST',
        body: JSON.stringify({
          clientEventId: crypto.randomUUID(),
          eventType: 'failed',
          occurredAt: new Date().toISOString(),
          failureReason: failureReason.trim(),
        }),
      });

      toastSuccess(`Kegagalan stop dicatat untuk laporan dispatcher.`);
      setFailingStop(null);
      setFailureReason('');
      await loadJob();
    } catch (err: any) {
      toastError(err.message || 'Gagal mencatat kegagalan stop');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading || !job) {
    return (
      <div className="p-12 text-center text-xs text-slate-400">
        <div className="w-6 h-6 border-2 border-amber-400 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
        Memuat detail stops penugasan...
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between border-b border-slate-800 pb-4">
        <div className="flex items-center space-x-3">
          <Link href="/my-jobs">
            <Button variant="outline" size="sm" className="h-8 border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200">
              <ArrowLeft className="w-3.5 h-3.5 mr-1" /> Kembali
            </Button>
          </Link>
          <span className="text-slate-600">|</span>
          <span className="font-mono font-bold text-amber-400 text-base">{job.referenceNo}</span>
        </div>

        <div className="flex items-center space-x-2">
          {job.assignment?.status === 'in_progress' && !job.assignment?.tripEndedAt && (
            <Link href={job.assignment?.tripId ? `/trip?tripId=${job.assignment.tripId}` : '/trip'}>
              <Button
                size="sm"
                className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs h-8"
              >
                <Navigation className="w-3.5 h-3.5 mr-1.5" /> Live GPS & Trip
              </Button>
            </Link>
          )}
          <Button
            asChild
            size="sm"
            variant="outline"
            className="border-rose-800/80 bg-rose-950/40 hover:bg-rose-900/50 text-rose-300 text-xs h-8"
          >
            <Link
              href={`/report-incident?jobId=${job.id}${
                job.assignment?.vehicleId ? `&vehicleId=${job.assignment.vehicleId}` : ''
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5 mr-1.5" /> Laporkan Kendala / Insiden
            </Link>
          </Button>
        </div>
      </div>

      <div className="bg-slate-900/80 p-5 rounded-2xl border border-slate-800 text-xs backdrop-blur-md">
        <div className="font-bold text-slate-100 text-base">{job.title}</div>
        <div className="text-slate-400 mt-1 flex items-center gap-1.5">
          <span>Pelanggan:</span>
          <span className="font-semibold text-slate-200">{job.customer?.name || 'Tugas Internal'}</span>
        </div>
      </div>

      {job.assignment?.vehiclePoolLocation && <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 text-sm"><p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Pool awal armada {job.assignment.vehicleCode}</p><p className="mt-1 text-slate-100">{job.assignment.vehiclePoolLocation}</p>{job.assignment.vehiclePoolLatitude !== null && job.assignment.vehiclePoolLongitude !== null && <a className="mt-2 inline-block text-amber-300 underline" href={`https://www.google.com/maps/search/?api=1&query=${job.assignment.vehiclePoolLatitude},${job.assignment.vehiclePoolLongitude}`} target="_blank" rel="noopener noreferrer">Buka titik pool di Google Maps</a>}<p className="mt-2 text-xs text-slate-400">Lokasi awal armada, bukan posisi GPS terkini.</p></div>}

      {/* Peta Rute Penugasan */}
      {job.stops && job.stops.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Navigation className="w-3.5 h-3.5 text-amber-400" />
              <span>Peta Rute Titik Singgah Pengemudi</span>
            </h2>
            <span className="text-[11px] text-slate-500 font-mono">
              {job.stops.length} Lokasi
            </span>
          </div>
          <DriverTripMap
            stops={job.stops.map((s: any, idx: number) => ({
              id: s.id,
              sequenceNo: s.sequenceNo || idx + 1,
              stopType: s.stopType,
              address: s.address,
              itemsDescription: s.itemsDescription,
              lat: Number(s.latitude),
              lng: Number(s.longitude),
              status: s.status,
            }))}
            activeStopIndex={activeStopIndex}
            onSelectStop={(idx) => setActiveStopIndex(idx)}
          />
        </div>
      )}

      <div className="flex items-center justify-between">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
          <MapPin className="w-4 h-4 text-amber-400" />
          <span>Daftar Urutan Stop ({job.stops?.length || 0} Titik)</span>
        </h2>
      </div>

      <div className="space-y-3">
        {job.stops && job.stops.map((s: any, idx: number) => {
          const isActive = idx === activeStopIndex;
          return (
          <Card
            key={s.id}
            onClick={() => setActiveStopIndex(idx)}
            className={`border transition-all overflow-hidden cursor-pointer ${
              isActive
                ? 'bg-amber-500/10 border-amber-500/60 shadow-md ring-1 ring-amber-500/40'
                : 'border-slate-800 bg-slate-900/80 backdrop-blur-md hover:border-slate-700'
            }`}
          >
            <div className="p-5 space-y-4 text-xs">
              <div className="flex items-start justify-between">
                <div className="flex items-center space-x-2.5">
                  <div
                    className={`w-7 h-7 rounded-full font-bold flex items-center justify-center text-xs ${
                      isActive
                        ? 'bg-amber-500 text-slate-950 font-black'
                        : 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                    }`}
                  >
                    {s.sequenceNo}
                  </div>
                  <span className="font-bold text-slate-200 uppercase tracking-wide text-xs">
                    {s.stopType === 'pickup' ? 'PICKUP (AMBIL)' : 'DROPOFF (BONGKAR)'}
                  </span>
                </div>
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

              <div className="text-slate-300 font-medium pl-9 text-sm">{s.address}</div>

              {/* Deskripsi Barang / Muatan */}
              {s.itemsDescription && (
                <div className="ml-9 p-2.5 rounded-lg bg-amber-950/20 border border-amber-500/30 text-amber-200">
                  <div className="flex items-center gap-1.5 font-bold text-[11px] text-amber-300 mb-0.5">
                    <Package className="w-3.5 h-3.5 text-amber-400" />
                    <span>Deskripsi Muatan / Barang:</span>
                  </div>
                  <p className="text-xs text-slate-200 pl-5">{s.itemsDescription}</p>
                </div>
              )}

              {/* Stop Actions */}
              <div className="pt-2 pl-9 flex flex-wrap gap-2">
                {s.status === 'pending' && (
                  <Button
                    size="lg"
                    data-confirm-action=""
                    onClick={() => handleArrive(s.id)}
                    className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs h-10 px-5 shadow-md shadow-amber-500/20"
                  >
                    <MapPin className="w-4 h-4 mr-2" /> Tiba di Lokasi (Arrive)
                  </Button>
                )}

                {s.status === 'arrived' && (
                  <>
                    <Button
                      size="lg"
                      onClick={() => setCompletingStop(s)}
                      className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs h-10 px-5"
                    >
                      <CheckCircle2 className="w-4 h-4 mr-1.5" /> Konfirmasi Selesai
                    </Button>
                    <Button
                      size="lg"
                      variant="destructive"
                      onClick={() => setFailingStop(s)}
                      className="h-10 text-xs px-5 font-semibold"
                    >
                      <XCircle className="w-4 h-4 mr-1.5" /> Gagal Selesai
                    </Button>
                  </>
                )}

                {s.status === 'failed' && (
                  <Button
                    size="sm"
                    variant="outline"
                    data-confirm-action=""
                    onClick={() => handleArrive(s.id)}
                    className="text-xs border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200"
                  >
                    Coba Ulang Stop Ini
                  </Button>
                )}
              </div>
            </div>
          </Card>
        );
        })}
      </div>

      {/* Complete Stop Dialog */}
      {completingStop && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4 animate-in fade-in-0 duration-200">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl max-w-sm w-full p-6 space-y-4 text-slate-100">
            <h3 className="font-bold text-slate-100 text-base">Selesaikan Stop #{completingStop.sequenceNo}</h3>
            <p className="text-xs text-slate-400">
              Konfirmasi penyelesaian stop dan catat nama penerima / bukti serah terima.
            </p>

            <form onSubmit={handleCompleteSubmit} className="space-y-4 text-xs">
              <div>
                <label className="block text-slate-300 mb-1 font-medium">Nama Penerima</label>
                <Input
                  placeholder="Pak Budi / Staff Toko..."
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  className="bg-slate-800 border-slate-700 text-slate-100 h-9"
                />
              </div>

              <div>
                <label className="block text-slate-300 mb-1 font-medium">Catatan (Opsional)</label>
                <Input
                  placeholder="Barang diterima lengkap dan utuh..."
                  value={completionNote}
                  onChange={(e) => setCompletionNote(e.target.value)}
                  className="bg-slate-800 border-slate-700 text-slate-100 h-9"
                />
              </div>

              <div className="flex justify-end space-x-2 pt-3 border-t border-slate-800">
                <Button type="button" variant="outline" size="sm" onClick={() => setCompletingStop(null)} className="border-slate-700 text-slate-300">
                  Batal
                </Button>
                <Button type="submit" size="sm" disabled={isSubmitting} className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold">
                  {isSubmitting ? 'Memproses...' : 'Konfirmasi Selesai'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Fail Stop Dialog */}
      {failingStop && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4 animate-in fade-in-0 duration-200">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl max-w-sm w-full p-6 space-y-4 text-slate-100">
            <h3 className="font-bold text-slate-100 text-base">Catat Kendala Stop</h3>
            <p className="text-xs text-slate-400">
              Alasan kegagalan wajib diisi untuk pelaporan tim dispatcher (misal: Toko tutup, penerima tidak di tempat).
            </p>

            <form onSubmit={handleFailSubmit} className="space-y-4 text-xs">
              <div>
                <label className="block text-slate-300 mb-1 font-medium">Alasan Kegagalan *</label>
                <textarea
                  required
                  rows={3}
                  placeholder="Toko tutup / Penerima menolak menerima kargo..."
                  value={failureReason}
                  onChange={(e) => setFailureReason(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-800 p-3 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-rose-400"
                />
              </div>

              <div className="flex justify-end space-x-2 pt-3 border-t border-slate-800">
                <Button type="button" variant="outline" size="sm" onClick={() => setFailingStop(null)} className="border-slate-700 text-slate-300">
                  Batal
                </Button>
                <Button type="submit" variant="destructive" size="sm" disabled={isSubmitting} className="font-bold">
                  {isSubmitting ? 'Menyimpan...' : 'Simpan Kegagalan'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
