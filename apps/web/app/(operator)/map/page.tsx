'use client';

import React from 'react';
import dynamic from 'next/dynamic';

// MapLibre is strictly client-only
const FleetMap = dynamic(
  () => import('@/components/fleet-map/fleet-map').then((m) => m.FleetMap),
  {
    ssr: false,
    loading: () => (
      <div className="h-[calc(100vh-130px)] w-full rounded-xl border border-slate-800 bg-slate-900/60 backdrop-blur-md flex flex-col items-center justify-center text-slate-400 text-sm gap-2">
        <div className="w-8 h-8 rounded-full border-2 border-amber-500 border-t-transparent animate-spin" />
        <span>Memuat Telematika & Peta Pelacakan Armada...</span>
      </div>
    ),
  }
);

export default function OperatorMapPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-100 flex items-center gap-2">
          <span>Peta Armada & Pelacakan Real-Time</span>
        </h1>
        <p className="text-xs text-slate-400 mt-1">
          Posisi kendaraan diperbarui secara real-time. Marker menampilkan indikator umur sinyal GPS (fresh & stale), akurasi, dan penugasan trip aktif.
        </p>
      </div>

      <FleetMap />
    </div>
  );
}
