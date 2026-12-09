'use client';

import React, { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { escapeHtml } from '@/lib/security/escape-html';
import { stopColor } from './stop-colors';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { MapPin, Navigation, Compass, Layers, Check, Plus, Maximize2, LocateFixed } from 'lucide-react';

export interface LocationPreset {
  name: string;
  category: string;
  lat: number | null;
  lng: number | null;
}

export const PRESET_HUBS: LocationPreset[] = [
  { name: 'Gudang DC Cikarang, Blok B2', category: 'Distribusi', lat: -6.3155, lng: 107.1472 },
  { name: 'Hub Distribusi Sunter, Jl. Danau No. 12', category: 'Pusat Logistik', lat: -6.1425, lng: 106.8833 },
  { name: 'Kawasan Industri MM2100 Cibitung', category: 'Manufaktur', lat: -6.2941, lng: 107.0982 },
  { name: 'Pelabuhan Tanjung Priok Gate 3', category: 'Pelabuhan', lat: -6.1042, lng: 106.8836 },
  { name: 'Gudang Logistik Marunda Center', category: 'Pergudangan', lat: -6.1082, lng: 106.9628 },
  { name: 'Terminal Kargo Bandara Soekarno-Hatta', category: 'Bandara', lat: -6.1275, lng: 106.6537 },
  { name: 'Pasar Induk Kramat Jati, Jakarta Timur', category: 'Retail Pasar', lat: -6.2872, lng: 106.8697 },
  { name: 'Kawasan Pergudangan Gedebage Bandung', category: 'Hub Regional', lat: -6.9467, lng: 107.6983 },
  { name: 'Pusat Logistik Rungkut Surabaya', category: 'Hub Timur', lat: -7.3275, lng: 112.7592 },
];

export interface StopItem {
  id?: string;
  sequenceNo: number;
  stopType: 'pickup' | 'dropoff';
  address: string;
  lat: number;
  lng: number;
  status?: string;
  itemsDescription?: string;
}

interface StopPickerMapProps {
  stops: StopItem[];
  activeStopIndex: number;
  onSelectLocation: (lat: number, lng: number, suggestedAddress?: string) => void;
  onSelectActiveIndex: (index: number) => void;
  onAddNewStop?: (stopType: 'pickup' | 'dropoff', lat: number, lng: number, address?: string) => void;
  onSelectCustomerLocation?: (lat: number, lng: number) => void;
  customerLocation?: { lat: number; lng: number } | null;
  readOnly?: boolean;
  expanded?: boolean;
}

export function StopPickerMap({
  stops,
  activeStopIndex,
  onSelectLocation,
  onSelectActiveIndex,
  onAddNewStop,
  onSelectCustomerLocation,
  customerLocation,
  readOnly = false,
  expanded = false,
}: StopPickerMapProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const customerMarkerRef = useRef<maplibregl.Marker | null>(null);
  const [clickMode, setClickMode] = useState<'update_selected' | 'add_pickup' | 'add_dropoff' | 'customer'>('add_pickup');
  const stopsRef = useRef(stops);
  stopsRef.current = stops;
  const onSelectCustomerLocationRef = useRef(onSelectCustomerLocation);
  onSelectCustomerLocationRef.current = onSelectCustomerLocation;

  // Ref wrappers to avoid stale closures in MapLibre event listeners
  const onSelectLocationRef = useRef(onSelectLocation);
  onSelectLocationRef.current = onSelectLocation;

  const onAddNewStopRef = useRef(onAddNewStop);
  onAddNewStopRef.current = onAddNewStop;

  const clickModeRef = useRef(clickMode);
  clickModeRef.current = clickMode;

  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;

  // Inisialisasi peta MapLibre
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const initialLat = stops[activeStopIndex]?.lat ?? -6.2088;
    const initialLng = stops[activeStopIndex]?.lng ?? 106.8456;

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: {
        version: 8,
        sources: {
          osm: {
            type: 'raster',
            tiles: [
              'https://a.tile.openstreetmap.org/{z}/{x}/{y}.png',
              'https://b.tile.openstreetmap.org/{z}/{x}/{y}.png',
              'https://c.tile.openstreetmap.org/{z}/{x}/{y}.png',
            ],
            tileSize: 256,
            maxzoom: 19,
            attribution: '&copy; OpenStreetMap Contributors',
          },
        },
        layers: [
          { id: 'tile-loading-background', type: 'background', paint: { 'background-color': '#e9e5df' } },
          {
            id: 'osm-tiles',
            type: 'raster',
            source: 'osm',
            minzoom: 0,
          },
        ],
      },
      center: [initialLng, initialLat],
      zoom: 10,
      maxZoom: 19,
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');

    map.on('load', () => {
      // Add empty route source
      if (!map.getSource('route-line-source')) {
        map.addSource('route-line-source', {
          type: 'geojson',
          data: {
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'LineString',
              coordinates: [],
            },
          },
        });

        // Add glow line
        map.addLayer({
          id: 'route-line-glow',
          type: 'line',
          source: 'route-line-source',
          layout: {
            'line-join': 'round',
            'line-cap': 'round',
          },
          paint: {
            'line-color': '#0284c7',
            'line-width': 6,
            'line-opacity': 0.35,
          },
        });

        // Add main line
        map.addLayer({
          id: 'route-line-main',
          type: 'line',
          source: 'route-line-source',
          layout: {
            'line-join': 'round',
            'line-cap': 'round',
          },
          paint: {
            'line-color': '#0284c7',
            'line-width': 3.5,
            'line-dasharray': [2, 1],
          },
        });
      }
    });

    map.on('click', (e) => {
      if (readOnlyRef.current) return;
      const lat = parseFloat(e.lngLat.lat.toFixed(6));
      const lng = parseFloat(e.lngLat.lng.toFixed(6));

      if (clickModeRef.current === 'customer' && onSelectCustomerLocationRef.current) {
        onSelectCustomerLocationRef.current(lat, lng);
      } else if ((clickModeRef.current === 'add_pickup' || stopsRef.current.length === 0) && onAddNewStopRef.current) {
        onAddNewStopRef.current('pickup', lat, lng, `Titik Pickup Baru (${lat}, ${lng})`);
      } else if (clickModeRef.current === 'add_dropoff' && onAddNewStopRef.current) {
        onAddNewStopRef.current('dropoff', lat, lng, `Titik Dropoff Baru (${lat}, ${lng})`);
      } else if (onSelectLocationRef.current) {
        onSelectLocationRef.current(lat, lng);
      }
    });

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Update Route Polyline & Markers whenever stops or activeStopIndex change
  useEffect(() => {
    if (!mapRef.current) return;
    const map = mapRef.current;

    // Clear old markers
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    const coordinates: [number, number][] = [];

    // Add marker for each stop
    stops.forEach((stop, idx) => {
      if (stop.lat === null || stop.lng === null) return;
      const isCurrent = idx === activeStopIndex;
      const isPickup = stop.stopType === 'pickup';
      const isCompleted = stop.status === 'completed';
      const isArrived = stop.status === 'arrived';

      coordinates.push([stop.lng, stop.lat]);

      const el = document.createElement('div');
      el.className = 'cursor-pointer transform hover:scale-110 transition-transform select-none';

      const bgColor = stopColor(stop.stopType, stop.status);

      const typeLabel = isPickup ? 'PICKUP' : 'DROPOFF';

      el.innerHTML = `
        <div style="display: flex; flex-direction: column; align-items: center;">
          <div style="
            background: #0b1120;
            color: ${bgColor};
            font-size: 9px;
            font-weight: 800;
            padding: 1px 5px;
            border-radius: 4px;
            border: 1px solid ${bgColor};
            white-space: nowrap;
            margin-bottom: 2px;
            box-shadow: 0 2px 6px rgba(0,0,0,0.6);
          ">
            #${idx + 1} ${typeLabel}
          </div>
          <div style="
            background-color: ${bgColor};
            color: #0b1120;
            font-weight: 900;
            font-size: 11px;
            border-radius: 9999px;
            width: 30px;
            height: 30px;
            display: flex;
            align-items: center;
            justify-content: center;
            box-shadow: 0 4px 12px rgba(0,0,0,0.5);
            border: 2px solid ${isCurrent ? '#ffffff' : '#0b1120'};
          ">
            ${idx + 1}
          </div>
        </div>
      `;

      el.addEventListener('click', (e) => {
        e.stopPropagation();
        onSelectActiveIndex(idx);
        map.flyTo({ center: [stop.lng, stop.lat], zoom: 12, essential: true });
      });

      const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' })
        .setLngLat([stop.lng, stop.lat])
        .setPopup(
          new maplibregl.Popup({ offset: 35 }).setHTML(`
            <div style="font-family: sans-serif; font-size: 12px; color: #0b1120; padding: 4px; min-width: 160px;">
              <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px;">
                <strong style="color: ${bgColor}">Stop #${idx + 1} (${typeLabel})</strong>
                ${stop.status ? `<span style="font-size: 10px; background: #e2e8f0; padding: 1px 4px; border-radius: 4px; font-weight: bold;">${escapeHtml(stop.status)}</span>` : ''}
              </div>
              <p style="margin: 4px 0 0; font-size: 11px; line-height: 1.3;">${escapeHtml(stop.address)}</p>
              ${stop.itemsDescription ? `<div style="margin-top: 4px; padding: 3px 6px; background: rgba(245,158,11,0.15); border-left: 2px solid #f59e0b; font-size: 10px; color: #b45309; font-weight: 600;">📦 ${escapeHtml(stop.itemsDescription)}</div>` : ''}
              <div style="font-size: 10px; color: #64748b; margin-top: 5px; font-family: monospace;">
                Lat: ${stop.lat}, Lng: ${stop.lng}
              </div>
            </div>
          `)
        )
        .addTo(map);

      markersRef.current.push(marker);
    });

    // Update Route Line Data
    const updateRouteLine = () => {
      const source = map.getSource('route-line-source') as maplibregl.GeoJSONSource;
      if (source) {
        source.setData({
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'LineString',
            coordinates: coordinates.length >= 2 ? coordinates : [],
          },
        });
      }
    };

    if (map.isStyleLoaded()) {
      updateRouteLine();
    } else {
      map.once('load', updateRouteLine);
    }
  }, [stops, activeStopIndex]);

  const selectedLat = stops[activeStopIndex]?.lat;
  const selectedLng = stops[activeStopIndex]?.lng;
  useEffect(() => {
    if (selectedLat == null || selectedLng == null || !mapRef.current) return;
    mapRef.current.flyTo({ center: [selectedLng, selectedLat], zoom: 12, essential: true });
  }, [selectedLat, selectedLng]);

  useEffect(() => {
    customerMarkerRef.current?.remove();
    customerMarkerRef.current = null;
    if (!customerLocation || !mapRef.current) return;
    const el = document.createElement('div');
    el.style.cssText = 'height:30px;width:30px;border-radius:50%;background:#0284c7;color:#fff;border:2px dashed #fff;display:flex;align-items:center;justify-content:center;font-weight:800;box-shadow:0 2px 8px #0008';
    el.textContent = 'P';
    customerMarkerRef.current = new maplibregl.Marker({ element: el })
      .setLngLat([customerLocation.lng, customerLocation.lat])
      .setPopup(new maplibregl.Popup({ offset: 20 }).setText('Pratinjau pickup pelanggan baru'))
      .addTo(mapRef.current);
    mapRef.current.flyTo({ center: [customerLocation.lng, customerLocation.lat], zoom: 12 });
    return () => {
      customerMarkerRef.current?.remove();
      customerMarkerRef.current = null;
    };
  }, [customerLocation?.lat, customerLocation?.lng]);

  // Handle fit bounds to show all stops
  const handleFitBounds = () => {
    if (!mapRef.current || stops.length === 0) return;
    const located = stops.filter((s): s is StopItem & { lat: number; lng: number } => s.lat !== null && s.lng !== null);
    if (located.length === 0) return;
    if (located.length === 1) {
      mapRef.current.flyTo({ center: [located[0].lng, located[0].lat], zoom: 12 });
      return;
    }

    const bounds = new maplibregl.LngLatBounds();
    located.forEach((s) => bounds.extend([s.lng, s.lat]));
    mapRef.current.fitBounds(bounds, { padding: 50, maxZoom: 14 });
  };

  const handleSelectPreset = (preset: LocationPreset, asNewStop: boolean = false) => {
    if (asNewStop && onAddNewStopRef.current) {
      onAddNewStopRef.current(stops.length === 0 ? 'pickup' : 'dropoff', preset.lat, preset.lng, preset.name);
    } else if (stops.length === 0 && onAddNewStopRef.current) {
      onAddNewStopRef.current('pickup', preset.lat, preset.lng, preset.name);
    } else if (onSelectLocationRef.current) {
      onSelectLocationRef.current(preset.lat, preset.lng, preset.name);
    }

    if (mapRef.current) {
      mapRef.current.flyTo({ center: [preset.lng, preset.lat], zoom: 12, essential: true });
    }
  };

  return (
    <div className="space-y-3">
      {/* Click Mode Toolbar & Map Action Bar */}
      {!readOnly && (
        <div className="space-y-2 p-3 bg-slate-900 border border-slate-800 rounded-xl">
          {/* Row 1: Select Active Stop Tabs */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[11px] text-slate-400 font-semibold flex items-center gap-1 mr-1">
                <MapPin className="w-3.5 h-3.5 text-amber-400" /> Pilih Stop Aktif:
              </span>
              {stops.map((s, idx) => {
                const isActive = idx === activeStopIndex;
                const isPickup = s.stopType === 'pickup';
                return (
                  <button
                    key={s.id || idx}
                    type="button"
                    onClick={() => {
                      onSelectActiveIndex(idx);
                      setClickMode('update_selected');
                      if (mapRef.current && s.lat !== null && s.lng !== null) {
                        mapRef.current.flyTo({ center: [s.lng, s.lat], zoom: 12, essential: true });
                      }
                    }}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 border cursor-pointer ${
                      isActive
                        ? isPickup
                          ? 'bg-sky-500 text-slate-950 border-sky-400 shadow-md shadow-sky-500/20'
                          : 'bg-amber-500 text-slate-950 border-amber-400 shadow-md shadow-amber-500/20'
                        : isPickup
                        ? 'bg-sky-950/40 text-sky-300 border-sky-800/80 hover:bg-sky-900/50'
                        : 'bg-amber-950/40 text-amber-300 border-amber-800/80 hover:bg-amber-900/50'
                    }`}
                  >
                    <span>#{idx + 1}</span>
                    <span className="uppercase text-[10px] tracking-wide">{s.stopType}</span>
                    {isActive ? (
                      <Check className="w-3 h-3 ml-0.5" />
                    ) : (
                      <span className="text-[10px] opacity-60">Pilih</span>
                    )}
                  </button>
                );
              })}
            </div>

            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleFitBounds}
              className="h-7 text-xs border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-300 ml-auto"
              title="Pusatkan Seluruh Rute Titik Singgah"
            >
              <Maximize2 className="w-3 h-3 mr-1" /> Tampilkan Semua Titik
            </Button>
          </div>

          {/* Row 2: Map Click Action Modes */}
          <div className="flex items-center gap-2 pt-2 border-t border-slate-800/80 flex-wrap">
            <span className="text-[11px] text-slate-400 font-medium mr-1 flex items-center gap-1">
              <LocateFixed className="w-3.5 h-3.5 text-amber-400" /> Mode Klik di Peta:
            </span>

            <Button
              type="button"
              size="sm"
              variant={clickMode === 'update_selected' ? 'default' : 'outline'}
              onClick={() => setClickMode('update_selected')}
              disabled={stops.length === 0}
              className={`h-7 text-xs ${
                clickMode === 'update_selected'
                  ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold'
                  : 'border-slate-700 bg-slate-800 text-slate-300'
              }`}
            >
              {stops.length ? `Ubah Posisi Stop #${activeStopIndex + 1} (${stops[activeStopIndex]?.stopType.toUpperCase()})` : 'Pilih stop dahulu'}
            </Button>

            {onAddNewStop && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant={clickMode === 'add_pickup' ? 'default' : 'outline'}
                  onClick={() => setClickMode('add_pickup')}
                  className={`h-7 text-xs ${
                    clickMode === 'add_pickup'
                      ? 'bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold'
                      : 'border-sky-800/80 bg-sky-950/40 text-sky-300 hover:bg-sky-900/50'
                  }`}
                >
                  <Plus className="w-3 h-3 mr-1" /> Klik Peta +Pickup Baru
                </Button>

                <Button
                  type="button"
                  size="sm"
                  variant={clickMode === 'add_dropoff' ? 'default' : 'outline'}
                  onClick={() => setClickMode('add_dropoff')}
                  disabled={!stops.some(stop => stop.stopType === 'pickup')}
                  className={`h-7 text-xs ${
                    clickMode === 'add_dropoff'
                    ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold'
                    : 'border-amber-800/80 bg-amber-950/40 text-amber-300 hover:bg-amber-900/50'
                  }`}
                >
                  <Plus className="w-3 h-3 mr-1" /> Klik Peta +Dropoff Baru
                </Button>
              </>
            )}
            {onSelectCustomerLocation && (
              <Button type="button" size="sm" variant="outline" onClick={() => setClickMode('customer')}
                className={`h-7 text-xs ${clickMode === 'customer' ? 'bg-purple-500 text-white' : 'border-purple-700 text-purple-300'}`}>
                Lokasi Pelanggan
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Map Container */}
      <div className="relative rounded-xl overflow-hidden border border-slate-700/80 shadow-inner bg-slate-950">
        <div ref={mapContainerRef} className={expanded ? 'w-full h-[60vh] min-h-[480px]' : 'w-full h-84 min-h-[340px]'} />

        {/* Dynamic Map Instruction Pill */}
        <div className="absolute top-2 left-2 z-10 bg-slate-900/90 backdrop-blur border border-slate-700/80 px-2.5 py-1.5 rounded-lg text-[11px] text-slate-200 shadow flex items-center gap-1.5">
          <MapPin className="w-3.5 h-3.5 text-amber-400" />
          <span>
            {clickMode === 'customer' ? (
              <span className="text-purple-300 font-semibold">Klik di peta untuk lokasi pelanggan baru</span>
            ) : clickMode === 'add_pickup' ? (
              <span className="text-sky-300 font-semibold">Klik di peta untuk membuat titik <b>PICKUP BARU</b></span>
            ) : clickMode === 'add_dropoff' ? (
              <span className="text-amber-300 font-semibold">Klik di peta untuk membuat titik <b>DROPOFF BARU</b></span>
            ) : (
              <span>{stops.length ? <>Klik di peta untuk menggeser posisi <b>Stop #{activeStopIndex + 1}</b></> : 'Klik peta untuk membuat pickup pertama'}</span>
            )}
          </span>
        </div>

        {/* Route Info Badge at Bottom of Map */}
        <div className="absolute bottom-2 left-2 z-10 bg-slate-900/90 backdrop-blur border border-slate-700/80 px-3 py-1 rounded-lg text-[11px] text-slate-300 flex items-center gap-2">
          <Navigation className="w-3.5 h-3.5 text-amber-400" />
          <span>Total {stops.length} Titik Singgah Rute</span>
        </div>
      </div>

      {/* Preset Hubs Selection */}
      {!readOnly && (
        <div className="pt-1">
          <div className="flex items-center justify-between mb-2">
            <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
              <Compass className="w-4 h-4 text-amber-400" />
              <span>Titik Hub / Gudang Tersedia (Klik untuk Mengisi Stop atau Tambah Baru):</span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-36 overflow-y-auto pr-1">
            {PRESET_HUBS.map((preset) => (
              <div
                key={preset.name}
                className="p-2 rounded-lg border border-slate-700/80 bg-slate-800/80 hover:bg-slate-700/90 transition-all text-xs flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between text-slate-200 font-medium">
                    <span className="truncate pr-1 text-slate-100">{preset.name}</span>
                    <span className="text-[10px] text-amber-400/90 font-mono shrink-0">{preset.category}</span>
                  </div>
                  <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                    {preset.lat}, {preset.lng}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 mt-2 pt-1.5 border-t border-slate-700/60">
                  <button
                    type="button"
                    onClick={() => handleSelectPreset(preset, false)}
                    className="flex-1 py-1 px-2 rounded bg-slate-700/80 hover:bg-slate-600 text-slate-200 text-[10px] font-semibold transition-colors"
                  >
                    {stops.length ? `Set Stop #${activeStopIndex + 1}` : 'Buat Pickup #1'}
                  </button>
                  {onAddNewStop && (
                    <button
                      type="button"
                      onClick={() => handleSelectPreset(preset, true)}
                      className="py-1 px-2 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-[10px] font-bold transition-colors"
                      title="Tambah sebagai stop baru"
                    >
                      + Tambah Stop
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-3 text-[11px] text-slate-300">
        <span className="text-sky-400">┄ Garis antartujuan (bukan rute jalan)</span>
        <span className="text-sky-400">● Pickup</span><span className="text-amber-400">● Dropoff</span>
        <span className="text-purple-400">● Tiba</span><span className="text-emerald-400">● Selesai</span>
        <span className="text-red-400">● Gagal</span>
      </div>
    </div>
  );
}
