'use client';

import React, { useCallback, useEffect, useState, useRef, Suspense } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { GpsTracker } from '@/features/gps/gps-tracker';
import {
  enqueuePendingAction,
  getPendingActions,
  markActionInFlight,
  removePendingAction,
  resetInFlightActions,
} from '@/features/gps/offline-store';
import { apiFetch, apiUpload, ApiError, sha256Hex } from '@/lib/api-client';
import { useToast } from '@/components/ui/notification';
import {
  Navigation,
  Wifi,
  WifiOff,
  AlertTriangle,
  Clock,
  Compass,
  CheckCircle2,
  StopCircle,
  Eye,
  EyeOff,
  Radio,
  Send,
  Package,
  MapPin,
  Check,
  XCircle,
  X,
  Layers,
  ArrowRight,
} from 'lucide-react';

// Client-only dynamic MapLibre import
const DriverTripMap = dynamic(
  () => import('@/components/fleet-map/driver-trip-map').then((m) => m.DriverTripMap),
  {
    ssr: false,
    loading: () => (
      <div className="h-72 w-full rounded-2xl border border-slate-800 bg-slate-900 flex flex-col items-center justify-center text-slate-400 text-xs gap-2">
        <div className="w-6 h-6 rounded-full border-2 border-amber-400 border-t-transparent animate-spin" />
        <span>Memuat Peta Navigasi Driver...</span>
      </div>
    ),
  }
);

function DriverTripPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tripIdParam = searchParams.get('tripId');
  const { success: toastSuccess, error: toastError, warning: toastWarning } = useToast();

  const [activeTrip, setActiveTrip] = useState<any | null>(null);
  const [jobStops, setJobStops] = useState<any[]>([]);
  const [activeStopIndex, setActiveStopIndex] = useState<number>(0);
  const [endedTrip, setEndedTrip] = useState<any | null>(null);

  const [trackerStatus, setTrackerStatus] = useState<any>({
    isWatching: false,
    isOnline: true,
    isForeground: true,
    pendingCount: 0,
    rejectedCount: 0,
  });
  const [lastPosition, setLastPosition] = useState<any | null>(null);
  const [trackedPoints, setTrackedPoints] = useState<Array<{ latitude: number; longitude: number }>>([]);
  const [pendingSyncMessage, setPendingSyncMessage] = useState<string>('');
  const [isLoading, setIsLoading] = useState(true);
  const [tripLoadError, setTripLoadError] = useState('');

  // Stop Action Modals
  const [completingStop, setCompletingStop] = useState<any | null>(null);
  const [recipientName, setRecipientName] = useState('');
  const [completionNote, setCompletionNote] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofPreview, setProofPreview] = useState<string | null>(null);
  const [isSubmittingStop, setIsSubmittingStop] = useState(false);
  const [pendingArrivalStop, setPendingArrivalStop] = useState<any | null>(null);
  const [arrivalDistance, setArrivalDistance] = useState<number | null>(null);
  const [sheetExpanded, setSheetExpanded] = useState(false);
  const [gpsDiagnosticOpen, setGpsDiagnosticOpen] = useState(false);

  const [failingStop, setFailingStop] = useState<any | null>(null);
  const [failureReason, setFailureReason] = useState('');

  // End Trip Modal
  const [endTripModal, setEndTripModal] = useState(false);
  const [endReason, setEndReason] = useState<'completed' | 'aborted'>('completed');
  const [abortDesc, setAbortDesc] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const trackerRef = useRef<GpsTracker | null>(null);
  const touchStartY = useRef<number | null>(null);

  const refreshJobStops = useCallback(async (jobId: string, preserveSelection = false) => {
    try {
      const res: any = await apiFetch(`/jobs/${jobId}`);
      const stops = res?.stops || res?.data?.stops || [];
      setJobStops(stops);
      const next = stops.findIndex((stop: any) => stop.status !== 'completed');
      setActiveStopIndex(current => preserveSelection && current < stops.length
        ? current
        : next >= 0 ? next : Math.max(0, stops.length - 1));
    } catch (err) {
      console.error('Failed to reload job stops:', err);
    }
  }, []);

  useEffect(() => {
    if (!activeTrip?.jobId) return;
    const jobId = activeTrip.jobId;
    const refreshVisible = () => {
      if (document.visibilityState === 'visible') void refreshJobStops(jobId, true);
    };
    const interval = window.setInterval(refreshVisible, 20_000);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refreshVisible);
    };
  }, [activeTrip?.jobId, refreshJobStops]);

  useEffect(() => {
    async function loadActiveTrip() {
      setIsLoading(true);
      setTripLoadError('');
      try {
        const tripContext: any = await apiFetch('/trips/current');
        const current = tripContext?.activeTrip;

        if (!current) {
          setEndedTrip(tripContext?.endedTrip ?? null);
          setActiveTrip(null);
          setJobStops([]);
          return;
        }

        setEndedTrip(null);
        const tId = current.tripId as string;
        if (tripIdParam && tripIdParam !== tId) {
          console.warn(
            `[DriverTripPage] tripId pada URL (${tripIdParam}) bukan trip aktif driver (${tId}); memakai trip aktif dari server.`
          );
        }

        setActiveTrip(current);

        // Load stops details including cargo descriptions
        try {
          const jobDetailRes: any = await apiFetch(`/jobs/${current.jobId}`);
          const stops = jobDetailRes?.stops || jobDetailRes?.data?.stops || [];
          setJobStops(stops);
          const next = stops.findIndex((stop: any) => stop.status !== 'completed');
          setActiveStopIndex(next >= 0 ? next : 0);
        } catch (stopErr) {
          console.error('Failed to fetch job stops:', stopErr);
        }

        // Muat jejak GPS yang sudah tersimpan server sebagai riwayat teramati.
        try {
          const track: any = await apiFetch(`/trips/${tId}/track`);
          const points: any[] = track?.points || track?.data?.points || [];
          setTrackedPoints(
            points.map((p) => ({ latitude: Number(p.latitude), longitude: Number(p.longitude) }))
          );
        } catch (trackErr) {
          console.warn('Failed to load trip track:', trackErr);
        }

        // Initialize GPS Tracker
        const tracker = new GpsTracker({
          tripId: tId,
          onPositionUpdate: (pos) => {
            setLastPosition(pos);
            setTrackedPoints((prev) => {
              const last = prev[prev.length - 1];
              if (last && last.latitude === pos.latitude && last.longitude === pos.longitude) {
                return prev;
              }
              return [...prev, { latitude: pos.latitude, longitude: pos.longitude }].slice(-5000);
            });
          },
          onStatusChange: (status) => {
            setTrackerStatus(status);
          },
        });

        tracker.start();
        trackerRef.current = tracker;
      } catch (err) {
        console.error('Failed to load active trip:', err);
        setTripLoadError(err instanceof Error ? err.message : 'Data perjalanan gagal dimuat.');
      } finally {
        setIsLoading(false);
      }
    }

    loadActiveTrip();

    return () => {
      trackerRef.current?.destroy();
    };
  }, [tripIdParam]);

  // Sinkronkan aksi end-trip yang sempat diantrekan saat offline.
  useEffect(() => {
    let cancelled = false;

    const flushPendingActions = async () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      await resetInFlightActions();
      const actions = await getPendingActions('end_trip');
      for (const action of actions) {
        if (cancelled) return;
        await markActionInFlight(action.id);
        try {
          await apiFetch(`/trips/${action.tripId}/end`, {
            method: 'POST',
            body: JSON.stringify(action.payload),
          });
          await removePendingAction(action.id);
          if (!cancelled) {
            setPendingSyncMessage('');
            toastSuccess('Aksi akhir trip tertunda berhasil disinkronkan ke server.');
          }
        } catch (err) {
          console.warn('Pending end-trip action still not acknowledged:', err);
        }
      }
    };

    flushPendingActions().catch(console.error);
    window.addEventListener('online', flushPendingActions);

    return () => {
      cancelled = true;
      window.removeEventListener('online', flushPendingActions);
    };
  }, [toastSuccess]);

  const handleSimulatePoint = async () => {
    if (!trackerRef.current) return;
    // Current point baseline or Jakarta area
    const baseLat = lastPosition?.latitude || -6.1754;
    const baseLng = lastPosition?.longitude || 106.8272;
    const lat = baseLat + (Math.random() - 0.5) * 0.005;
    const lng = baseLng + (Math.random() - 0.5) * 0.005;
    await trackerRef.current.recordSimulatedPoint(lat, lng, 8.5);
    toastSuccess('1 titik GPS simulasi berhasil dikirim ke server.');
  };

  const distanceToStop = (stop: any) => {
    if (!lastPosition || !Number.isFinite(Number(stop.latitude)) || !Number.isFinite(Number(stop.longitude))) return null;
    const rad = (degrees: number) => (degrees * Math.PI) / 180;
    const lat1 = rad(lastPosition.latitude);
    const lat2 = rad(Number(stop.latitude));
    const dLat = lat2 - lat1;
    const dLng = rad(Number(stop.longitude) - lastPosition.longitude);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
    return Math.round(6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
  };

  // Require a fresh, sufficiently accurate foreground GPS fix within the stop geofence.
  const handleArrive = async (stop: any) => {
    const distance = distanceToStop(stop);
    const accuracy = Number(lastPosition?.accuracyM);
    const capturedAt = lastPosition?.capturedAt ? new Date(lastPosition.capturedAt).getTime() : 0;
    const isFresh = capturedAt > 0 && Date.now() - capturedAt <= 60_000;
    if (distance === null || !Number.isFinite(accuracy) || accuracy > 50 || !isFresh) {
      toastWarning(!lastPosition ? 'Menunggu lokasi GPS. Aktifkan izin lokasi dan coba lagi.' : accuracy > 50 ? 'Akurasi GPS belum cukup. Pindah ke area terbuka lalu coba lagi.' : 'Lokasi GPS sudah lama. Tunggu pembaruan posisi sebelum tiba.');
      return;
    }
    if (distance > 100) {
      toastWarning(`Anda masih ${distance} m dari lokasi. Status tiba dapat dicatat dalam radius 100 m.`);
      return;
    }
    setArrivalDistance(distance);
    setPendingArrivalStop(stop);
  };

  const confirmArrival = async () => {
    if (!pendingArrivalStop) return;
    try {
      await apiFetch(`/stops/${pendingArrivalStop.id}/events`, {
        method: 'POST',
        body: JSON.stringify({
          clientEventId: crypto.randomUUID(),
          eventType: 'arrived',
          occurredAt: new Date().toISOString(),
        }),
      });
      toastSuccess(`Tiba di ${pendingArrivalStop.address} berhasil dicatat.`);
      setPendingArrivalStop(null);
      if (activeTrip?.jobId) {
        await refreshJobStops(activeTrip.jobId);
      }
    } catch (err: any) {
      const arrivalErrors: Record<string, string> = {
        GPS_REQUIRED: 'Titik GPS belum diterima server. Tunggu sinkronisasi lalu coba lagi.',
        GPS_STALE: 'Titik GPS terakhir sudah lama. Tunggu pembaruan lokasi lalu coba lagi.',
        GPS_INACCURATE: 'Akurasi GPS yang diterima server belum cukup. Pindah ke area terbuka lalu coba lagi.',
        OUTSIDE_STOP_RADIUS: 'Titik GPS yang diterima server masih di luar radius 100 m dari tujuan.',
      };
      toastError(err instanceof ApiError && arrivalErrors[err.code]
        ? arrivalErrors[err.code]
        : err?.message || 'Gagal mencatat kedatangan di stop');
    }
  };

  const resetProofState = () => {
    setProofFile(null);
    setProofPreview((previous) => {
      if (previous) URL.revokeObjectURL(previous);
      return null;
    });
  };

  const handleProofSelected = (file: File | null) => {
    resetProofState();
    if (!file) return;

    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type)) {
      toastError('Format bukti harus JPEG, PNG, atau WebP.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toastError('Ukuran foto bukti maksimal 10 MB.');
      return;
    }

    setProofFile(file);
    setProofPreview(URL.createObjectURL(file));
  };

  // Stop Action: Complete (dropoff wajib foto bukti terverifikasi)
  const handleCompleteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completingStop) return;

    const requiresProof = completingStop.stopType === 'dropoff';
    if (requiresProof && !proofFile) {
      toastError('Foto bukti wajib diunggah untuk menyelesaikan dropoff.');
      return;
    }

    setIsSubmittingStop(true);
    try {
      let uploadId: string | undefined;

      if (proofFile) {
        const buffer = await proofFile.arrayBuffer();
        const checksumSha256 = await sha256Hex(buffer);

        const intent: any = await apiFetch(`/stops/${completingStop.id}/proof-uploads`, {
          method: 'POST',
          body: JSON.stringify({
            mimeType: proofFile.type,
            sizeBytes: proofFile.size,
            checksumSha256,
          }),
        });

        await apiUpload(intent.uploadUrl, proofFile, proofFile.type);
        await apiFetch(`/proof-uploads/${intent.uploadId}/confirm`, { method: 'POST' });
        uploadId = intent.uploadId;
      }

      await apiFetch(`/stops/${completingStop.id}/events`, {
        method: 'POST',
        body: JSON.stringify({
          clientEventId: crypto.randomUUID(),
          eventType: 'completed',
          occurredAt: new Date().toISOString(),
          recipientName: recipientName.trim() || undefined,
          note: completionNote.trim() || undefined,
          uploadId,
        }),
      });

      toastSuccess(`Stop #${completingStop.sequenceNo} berhasil diselesaikan!`);
      setCompletingStop(null);
      setRecipientName('');
      setCompletionNote('');
      resetProofState();
      if (activeTrip?.jobId) {
        await refreshJobStops(activeTrip.jobId);
      }
    } catch (err: any) {
      toastError(err.message || 'Gagal menyelesaikan stop');
    } finally {
      setIsSubmittingStop(false);
    }
  };

  // Stop Action: Fail
  const handleFailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!failingStop || !failureReason.trim()) {
      toastError('Alasan kegagalan wajib diisi');
      return;
    }

    setIsSubmittingStop(true);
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
      if (activeTrip?.jobId) {
        await refreshJobStops(activeTrip.jobId);
      }
    } catch (err: any) {
      toastError(err.message || 'Gagal mencatat kegagalan stop');
    } finally {
      setIsSubmittingStop(false);
    }
  };

  const handleEndTripSubmit = async () => {
    if (!activeTrip) return;
    setIsSubmitting(true);

    const payload = {
      endReason,
      incidentDescription: endReason === 'aborted' ? abortDesc : undefined,
    };

    try {
      await apiFetch(`/trips/${activeTrip.tripId}/end`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      trackerRef.current?.stop();
      toastSuccess('Perjalanan armada (Trip) berhasil diakhiri.');
      router.push('/my-jobs');
    } catch (err: any) {
      const isNetworkFailure =
        typeof navigator !== 'undefined' && !navigator.onLine
          ? true
          : err?.name === 'TypeError' || err?.status === 0;

      if (isNetworkFailure) {
        // Aksi end trip disimpan sebagai pending; server belum mengakui.
        await enqueuePendingAction({
          id: crypto.randomUUID(),
          type: 'end_trip',
          tripId: activeTrip.tripId,
          payload,
        });
        trackerRef.current?.stop();
        setEndTripModal(false);
        setPendingSyncMessage(
          'Akhir trip belum dikonfirmasi server. Aksi tersimpan lokal dan akan disinkronkan saat koneksi pulih.'
        );
        toastWarning('End trip menunggu sinkronisasi. Jangan mulai trip baru di perangkat ini.');
      } else {
        toastError(err.message || 'Gagal mengakhiri trip');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="mx-auto max-w-[1440px] animate-pulse space-y-4 p-2" aria-label="Memuat perjalanan">
        <div className="h-20 rounded-2xl bg-[#111A2D]" />
        <div className="grid gap-4 lg:grid-cols-12"><div className="h-[42svh] min-h-[320px] rounded-2xl bg-[#111A2D] lg:col-span-8"/><div className="hidden h-[420px] rounded-2xl bg-[#111A2D] lg:block lg:col-span-4"/></div>
        <div className="h-48 rounded-2xl bg-[#111A2D]" />
        <p className="text-center text-xs text-slate-400">Memuat data perjalanan dan peta…</p>
      </div>
    );
  }

  if (endedTrip && !activeTrip) {
    return (
      <div className="space-y-6 max-w-xl mx-auto">
        <div className="border-b border-slate-800 pb-4">
          <h1 className="text-2xl font-bold text-slate-100 flex items-center gap-2">
            <CheckCircle2 className="w-6 h-6 text-emerald-400" />
            <span>Trip Telah Diakhiri</span>
          </h1>
        </div>
        <Card className="border-slate-800 bg-slate-900/80 backdrop-blur-md">
          <CardContent className="p-8 text-center text-xs text-slate-300 space-y-4">
            <div className="w-12 h-12 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto border border-emerald-500/30">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div className="font-semibold text-sm text-slate-100">
              Perjalanan untuk tugas <span className="text-amber-400 font-mono">{endedTrip.jobReference}</span> telah diakhiri.
            </div>
            <p className="text-slate-400 max-w-sm mx-auto">
              Pelacakan GPS untuk trip ini telah ditutup. Silakan kembali ke daftar tugas untuk menerima atau memulai penugasan baru.
            </p>
            <div className="pt-2">
              <Button onClick={() => router.push('/my-jobs')} className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs">
                Buka Halaman Tugas Saya
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (tripLoadError && !activeTrip) {
    return <div role="alert" className="mx-auto max-w-xl rounded-2xl border border-rose-900 bg-[#111A2D] p-6 text-center"><AlertTriangle className="mx-auto h-8 w-8 text-rose-300"/><h1 className="mt-3 text-lg font-semibold">Perjalanan belum dapat dimuat</h1><p className="mt-2 text-sm text-slate-300">{tripLoadError}</p><Button onClick={() => window.location.reload()} className="mt-4 min-h-11 bg-sky-500 text-slate-950 hover:bg-sky-400">Coba lagi</Button></div>;
  }

  if (!activeTrip) {
    return (
      <div className="space-y-6 max-w-xl mx-auto">
        <div className="border-b border-slate-800 pb-4">
          <h1 className="text-2xl font-bold text-slate-100 flex items-center gap-2">
            <Navigation className="w-6 h-6 text-amber-400" />
            <span>Pelacakan Perjalanan Armada</span>
          </h1>
        </div>
        <Card className="border-slate-800 bg-slate-900/80 backdrop-blur-md">
          <CardContent className="p-12 text-center text-xs text-slate-400 space-y-4">
            <Compass className="w-12 h-12 text-slate-600 mx-auto" />
            <div className="font-semibold text-sm text-slate-200">Tidak ada perjalanan armada yang sedang berlangsung</div>
            <p className="text-slate-500 max-w-sm mx-auto">
              Silakan periksa halaman tugas Anda dan mulai perjalanan saat siap berangkat.
            </p>
            <div className="pt-2">
              <Button onClick={() => router.push('/my-jobs')} className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs">
                Buka Halaman Tugas Saya
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const incidentHref = activeTrip.jobId
    ? `/report-incident?jobId=${activeTrip.jobId}`
    : `/report-incident?vehicleId=${activeTrip.vehicleId || ''}`;

  const finishedStops = jobStops.filter((stop) => stop.status === 'completed').length;
  const nextStopIndex = jobStops.findIndex((stop) => stop.status !== 'completed');
  const currentStopIndex = nextStopIndex >= 0 ? nextStopIndex : Math.max(0, jobStops.length - 1);
  const currentStop = jobStops[currentStopIndex];
  const currentDistance = currentStop ? distanceToStop(currentStop) : null;
  const etaText = currentDistance === null
    ? 'Menunggu GPS'
    : currentDistance < 1000
      ? `±${Math.max(1, Math.round(currentDistance / 500))} mnt`
      : `±${Math.max(2, Math.round(currentDistance / 500))} mnt`;
  const lastGpsText = lastPosition?.capturedAt
    ? new Date(lastPosition.capturedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
    : 'Belum ada titik';

  return (
    <div className="space-y-4 max-w-[1440px] mx-auto pb-28 md:pb-8 text-slate-100">
      <section className="rounded-2xl border border-slate-800 bg-[#111A2D] px-4 py-3 md:px-5">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5 md:items-center">
          <div><p className="text-[11px] text-slate-400">Perjalanan</p><p className="font-semibold text-sm">{activeTrip.jobReference}</p></div>
          <div><p className="text-[11px] text-slate-400">Kendaraan</p><p className="font-semibold text-sm">{activeTrip.vehicleCode || 'Armada'}</p></div>
          <div><p className="text-[11px] text-slate-400">Progres</p><p className="font-semibold text-sm">{finishedStops} dari {jobStops.length} stop</p></div>
          <div><p className="text-[11px] text-slate-400">ETA tujuan</p><p className="font-semibold text-sm">{etaText}</p></div>
          <div><p className="text-[11px] text-slate-400">Pembaruan GPS</p><p className="font-semibold text-sm">{lastGpsText}</p></div>
        </div>
      </section>

      {pendingSyncMessage && <div role="status" className="rounded-xl border border-amber-800 bg-amber-950/40 px-4 py-3 text-sm text-amber-200">{pendingSyncMessage}</div>}
      {!trackerStatus.isForeground && <div role="status" className="rounded-xl border border-amber-800 bg-amber-950/40 px-4 py-3 text-sm text-amber-200">GPS mungkin terjeda saat aplikasi berada di latar belakang atau layar terkunci. Buka aplikasi agar posisi diperbarui.</div>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <section className="lg:col-span-8 lg:sticky lg:top-20">
          <div className="relative">
            <DriverTripMap
              className="h-[42svh] min-h-[320px] max-h-[560px] lg:h-[calc(100vh-250px)] lg:min-h-[520px]"
              trackedPoints={trackedPoints}
              stops={jobStops.map((s, idx) => ({ id: s.id, sequenceNo: s.sequenceNo || idx + 1, stopType: s.stopType, address: s.address, itemsDescription: s.itemsDescription, lat: Number(s.latitude), lng: Number(s.longitude), status: s.status }))}
              currentPosition={lastPosition ? { latitude: lastPosition.latitude, longitude: lastPosition.longitude, accuracyM: lastPosition.accuracyM, capturedAt: lastPosition.capturedAt } : null}
              activeStopIndex={activeStopIndex}
              onSelectStop={(idx) => { setActiveStopIndex(idx); setSheetExpanded(true); }}
            />
            {currentStop && currentStop.status !== 'completed' && <div className={`md:hidden absolute inset-x-2 bottom-2 z-20 rounded-2xl border border-slate-700 bg-[#111A2D]/[.98] shadow-2xl transition-all duration-300 ${sheetExpanded ? 'max-h-[72svh]' : 'max-h-[218px]'}`} onTouchStart={(event) => { touchStartY.current = event.touches[0]?.clientY ?? null; }} onTouchEnd={(event) => { const end = event.changedTouches[0]?.clientY ?? 0; if (touchStartY.current !== null && Math.abs(end - touchStartY.current) > 35) setSheetExpanded(end < touchStartY.current); touchStartY.current = null; }}>
              <button type="button" aria-label={sheetExpanded ? 'Ciutkan detail tujuan' : 'Buka detail tujuan'} onClick={() => setSheetExpanded(!sheetExpanded)} className="w-full min-h-11 px-4 pt-2 text-left">
                <span className="mx-auto mb-2 block h-1 w-10 rounded-full bg-slate-500" />
                <span className="flex items-center justify-between text-xs text-slate-300"><span>Stop berikutnya — {currentStopIndex + 1} dari {jobStops.length}</span><span>{sheetExpanded ? 'Ciutkan' : 'Detail'}</span></span>
                <span className="mt-1 block truncate text-base font-semibold text-white">{currentStop.address}</span>
                <span className="mt-1 flex gap-3 text-xs text-slate-400"><span>{currentDistance === null ? 'Jarak menunggu GPS' : `${currentDistance >= 1000 ? `${(currentDistance / 1000).toFixed(1)} km` : `${currentDistance} m`}`}</span><span>ETA {etaText}</span></span>
              </button>
              {sheetExpanded && <div className="max-h-[calc(72svh-180px)] overflow-y-auto px-4 pb-3">
                <p className="text-xs text-slate-300">{currentStop.stopType === 'pickup' ? 'Ambil muatan' : 'Antar muatan'} · {currentStop.itemsDescription || 'Detail muatan tidak tersedia'}</p>
                <a href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${currentStop.latitude},${currentStop.longitude}`)}`} target="_blank" rel="noreferrer" className="mt-3 inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-600 px-4 text-sm font-medium text-slate-100">Buka Navigasi</a>
                <div className="mt-3 space-y-2">{jobStops.map((stop, idx) => <button type="button" key={stop.id || idx} onClick={() => setActiveStopIndex(idx)} className="flex min-h-11 w-full items-center gap-3 rounded-xl bg-[#172238] px-3 text-left text-xs"><span className={stop.status === 'completed' ? 'text-emerald-400' : 'text-slate-400'}>{stop.status === 'completed' ? '✓' : `#${idx + 1}`}</span><span className="truncate text-slate-200">{stop.address}</span><span className="ml-auto text-slate-400">{stop.status === 'completed' ? 'Selesai' : stop.stopType === 'pickup' ? 'Pickup' : 'Drop-off'}</span></button>)}</div>
              </div>}
              <div className="sticky bottom-0 border-t border-slate-700 bg-[#111A2D] p-3">
                {currentStop.status === 'pending' && <Button data-confirm-action="" onClick={() => handleArrive(currentStop)} className="h-12 w-full bg-sky-500 text-slate-950 hover:bg-sky-400 font-semibold">Saya Tiba di Lokasi</Button>}
                {currentStop.status === 'failed' && <Button data-confirm-action="" onClick={() => handleArrive(currentStop)} className="h-12 w-full bg-sky-500 text-slate-950 hover:bg-sky-400 font-semibold">Coba Lagi · Saya Tiba</Button>}
                {currentStop.status === 'arrived' && <div className="flex gap-2"><Button onClick={() => setCompletingStop(currentStop)} className="h-12 flex-1 bg-emerald-600 hover:bg-emerald-500">Selesaikan Stop</Button><Button variant="outline" onClick={() => setFailingStop(currentStop)} className="h-12 border-slate-600">Kendala</Button></div>}
                {['completed', 'failed'].includes(currentStop.status) && <p className="py-3 text-center text-sm text-slate-300">Stop ini sudah {currentStop.status === 'completed' ? 'selesai' : 'dilaporkan'}.</p>}
              </div>
            </div>}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-slate-800 bg-[#111A2D] px-3 py-2 text-xs text-slate-300">
            <span className={trackerStatus.isWatching ? 'text-emerald-400' : 'text-amber-300'}>● {trackerStatus.isWatching ? 'GPS Aktif' : 'GPS menunggu izin / sinyal'}</span>
            <span className={lastPosition && lastPosition.accuracyM > 50 ? 'text-amber-300' : ''}>Akurasi {lastPosition ? `±${Math.round(lastPosition.accuracyM)} m${lastPosition.accuracyM > 50 ? ' · lemah' : ''}` : 'belum tersedia'}</span><span>Titik perangkat {lastGpsText}</span>
            <button type="button" onClick={() => setGpsDiagnosticOpen(!gpsDiagnosticOpen)} className="ml-auto min-h-11 px-2 text-sky-300">Diagnostik GPS {gpsDiagnosticOpen ? '−' : '+'}</button>
          </div>
          {gpsDiagnosticOpen && <div className="mt-2 rounded-xl border border-slate-800 bg-[#172238] p-4 text-xs text-slate-300"><div className="grid grid-cols-2 gap-3 md:grid-cols-4"><span>Koneksi: <b>{trackerStatus.isOnline ? 'Online' : 'Offline'}</b></span><span>Antrean: <b>{trackerStatus.pendingCount} titik</b></span><span>Ditolak: <b>{trackerStatus.rejectedCount || 0} titik</b></span><span>Waktu perangkat: <b>{lastGpsText}</b></span></div>{lastPosition && <details className="mt-3"><summary className="cursor-pointer py-2">Detail teknis lokasi</summary><p className="font-mono text-slate-400">{lastPosition.latitude.toFixed(5)}, {lastPosition.longitude.toFixed(5)} · diterima {lastGpsText}</p></details>}<Button size="sm" variant="outline" onClick={handleSimulatePoint} className="mt-3 min-h-11 border-slate-600">Kirim titik GPS simulasi (DEMO)</Button></div>}
        </section>

        {currentStop && currentStop.status !== 'completed' ? <aside className="hidden lg:block lg:col-span-4 lg:sticky lg:top-20 rounded-2xl border border-slate-800 bg-[#111A2D] p-5">
          <div className="flex items-center justify-between"><span className="rounded-full bg-sky-500/15 px-3 py-1 text-xs font-semibold text-sky-300">Stop {currentStopIndex + 1} · {currentStop.stopType === 'pickup' ? 'Pickup' : 'Drop-off'}</span><span className="text-xs text-slate-400">{currentStop.status === 'arrived' ? 'Sudah tiba' : 'Berikutnya'}</span></div>
          <h1 className="mt-4 text-xl font-bold leading-tight">Tujuan Berikutnya</h1><h2 className="mt-2 text-lg font-semibold text-slate-100">{currentStop.address}</h2>
          <p className="mt-2 text-sm text-slate-400">{currentDistance === null ? 'Jarak menunggu GPS' : `${currentDistance >= 1000 ? `${(currentDistance / 1000).toFixed(1)} km` : `${currentDistance} m`} dari posisi GPS`} · ETA {etaText}</p>
          <div className="mt-5 rounded-xl bg-[#172238] p-4"><p className="text-xs font-medium text-slate-400">Muatan</p><p className="mt-1 text-sm text-white">{currentStop.itemsDescription || 'Tidak ada detail muatan dari operator'}</p></div>
          <div className="mt-5 grid grid-cols-2 gap-2"><a href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${currentStop.latitude},${currentStop.longitude}`)}`} target="_blank" rel="noreferrer" className="flex min-h-11 items-center justify-center rounded-xl border border-slate-600 text-sm font-medium hover:bg-slate-800">Buka Navigasi</a>{['pending', 'failed'].includes(currentStop.status) ? <Button data-confirm-action="" onClick={() => handleArrive(currentStop)} className="h-11 bg-sky-500 text-slate-950 hover:bg-sky-400">{currentStop.status === 'failed' ? 'Coba Lagi · Tiba' : 'Saya Tiba di Lokasi'}</Button> : currentStop.status === 'arrived' ? <Button onClick={() => setCompletingStop(currentStop)} className="h-11 bg-emerald-600 hover:bg-emerald-500">Selesaikan Stop</Button> : <div className="flex items-center justify-center text-sm text-emerald-400">Stop selesai</div>}</div>
          {currentStop.status === 'arrived' && <Button variant="outline" onClick={() => setFailingStop(currentStop)} className="mt-2 min-h-11 w-full border-slate-700 text-slate-300">Laporkan stop terkendala</Button>}
        </aside> : <aside className="hidden lg:block lg:col-span-4 rounded-2xl border border-emerald-900/70 bg-[#111A2D] p-5 text-center"><CheckCircle2 className="mx-auto h-8 w-8 text-emerald-400"/><h2 className="mt-3 font-semibold">Semua stop selesai</h2><p className="mt-1 text-sm text-slate-400">Periksa ringkasan sebelum mengakhiri perjalanan.</p></aside>}
      </div>

      <section className="rounded-2xl border border-slate-800 bg-[#111A2D] p-4 md:p-5">
        <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">Rute Perjalanan</h2><span className="text-xs text-slate-400">{finishedStops} dari {jobStops.length} stop</span></div>
        <div className="space-y-2">{jobStops.map((stop, idx) => {
          const done = stop.status === 'completed'; const isCurrent = idx === currentStopIndex;
          return <button key={stop.id || idx} type="button" onClick={() => { setActiveStopIndex(idx); }} className={`flex min-h-14 w-full items-start gap-3 rounded-xl border p-3 text-left transition ${isCurrent ? 'border-sky-500/60 bg-sky-500/10' : 'border-slate-800 bg-[#172238]'}`}>
            <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${done ? 'bg-emerald-500/15 text-emerald-400' : isCurrent ? 'bg-sky-500/15 text-sky-300' : 'bg-slate-700 text-slate-300'}`}>{done ? '✓' : idx + 1}</span>
            <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-2 text-xs text-slate-400"><span>{stop.stopType === 'pickup' ? 'Pickup' : 'Drop-off'}</span><span>·</span><span>{stop.status === 'completed' ? 'Selesai' : stop.status === 'arrived' ? 'Sudah tiba' : stop.status === 'failed' ? 'Dilaporkan' : isCurrent ? 'Tujuan berikutnya' : 'Menunggu'}</span></span><span className="mt-1 block truncate text-sm font-medium text-slate-100">{stop.address}</span>{(isCurrent || done) && <span className="mt-1 block text-xs text-slate-400">{stop.itemsDescription || 'Detail muatan tidak tersedia'}{done && stop.completedAt ? ` · selesai ${new Date(stop.completedAt).toLocaleTimeString('id-ID', {hour:'2-digit', minute:'2-digit'})}` : ''}</span>}{isCurrent && <details className="mt-2 text-xs text-slate-400" onClick={(event) => event.stopPropagation()}><summary className="min-h-11 cursor-pointer py-3">Detail teknis</summary><span>Koordinat {Number(stop.latitude).toFixed(5)}, {Number(stop.longitude).toFixed(5)}</span></details>}</span>
          </button>;
        })}</div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-[#111A2D] p-4">
        <Button asChild variant="outline" className="min-h-11 border-slate-700 text-slate-300"><Link href={incidentHref}><AlertTriangle className="mr-2 h-4 w-4"/>Laporkan Kendala</Link></Button>
        {jobStops.length > 0 && jobStops.every((stop) => stop.status === 'completed') && <Button variant="destructive" onClick={() => setEndTripModal(true)} className="min-h-11">Akhiri Perjalanan</Button>}
      </div>

      {/* Previous operational panels retained below for compatibility while the redesigned workspace is active. */}
      <div className="hidden">
      {/* Top Header */}
      <div className="border-b border-slate-800 pb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-100 flex items-center gap-2">
            <Radio className="w-6 h-6 text-amber-400 animate-pulse" />
            <span>Pelacakan Live GPS & Navigasi Trip</span>
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Penugasan: <strong className="text-amber-400 font-mono">{activeTrip.jobReference}</strong> • Armada: <strong className="text-slate-200 font-mono">{activeTrip.vehicleCode}</strong>
          </p>
        </div>

        <Badge variant={trackerStatus.isWatching ? 'success' : 'secondary'} className="text-xs px-3 py-1 font-bold">
          {trackerStatus.isWatching ? 'GPS Merekam' : 'Standby'}
        </Badge>
      </div>

      {pendingSyncMessage && (
        <div className="p-4 bg-amber-950/40 border border-amber-800/60 rounded-2xl text-xs text-amber-200 flex items-start space-x-3">
          <Clock className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="leading-relaxed">{pendingSyncMessage}</div>
        </div>
      )}

      {/* Foreground Warning Alert */}
      {!trackerStatus.isForeground && (
        <div className="p-4 bg-amber-950/40 border border-amber-800/60 rounded-2xl text-xs text-amber-200 flex items-start space-x-3">
          <EyeOff className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="leading-relaxed">
            <strong className="text-amber-300">Peringatan Latar Belakang:</strong> Sistem operasi browser dapat menjeda sinyal GPS saat layar dikunci atau berpindah aplikasi. Harap biarkan aplikasi aktif di layar depan untuk menjaga sinyal live telematika.
          </div>
        </div>
      )}

      {/* 1. Interactive Map Component */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <Navigation className="w-3.5 h-3.5 text-amber-400" />
            <span>Peta Rute Navigasi & Posisi Driver Real-Time</span>
          </h2>
          <span className="text-[11px] text-slate-500 font-mono">
            {jobStops.length} Titik Rute Terjadwal
          </span>
        </div>

        <DriverTripMap
          trackedPoints={trackedPoints}
          stops={jobStops.map((s, idx) => ({
            id: s.id,
            sequenceNo: s.sequenceNo || idx + 1,
            stopType: s.stopType,
            address: s.address,
            itemsDescription: s.itemsDescription,
            lat: Number(s.latitude),
            lng: Number(s.longitude),
            status: s.status,
          }))}
          currentPosition={
            lastPosition
              ? {
                  latitude: lastPosition.latitude,
                  longitude: lastPosition.longitude,
                  accuracyM: lastPosition.accuracyM,
                  capturedAt: lastPosition.capturedAt,
                }
              : null
          }
          activeStopIndex={activeStopIndex}
          onSelectStop={(idx) => setActiveStopIndex(idx)}
        />
      </div>

      {/* 2. Rincian Setiap Stop: Detail Pickup, Dropoff, & Deskripsi Muatan */}
      <Card className="border-slate-800 bg-slate-900/90 backdrop-blur-md">
        <CardHeader className="border-b border-slate-800 pb-3 flex flex-row items-center justify-between">
          <CardTitle className="text-sm font-bold text-slate-100 flex items-center gap-2">
            <Package className="w-4 h-4 text-amber-400" />
            <span>Rincian Titik Singgah & Deskripsi Muatan ({jobStops.length} Stop)</span>
          </CardTitle>
          <span className="text-[11px] text-slate-400 font-normal">
            Klik stop untuk melihat detail dan memperbarui status
          </span>
        </CardHeader>

        <CardContent className="pt-4 space-y-3">
          {jobStops.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              Tidak ada titik singgah yang tercatat untuk penugasan ini.
            </div>
          ) : (
            jobStops.map((stop, idx) => {
              const isPickup = stop.stopType === 'pickup';
              const isCompleted = stop.status === 'completed';
              const isArrived = stop.status === 'arrived';
              const isFailed = stop.status === 'failed';
              const isPending = stop.status === 'pending';
              const isActive = idx === activeStopIndex;

              return (
                <div
                  key={stop.id || idx}
                  onClick={() => setActiveStopIndex(idx)}
                  className={`p-4 rounded-xl border transition-all text-xs ${
                    isActive
                      ? 'bg-amber-500/10 border-amber-500/60 shadow-md ring-1 ring-amber-500/40'
                      : 'bg-slate-800/40 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    {/* Left: Stop Info & Cargo */}
                    <div className="flex items-start space-x-3 flex-1">
                      <div
                        className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs shrink-0 mt-0.5 ${
                          isCompleted
                            ? 'bg-emerald-500 text-slate-950'
                            : isFailed
                            ? 'bg-rose-500 text-white'
                            : isArrived
                            ? 'bg-purple-500 text-white'
                            : isPickup
                            ? 'bg-sky-500/20 text-sky-400 border border-sky-500/40'
                            : 'bg-amber-500/20 text-amber-400 border border-amber-500/40'
                        }`}
                      >
                        #{stop.sequenceNo || idx + 1}
                      </div>

                      <div className="space-y-1.5 flex-1">
                        <div className="flex items-center gap-2">
                          <span
                            className={`font-black uppercase tracking-wider text-[11px] ${
                              isPickup ? 'text-sky-400' : 'text-amber-400'
                            }`}
                          >
                            {stop.stopType === 'pickup' ? 'TITIK PICKUP (AMBIL)' : 'TITIK DROPOFF (BONGKAR)'}
                          </span>
                          <Badge
                            variant={
                              isCompleted
                                ? 'success'
                                : isFailed
                                ? 'destructive'
                                : isArrived
                                ? 'default'
                                : 'secondary'
                            }
                            className="text-[10px] px-2 py-0.5"
                          >
                            {isCompleted
                              ? '✓ Selesai'
                              : isArrived
                              ? '📍 Sudah Tiba'
                              : isFailed
                              ? '✕ Gagal'
                              : 'Menunggu'}
                          </Badge>
                        </div>

                        {/* Address */}
                        <div className="text-slate-100 font-semibold text-xs flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{stop.address}</span>
                        </div>

                        {/* Deskripsi Barang / Muatan */}
                        <div className="p-2.5 rounded-lg bg-amber-950/20 border border-amber-500/30 text-amber-200">
                          <div className="flex items-center gap-1.5 font-bold text-[11px] text-amber-300 mb-0.5">
                            <Package className="w-3.5 h-3.5 text-amber-400" />
                            <span>Deskripsi Muatan / Barang:</span>
                          </div>
                          <p className="text-xs text-slate-200 pl-5">
                            {stop.itemsDescription || (
                              <span className="italic text-slate-500">
                                Tidak ada catatan muatan spesifik dari operator
                              </span>
                            )}
                          </p>
                        </div>

                        {/* Coordinates */}
                        <div className="text-[10px] text-slate-500 font-mono">
                          Koordinat: {Number(stop.latitude).toFixed(4)}, {Number(stop.longitude).toFixed(4)}
                        </div>
                      </div>
                    </div>

                    {/* Right: Driver Action Buttons */}
                    <div className="flex sm:flex-col items-center sm:items-end gap-2 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-800">
                      {isPending && (
                        <Button
                          size="sm"
                          data-confirm-action=""
                          onClick={(e) => {
                            e.stopPropagation();
                            handleArrive(stop.id);
                          }}
                          className="w-full sm:w-auto h-8 text-xs bg-sky-600 hover:bg-sky-500 text-white font-bold shadow-md shadow-sky-600/20"
                        >
                          <MapPin className="w-3.5 h-3.5 mr-1" /> Tiba di Lokasi
                        </Button>
                      )}

                      {isArrived && (
                        <div className="flex items-center gap-2 w-full sm:w-auto">
                          <Button
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              setCompletingStop(stop);
                            }}
                            className="h-8 text-xs bg-emerald-600 hover:bg-emerald-500 text-white font-bold shadow-md shadow-emerald-600/20 flex-1 sm:flex-initial"
                          >
                            <Check className="w-3.5 h-3.5 mr-1" /> Selesai
                          </Button>
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={(e) => {
                              e.stopPropagation();
                              setFailingStop(stop);
                            }}
                            className="h-8 text-xs bg-rose-700 hover:bg-rose-600 text-white font-bold flex-1 sm:flex-initial"
                          >
                            <X className="w-3.5 h-3.5 mr-1" /> Gagal
                          </Button>
                        </div>
                      )}

                      {isCompleted && (
                        <Badge variant="success" className="text-xs px-2.5 py-1 font-bold">
                          ✓ Stop Selesai
                        </Badge>
                      )}

                      {isFailed && (
                        <Badge variant="destructive" className="text-xs px-2.5 py-1 font-bold">
                          ✕ Stop Gagal
                        </Badge>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      {/* 3. Indikator Telematika & Sinyal GPS */}
      <Card className="border-slate-800 bg-slate-900/80 backdrop-blur-md overflow-hidden">
        <CardHeader className="border-b border-slate-800 pb-4">
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm font-bold text-slate-100 flex items-center gap-2">
              <Compass className="w-4 h-4 text-amber-400" />
              <span>Indikator Telematika & Sinyal GPS</span>
            </CardTitle>
            <span className="text-[11px] text-slate-400 font-mono">
              Sampling Interval: 15s
            </span>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 pt-5 text-xs">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="bg-slate-800/60 p-3.5 rounded-xl border border-slate-800">
              <span className="text-slate-400 block text-[11px] mb-1">Koneksi Server:</span>
              <span className={`font-bold text-sm ${trackerStatus.isOnline ? 'text-emerald-400' : 'text-amber-400'}`}>
                {trackerStatus.isOnline ? 'Online (Aktif)' : 'Offline (Lokal)'}
              </span>
            </div>
            <div className="bg-slate-800/60 p-3.5 rounded-xl border border-slate-800">
              <span className="text-slate-400 block text-[11px] mb-1">Antrean Offline:</span>
              <span className="font-bold text-sm text-slate-100 font-mono">
                {trackerStatus.pendingCount} titik
              </span>
            </div>
            <div className="bg-slate-800/60 p-3.5 rounded-xl border border-slate-800">
              <span className="text-slate-400 block text-[11px] mb-1">Ditolak Server:</span>
              <span
                className={`font-bold text-sm font-mono ${
                  (trackerStatus.rejectedCount || 0) > 0 ? 'text-rose-400' : 'text-slate-100'
                }`}
              >
                {trackerStatus.rejectedCount || 0} titik
              </span>
            </div>
            <div className="bg-slate-800/60 p-3.5 rounded-xl border border-slate-800">
              <span className="text-slate-400 block text-[11px] mb-1">Akurasi Posisi:</span>
              <span className="font-bold text-sm text-amber-400 font-mono">
                {lastPosition ? `±${Math.round(lastPosition.accuracyM)}m` : 'Mencari sinyal...'}
              </span>
            </div>
            <div className="bg-slate-800/60 p-3.5 rounded-xl border border-slate-800">
              <span className="text-slate-400 block text-[11px] mb-1">Waktu Titik:</span>
              <span className="font-bold text-sm text-slate-200 font-mono">
                {lastPosition ? new Date(lastPosition.capturedAt).toLocaleTimeString('id-ID') : '-'}
              </span>
            </div>
          </div>

          {lastPosition && (
            <div className="text-xs text-slate-400 font-mono text-center bg-slate-950/40 p-3 rounded-xl border border-slate-800/80">
              Koordinat Sekarang: <span className="text-amber-400 font-bold">{lastPosition.latitude.toFixed(5)}, {lastPosition.longitude.toFixed(5)}</span>
            </div>
          )}

          {/* Simulated point trigger for testing */}
          <div className="pt-3 border-t border-slate-800">
            <Button
              size="sm"
              variant="outline"
              onClick={handleSimulatePoint}
              className="w-full text-xs font-semibold text-slate-200 border-slate-700 bg-slate-800 hover:bg-slate-700 h-10"
            >
              <Send className="w-3.5 h-3.5 mr-1.5 text-amber-400" />
              Kirim Titik GPS Simulasi
            </Button>
            <span className="block text-[10px] text-center text-slate-500 mt-2">
              Digunakan saat browser berjalan pada perangkat tanpa GPS fisik nyata
            </span>
          </div>
        </CardContent>
      </Card>

      {/* 4. Action Buttons: Report Incident & End Trip */}
      <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Button
          asChild
          size="lg"
          variant="outline"
          className="border-rose-800/80 bg-rose-950/40 hover:bg-rose-900/50 text-rose-300 font-bold h-12 text-xs"
        >
          <Link href={incidentHref}>
            <AlertTriangle className="w-4 h-4 mr-2" /> Laporkan Kendala / Insiden
          </Link>
        </Button>

        <Button
          size="lg"
          variant="destructive"
          onClick={() => setEndTripModal(true)}
          className="w-full font-bold h-12 text-xs shadow-xl shadow-rose-950/30"
        >
          <StopCircle className="w-5 h-5 mr-2" /> Akhiri Perjalanan (End Trip)
        </Button>
      </div>
      </div>

      {pendingArrivalStop && <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="arrival-title">
        <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#111A2D] p-5 shadow-2xl">
          <div className="flex items-start gap-3"><div className="rounded-xl bg-sky-500/15 p-2 text-sky-300"><MapPin className="h-5 w-5"/></div><div><h2 id="arrival-title" className="font-semibold">Konfirmasi tiba di lokasi</h2><p className="mt-1 text-sm text-slate-300">GPS menunjukkan Anda sekitar {arrivalDistance} m dari {pendingArrivalStop.address}. Catat kedatangan sekarang?</p></div></div>
          <div className="mt-5 flex gap-2"><Button variant="outline" onClick={() => setPendingArrivalStop(null)} className="min-h-11 flex-1 border-slate-600">Periksa lagi</Button><Button data-confirm-action="" onClick={confirmArrival} className="min-h-11 flex-1 bg-sky-500 text-slate-950 hover:bg-sky-400">Konfirmasi tiba</Button></div>
        </div>
      </div>}

      {/* Complete Stop Modal */}
      {completingStop && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4 animate-in fade-in-0 duration-200">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl max-w-sm w-full p-6 space-y-4 text-slate-100">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="font-bold text-slate-100 text-sm flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <span>Selesaikan Stop #{completingStop.sequenceNo}</span>
              </h3>
              <button
                type="button"
                onClick={() => {
                  setCompletingStop(null);
                  resetProofState();
                }}
                className="text-slate-400 hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {completingStop.itemsDescription && (
              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs">
                <strong className="block text-[11px] text-amber-400">Barang / Muatan:</strong>
                {completingStop.itemsDescription}
              </div>
            )}

            <form onSubmit={handleCompleteSubmit} className="space-y-3 text-xs">
              <div className="p-3 rounded-xl border border-slate-700 bg-slate-800/60 space-y-2">
                <label className="block text-slate-200 font-semibold">
                  Foto Bukti {completingStop.stopType === 'dropoff' ? '*' : '(opsional)'}
                </label>
                <p className="text-[10px] text-slate-400">
                  JPEG/PNG/WebP maks 10 MB. Foto disimpan privat dan hanya dapat dibuka anggota berhak.
                </p>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  onChange={(e) => handleProofSelected(e.target.files?.[0] || null)}
                  className="block w-full text-[11px] text-slate-300 file:mr-3 file:rounded-lg file:border-0 file:bg-amber-500 file:px-3 file:py-2 file:text-xs file:font-bold file:text-slate-950 hover:file:bg-amber-400"
                />
                {proofPreview && (
                  <img
                    src={proofPreview}
                    alt="Pratinjau bukti"
                    className="mt-2 max-h-40 w-full rounded-lg object-cover border border-slate-700"
                  />
                )}
              </div>

              <div>
                <label className="block text-slate-300 mb-1 font-medium">Nama Penerima / Staff Gudang</label>
                <Input
                  placeholder="Nama penerima..."
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  className="bg-slate-800 border-slate-700 text-slate-100 text-xs h-9"
                />
              </div>

              <div>
                <label className="block text-slate-300 mb-1 font-medium">Catatan Penyelesaian</label>
                <textarea
                  rows={2}
                  placeholder="Catatan kondisi serah terima barang..."
                  value={completionNote}
                  onChange={(e) => setCompletionNote(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-800 p-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-emerald-400"
                />
              </div>

              <div className="flex justify-end space-x-2 pt-2 border-t border-slate-800">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setCompletingStop(null);
                    resetProofState();
                  }}
                  className="border-slate-700 text-slate-300 text-xs"
                >
                  Batal
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={isSubmittingStop}
                  className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs"
                >
                  {isSubmittingStop ? 'Menyimpan...' : 'Konfirmasi Selesai'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Fail Stop Modal */}
      {failingStop && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4 animate-in fade-in-0 duration-200">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl max-w-sm w-full p-6 space-y-4 text-slate-100">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="font-bold text-rose-400 text-sm flex items-center gap-1.5">
                <XCircle className="w-4 h-4 text-rose-400" />
                <span>Laporkan Kegagalan Stop #{failingStop.sequenceNo}</span>
              </h3>
              <button
                type="button"
                onClick={() => setFailingStop(null)}
                className="text-slate-400 hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleFailSubmit} className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-300 mb-1 font-medium">Alasan Kegagalan *</label>
                <textarea
                  required
                  rows={3}
                  placeholder="Misal: Penerima tidak ada di tempat, gudang tutup, alamat salah..."
                  value={failureReason}
                  onChange={(e) => setFailureReason(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-800 p-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-rose-400"
                />
              </div>

              <div className="flex justify-end space-x-2 pt-2 border-t border-slate-800">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setFailingStop(null)}
                  className="border-slate-700 text-slate-300 text-xs"
                >
                  Batal
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  variant="destructive"
                  disabled={isSubmittingStop}
                  className="font-bold text-xs"
                >
                  {isSubmittingStop ? 'Menyimpan...' : 'Laporkan Kegagalan'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* End Trip Confirmation Modal */}
      {endTripModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4 animate-in fade-in-0 duration-200">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl max-w-sm w-full p-6 space-y-4 text-slate-100">
            <h3 className="font-bold text-slate-100 text-base">Konfirmasi Akhiri Perjalanan</h3>
            <p className="text-xs text-slate-400">
              Pilih alasan penyelesaian untuk perjalanan armada ini:
            </p>

            <div className="space-y-2.5 text-xs">
              <label className="flex items-center space-x-3 p-3 rounded-xl border border-slate-800 bg-slate-800/60 cursor-pointer hover:border-slate-700">
                <input
                  type="radio"
                  name="reason"
                  checked={endReason === 'completed'}
                  onChange={() => setEndReason('completed')}
                  className="accent-amber-500"
                />
                <div>
                  <span className="font-bold text-slate-100 block">Selesai Normal (Completed)</span>
                  <p className="text-[11px] text-slate-400">Semua stop telah diselesaikan</p>
                </div>
              </label>

              <label className="flex items-center space-x-3 p-3 rounded-xl border border-slate-800 bg-slate-800/60 cursor-pointer hover:border-slate-700">
                <input
                  type="radio"
                  name="reason"
                  checked={endReason === 'aborted'}
                  onChange={() => setEndReason('aborted')}
                  className="accent-rose-500"
                />
                <div>
                  <span className="font-bold text-rose-400 block">Dihentikan Dini (Aborted)</span>
                  <p className="text-[11px] text-slate-400">Terjadi kendala darurat / kecelakaan</p>
                </div>
              </label>

              {endReason === 'aborted' && (
                <div className="pt-2">
                  <label className="block text-slate-300 mb-1 font-medium">Alasan Pembatalan Rute *</label>
                  <textarea
                    required
                    rows={2}
                    placeholder="Alasan pembatalan rute..."
                    value={abortDesc}
                    onChange={(e) => setAbortDesc(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-800 p-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-rose-400"
                  />
                </div>
              )}
            </div>

            <div className="flex justify-end space-x-2 pt-3 border-t border-slate-800">
              <Button type="button" variant="outline" size="sm" onClick={() => setEndTripModal(false)} className="border-slate-700 text-slate-300 text-xs">
                Batal
              </Button>
              <Button type="button" data-confirm-action="" variant="destructive" size="sm" disabled={isSubmitting} onClick={handleEndTripSubmit} className="font-bold text-xs">
                {isSubmitting ? 'Memproses...' : 'Konfirmasi Akhiri'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function DriverTripPage() {
  return (
    <Suspense fallback={<div className="p-12 text-center text-slate-500 text-xs">Memuat telematika perjalanan...</div>}>
      <DriverTripPageContent />
    </Suspense>
  );
}
