'use client';

import React, { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { io, Socket } from 'socket.io-client';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api-client';
import { RefreshCw, Navigation, AlertTriangle, Clock, LocateFixed, Layers, Truck, MapPin } from 'lucide-react';
import { useToast } from '@/components/ui/notification';
import { escapeHtml } from '@/lib/security/escape-html';
import { stopColor } from './stop-colors';
import { MAP_REFRESH_EVENT, MAP_REFRESH_KEY } from '@/lib/map-refresh';

interface MapStop {
  id: string;
  sequenceNo: number;
  stopType: 'pickup' | 'dropoff';
  status: string;
  address: string;
  itemsDescription: string | null;
  latitude: number;
  longitude: number;
  jobId: string;
  jobReference: string;
  jobTitle: string;
  customerName: string | null;
  driverName: string | null;
  vehicleCode: string | null;
  plateNumber: string | null;
}

interface VehicleMapData {
  vehicleId: string;
  vehicleCode: string;
  plateNumber?: string | null;
  vehicleStatus: string;
  activeTrip?: {
    id: string;
    driverName: string;
    jobId?: string;
    jobReference: string;
    jobTitle: string;
    startedAt: string;
  } | null;
  position?: {
    latitude: number;
    longitude: number;
    accuracyM: number;
    speedMps?: number | null;
    capturedAt: string;
    receivedAt: string;
  } | null;
  freshnessStatus: 'fresh' | 'stale' | 'never_seen';
  isStale: boolean;
}

// Center of Indonesia / Java-Sumatra corridor
const DEFAULT_CENTER: [number, number] = [106.8272, -6.1754]; // Jakarta
const DEFAULT_ZOOM = 11;

// Colors matching Clean Report theme
const VEHICLE_COLORS = {
  fresh: '#0284c7', // Sky Blue - active and fresh
  stale: '#f59e0b', // Amber/Orange - stale GPS (>2m)
  never_seen: '#64748b', // Slate Gray - no GPS
  incident: '#ef4444', // Red
};

const ROUTE_COLORS = ['#0ea5e9', '#a855f7', '#e11d48', '#16a34a', '#ea580c', '#0891b2'];

function routeColorIndex(jobId: string) {
  let hash = 0;
  for (const char of jobId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash % ROUTE_COLORS.length;
}

function routeColorsForJobs(jobIds: string[]) {
  const colors = new Map<string, string>();
  const used = new Set<string>();
  for (const jobId of [...jobIds].sort()) {
    const start = routeColorIndex(jobId);
    const color = [...ROUTE_COLORS.slice(start), ...ROUTE_COLORS.slice(0, start)]
      .find((candidate) => !used.has(candidate)) || ROUTE_COLORS[start];
    colors.set(jobId, color);
    used.add(color);
  }
  return colors;
}

export function FleetMap() {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<Record<string, maplibregl.Marker>>({});
  const stopMarkersRef = useRef<maplibregl.Marker[]>([]);
  const { info: toastInfo } = useToast();

  const [vehicles, setVehicles] = useState<VehicleMapData[]>([]);
  const [stops, setStops] = useState<MapStop[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedVehicle, setSelectedVehicle] = useState<VehicleMapData | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [lastRefreshed, setLastRefreshed] = useState<string>('');
  const [mapStyle, setMapStyle] = useState<'osm' | 'dark'>('osm');
  const [socketConnected, setSocketConnected] = useState(false);

  const vehiclesRef = useRef<VehicleMapData[]>([]);
  const stopsRef = useRef<MapStop[]>([]);
  const selectedVehicleRef = useRef<VehicleMapData | null>(null);
  const staleThresholdRef = useRef(120);
  const fetchVehiclesRef = useRef<() => Promise<void>>(async () => {});
  const fetchVersionRef = useRef(0);
  const hasInitialFitRef = useRef(false);

  vehiclesRef.current = vehicles;
  stopsRef.current = stops;
  selectedVehicleRef.current = selectedVehicle;

  const fetchVehicles = async () => {
    const version = ++fetchVersionRef.current;
    setIsLoading(true);
    try {
      const [res, nextStops] = await Promise.all([
        apiFetch<{ data: VehicleMapData[]; meta?: { staleThresholdSeconds?: number } }>('/map/vehicles'),
        apiFetch<MapStop[]>('/map/stops'),
      ]);
      const list = res.data || (res as any) || [];
      if (version !== fetchVersionRef.current) return;
      if (res.meta?.staleThresholdSeconds) {
        staleThresholdRef.current = res.meta.staleThresholdSeconds;
      }
      setVehicles(list);
      setStops(nextStops);
      stopsRef.current = nextStops;
      setLastRefreshed(new Date().toLocaleTimeString('id-ID'));
      updateMarkers(list, !hasInitialFitRef.current, nextStops);
      if (mapInstanceRef.current?.isStyleLoaded()) hasInitialFitRef.current = true;
    } catch (err) {
      console.error('Failed to fetch fleet map positions:', err);
    } finally {
      if (version === fetchVersionRef.current) setIsLoading(false);
    }
  };
  fetchVehiclesRef.current = fetchVehicles;

  const updateMarkers = (vehicleList: VehicleMapData[], fitBounds = true, stopList = stopsRef.current) => {
    if (!mapInstanceRef.current) return;
    const map = mapInstanceRef.current;

    // Clear old markers
    Object.values(markersRef.current).forEach((marker: any) => marker?.remove());
    stopMarkersRef.current.forEach(marker => marker.remove());
    stopMarkersRef.current = [];
    markersRef.current = {};

    const newMarkers: Record<string, maplibregl.Marker> = {};
    const bounds = new maplibregl.LngLatBounds();
    let hasPoints = false;

    vehicleList.forEach((v) => {
      if (!v.position || typeof v.position.longitude !== 'number' || typeof v.position.latitude !== 'number') {
        return;
      }

      const { longitude, latitude } = v.position;
      hasPoints = true;
      bounds.extend([longitude, latitude]);

      const isFresh = v.freshnessStatus === 'fresh';
      const color = isFresh
        ? VEHICLE_COLORS.fresh
        : v.freshnessStatus === 'stale'
        ? VEHICLE_COLORS.stale
        : VEHICLE_COLORS.never_seen;

      // Create custom marker DOM element
      const el = document.createElement('div');
      el.className = 'fleet-marker-container';
      el.style.cursor = 'pointer';
      el.innerHTML = `
        <div style="
          position: relative;
          width: 38px;
          height: 38px;
          display: flex;
          align-items: center;
          justify-content: center;
        ">
          ${isFresh ? `
            <div style="
              position: absolute;
              width: 100%;
              height: 100%;
              border-radius: 50%;
              background: ${color};
              opacity: 0.35;
              animation: ping 2s cubic-bezier(0, 0, 0.2, 1) infinite;
            "></div>
          ` : ''}
          <div style="
            width: 30px;
            height: 30px;
            border-radius: 50%;
            background: #0f172a;
            border: 2.5px solid ${color};
            box-shadow: 0 4px 12px rgba(0,0,0,0.5);
            display: flex;
            align-items: center;
            justify-content: center;
            color: #ffffff;
            font-size: 11px;
            font-weight: bold;
          ">
            🚚
          </div>
        </div>
      `;

      // Popup formatted cleanly
      const popupHtml = `
        <div style="font-family: inherit; font-size: 12px; color: #0f172a; min-width: 180px; padding: 4px 2px;">
          <div style="font-weight: 700; font-size: 13px; color: #0f172a; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin-bottom: 6px; display: flex; justify-content: space-between;">
            <span>${escapeHtml(v.vehicleCode)}</span>
            <span style="font-size: 11px; color: #64748b;">${escapeHtml(v.plateNumber || 'No Plat')}</span>
          </div>
          ${v.activeTrip ? `
            <div style="margin-bottom: 6px; line-height: 1.4;">
              <div style="color: #475569;"><strong style="color: #0f172a;">Pengemudi:</strong> ${escapeHtml(v.activeTrip.driverName)}</div>
              <div style="color: #475569;"><strong style="color: #0f172a;">Tugas:</strong> ${escapeHtml(v.activeTrip.jobReference)}</div>
            </div>
          ` : '<div style="color: #64748b; font-style: italic; margin-bottom: 6px;">Standby (Tanpa Trip)</div>'}
          <div style="background: #f8fafc; border-radius: 6px; padding: 6px; border: 1px solid #e2e8f0; font-size: 11px;">
            <div><strong>Status GPS:</strong> <span style="color: ${isFresh ? '#059669' : '#d97706'}; font-weight: bold;">${isFresh ? 'LIVE (Fresh)' : 'STALE (>2m)'}</span></div>
            <div><strong>Akurasi:</strong> ±${Math.round(v.position.accuracyM)} meter</div>
            <div><strong>Waktu Diterima:</strong> ${new Date(v.position.receivedAt).toLocaleTimeString('id-ID')}</div>
          </div>
        </div>
      `;

      const popup = new maplibregl.Popup({ offset: 20, closeButton: true }).setHTML(popupHtml);

      const marker = new maplibregl.Marker({
        element: el,
        anchor: 'center',
      })
        .setLngLat([longitude, latitude])
        .setPopup(popup)
        .addTo(map);

      el.addEventListener('click', () => {
        setSelectedVehicle(v);
      });

      newMarkers[v.vehicleId] = marker;
    });

    stopList.forEach(stop => {
      if (!Number.isFinite(stop.latitude) || !Number.isFinite(stop.longitude)) return;
      hasPoints = true;
      bounds.extend([stop.longitude, stop.latitude]);
      const color = stopColor(stop.stopType, stop.status);
      const el = document.createElement('div');
      el.style.cssText = `width:29px;height:29px;border-radius:50%;background:${color};border:2px solid #0f172a;color:#fff;font-weight:800;font-size:12px;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px #0009;cursor:pointer`;
      el.textContent = String(stop.sequenceNo);
      const popup = new maplibregl.Popup({ offset: 20 }).setHTML(`
        <div style="color:#0f172a;font-size:12px;min-width:210px">
          <strong style="color:${color}">#${stop.sequenceNo} ${escapeHtml(stop.stopType.toUpperCase())} · ${escapeHtml(stop.status)}</strong>
          <div>${escapeHtml(stop.address)}</div>
          <div><b>Job:</b> ${escapeHtml(stop.jobReference)} · ${escapeHtml(stop.jobTitle)}</div>
          <div><b>Pelanggan:</b> ${escapeHtml(stop.customerName || 'Umum')}</div>
          <div><b>Pengemudi:</b> ${escapeHtml(stop.driverName || 'Belum dialokasikan')}</div>
          <div><b>Armada:</b> ${escapeHtml(stop.vehicleCode || 'Belum dialokasikan')} ${escapeHtml(stop.plateNumber || '')}</div>
          ${stop.itemsDescription ? `<div><b>Muatan:</b> ${escapeHtml(stop.itemsDescription)}</div>` : ''}
          <a href="/jobs/${encodeURIComponent(stop.jobId)}">Detail job</a>
        </div>`);
      stopMarkersRef.current.push(new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([stop.longitude, stop.latitude]).setPopup(popup).addTo(map));
    });

    // One feature per consecutive pair keeps each job separate and leaves a gap
    // when a stop has no coordinates. These are straight connections, not roads.
    const byJob = new Map<string, MapStop[]>();
    for (const stop of stopList) {
      byJob.set(stop.jobId, [...(byJob.get(stop.jobId) || []), stop]);
    }
    const jobColors = routeColorsForJobs([...byJob.keys()]);
    const routeData: Parameters<maplibregl.GeoJSONSource['setData']>[0] = {
      type: 'FeatureCollection',
      features: [...byJob.entries()].flatMap(([jobId, jobStops]) => {
        const ordered = [...jobStops].sort((a, b) => a.sequenceNo - b.sequenceNo);
        return ordered.slice(1).flatMap((stop, index) => {
          const previous = ordered[index];
          if (![previous.latitude, previous.longitude, stop.latitude, stop.longitude].every(Number.isFinite)) return [];
          return [{
            type: 'Feature' as const,
            properties: { jobId, reference: stop.jobReference, from: previous.sequenceNo, to: stop.sequenceNo, color: jobColors.get(jobId) },
            geometry: { type: 'LineString' as const, coordinates: [[previous.longitude, previous.latitude], [stop.longitude, stop.latitude]] },
          }];
        });
      }),
    };
    if (map.isStyleLoaded() && !map.getSource('job-routes')) {
      map.addSource('job-routes', { type: 'geojson', data: routeData });
      map.addLayer({
        id: 'job-route-outline', type: 'line', source: 'job-routes',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#0f172a', 'line-width': 11, 'line-opacity': 0.94 },
      });
      map.addLayer({
        id: 'job-route-lines', type: 'line', source: 'job-routes',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': 6, 'line-opacity': 1 },
      });
    } else if (map.isStyleLoaded()) {
      (map.getSource('job-routes') as maplibregl.GeoJSONSource).setData(routeData);
    }

    markersRef.current = newMarkers;

    // Fit bounds hanya saat snapshot awal; event live tidak boleh menggeser peta.
    if (fitBounds && hasPoints && !selectedVehicleRef.current) {
      map.fitBounds(bounds, { padding: { top: 170, right: 80, bottom: 80, left: 80 }, maxZoom: 14 });
    }
  };

  // Map styles
  const getMapStyle = (style: 'osm' | 'dark') => {
    if (style === 'dark') {
      return {
        version: 8,
        sources: {
          osm: {
            type: 'raster',
            tiles: [
              'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
            ],
            tileSize: 256,
            attribution: '&copy; OpenStreetMap contributors',
            maxzoom: 19,
          },
        },
        layers: [
          { id: 'tile-loading-background', type: 'background', paint: { 'background-color': '#172230' } },
          {
            id: 'osm-dark-tiles',
            type: 'raster',
            source: 'osm',
            minzoom: 0,
            paint: {
              'raster-brightness-max': 0.42,
              'raster-saturation': -0.75,
              'raster-contrast': 0.25,
            },
          },
        ],
      };
    }

    // Default: OpenStreetMap with full provincial, highway, and street level detail
    return {
      version: 8,
      sources: {
        osm: {
          type: 'raster',
          tiles: [
            'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
          ],
          tileSize: 256,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
          maxzoom: 19,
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
    };
  };

  // Map Initialization
  useEffect(() => {
    if (!mapContainerRef.current) return;

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: getMapStyle(mapStyle) as any,
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
      maxZoom: 19,
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: true, visualizePitch: true }), 'top-right');
    map.addControl(new maplibregl.FullscreenControl(), 'top-right');
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 100, unit: 'metric' }), 'bottom-left');

    mapInstanceRef.current = map;

    map.on('load', () => {
      fetchVehiclesRef.current();
    });

    return () => {
      stopMarkersRef.current.forEach(marker => marker.remove());
      map.remove();
      mapInstanceRef.current = null;
    };
  }, []);

  // A new stop on another device appears within ten seconds. Returning to the
  // tab and mutations in another tab refresh immediately without moving the map.
  useEffect(() => {
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') fetchVehiclesRef.current();
    }, 10000);
    const onFocus = () => fetchVehiclesRef.current();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') fetchVehiclesRef.current();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === MAP_REFRESH_KEY) fetchVehiclesRef.current();
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('storage', onStorage);
    window.addEventListener(MAP_REFRESH_EVENT, onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(MAP_REFRESH_EVENT, onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // Langganan event GPS nyata. Event tidak menggantikan snapshot DB; setelah
  // reconnect kita fetch ulang snapshot agar tidak kehilangan titik.
  useEffect(() => {
    // Socket connects directly to the API. Fetch a short-lived single-use
    // ticket via the same-origin API proxy so cross-domain cookies are not needed.
    const wsBase =
      process.env.NEXT_PUBLIC_WS_URL ||
      `${window.location.protocol}//${window.location.hostname}:3001`;

    const socket: Socket = io(`${wsBase.replace(/\/$/, '')}/ws`, {
      path: '/ws',
      auth: async (callback) => {
        try {
          const { ticket } = await apiFetch<{ ticket: string }>('/auth/ws-ticket');
          callback({ ticket });
        } catch {
          callback({ ticket: '' });
        }
      },
      transports: ['websocket', 'polling'],
      reconnection: true,
    });

    socket.on('connect', () => {
      setSocketConnected(true);
      fetchVehiclesRef.current();
    });

    socket.on('disconnect', () => setSocketConnected(false));

    socket.on('vehicle.position.updated', (payload: any) => {
      if (!payload || typeof payload.latitude !== 'number' || typeof payload.longitude !== 'number') {
        return;
      }

      const previous = vehiclesRef.current;
      const existing = previous.find((v) => v.vehicleId === payload.vehicleId);
      if (!existing) {
        // Kendaraan belum ada pada snapshot; ambil snapshot terbaru.
        fetchVehiclesRef.current();
        return;
      }

      // Titik lama yang baru tiba tidak boleh memundurkan marker.
      const currentCaptured = existing.position?.capturedAt
        ? new Date(existing.position.capturedAt).getTime()
        : -Infinity;
      const incomingCaptured = payload.capturedAt ? new Date(payload.capturedAt).getTime() : Date.now();
      if (incomingCaptured < currentCaptured) return;

      const next = previous.map((v) =>
        v.vehicleId === payload.vehicleId
          ? {
              ...v,
              position: {
                latitude: payload.latitude,
                longitude: payload.longitude,
                accuracyM: payload.accuracyM,
                speedMps: payload.speedMps ?? v.position?.speedMps ?? null,
                capturedAt: payload.capturedAt,
                receivedAt: payload.receivedAt,
              },
              freshnessStatus: 'fresh' as const,
              isStale: false,
            }
          : v
      );

      setVehicles(next);
      setLastRefreshed(new Date().toLocaleTimeString('id-ID'));
      updateMarkers(next, false);
    });

    return () => {
      socket.disconnect();
    };
  }, []);

  // Hitung ulang status stale secara lokal tanpa menunggu polling berikutnya.
  useEffect(() => {
    const interval = setInterval(() => {
      setVehicles((previous) => {
        let changed = false;
        const next = previous.map((v) => {
          if (!v.position?.receivedAt) return v;
          const ageSeconds = (Date.now() - new Date(v.position.receivedAt).getTime()) / 1000;
          const isStale = ageSeconds > staleThresholdRef.current;
          if (isStale !== v.isStale) {
            changed = true;
            return {
              ...v,
              isStale,
              freshnessStatus: (isStale ? 'stale' : 'fresh') as VehicleMapData['freshnessStatus'],
            };
          }
          return v;
        });
        return changed ? next : previous;
      });
    }, 5000);
    return () => clearInterval(interval);
  }, []);

  // Handle style switch
  const handleToggleStyle = () => {
    const nextStyle = mapStyle === 'osm' ? 'dark' : 'osm';
    setMapStyle(nextStyle);
    if (mapInstanceRef.current) {
      mapInstanceRef.current.setStyle(getMapStyle(nextStyle) as any);
      mapInstanceRef.current.once('style.load', () => updateMarkers(vehiclesRef.current, false));
    }
  };

  const filteredVehicles = vehicles.filter(
    (v) =>
      v.vehicleCode.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (v.plateNumber && v.plateNumber.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (v.activeTrip && v.activeTrip.driverName.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  const focusVehicle = (v: VehicleMapData) => {
    setSelectedVehicle(v);
    if (v.position && mapInstanceRef.current) {
      mapInstanceRef.current.flyTo({
        center: [v.position.longitude, v.position.latitude],
        zoom: 15,
        speed: 1.2,
        essential: true,
      });
      const marker = markersRef.current[v.vehicleId];
      if (marker) {
        marker.togglePopup();
      }
    }
  };

  return (
    <div className="flex flex-col lg:flex-row h-[calc(100vh-130px)] w-full rounded-xl border border-slate-800 overflow-hidden bg-slate-900 shadow-xl">
      {/* Map Viewport Area (~70% desktop) */}
      <div className="relative flex-1 h-full min-h-[400px]">
        <div ref={mapContainerRef} className="h-full w-full bg-slate-950" />

        {/* Floating map controls & status toolbar */}
        <div className="absolute top-4 left-4 right-24 z-10 flex flex-wrap items-center gap-2 bg-slate-900/90 backdrop-blur-md px-3 py-2 rounded-xl shadow-2xl border border-slate-800 text-xs">
          <Button
            size="sm"
            variant="outline"
            onClick={fetchVehicles}
            disabled={isLoading}
            className="h-8 text-xs border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200"
          >
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${isLoading ? 'animate-spin text-amber-400' : 'text-slate-400'}`} />
            Segarkan
          </Button>

          <Button
            size="sm"
            variant="outline"
            onClick={handleToggleStyle}
            className="h-8 text-xs border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200"
            title="Ganti Tema Tampilan Peta"
          >
            <Layers className="w-3.5 h-3.5 mr-1.5 text-amber-400" />
            {mapStyle === 'osm' ? 'Mode Peta: Terang (OSM)' : 'Mode Peta: Gelap (Dark)'}
          </Button>

          <span className="text-slate-500 hidden sm:inline">|</span>

          <div className="flex items-center space-x-3 text-[11px]">
            <span className="flex items-center text-sky-400 font-medium">
              <span className="w-2.5 h-2.5 rounded-full bg-sky-500 mr-1.5 animate-pulse" />
              Fresh (&le;2m)
            </span>
            <span className="flex items-center text-amber-400 font-medium">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500 mr-1.5" />
              Stale (&gt;2m)
            </span>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-slate-300">
            <span className="text-sky-400">● Pickup</span>
            <span className="text-amber-400">● Dropoff</span>
            <span className="text-purple-400">● Tiba</span>
            <span className="text-emerald-400">● Selesai</span>
            <span className="text-red-400">● Gagal</span>
          </div>

          {lastRefreshed && (
            <span className="text-[10px] text-slate-400 ml-auto hidden md:inline">
              Update: {lastRefreshed}
            </span>
          )}
        </div>
      </div>

      {/* Vehicle Tracking Sidebar Panel (~30% desktop) */}
      <div className="w-full lg:w-96 border-t lg:border-t-0 lg:border-l border-slate-800 flex flex-col bg-slate-900/95 backdrop-blur-md">
        <div className="p-4 border-b border-slate-800 space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-100 flex items-center gap-1.5">
              <Truck className="w-4 h-4 text-amber-400" />
              <span>Armada & Titik Penugasan</span>
            </h2>
            <Badge variant="outline" className="border-slate-700 bg-slate-800 text-amber-400 text-[11px] font-bold">
              {filteredVehicles.length} Unit
            </Badge>
          </div>
          <Input
            placeholder="Cari armada, plat nomor, atau driver..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="h-8 text-xs bg-slate-800 border-slate-700 text-slate-100 placeholder:text-slate-500"
          />
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
          <div className="rounded-lg border border-slate-700 bg-slate-800/70 p-2 text-xs text-slate-300">
          {stops.length} titik pickup/dropoff dari job aktif · {vehicles.filter(v => v.position).length} armada dengan GPS. Garis berwarna menghubungkan setiap titik berurutan dalam tugas yang sama. Ini garis lurus, bukan rute jalan. Data diperbarui otomatis paling lambat sekitar 10 detik saat halaman aktif.
          </div>
          {stops.map(stop => (
            <button key={stop.id} type="button"
              onClick={() => mapInstanceRef.current?.flyTo({ center: [stop.longitude, stop.latitude], zoom: 13 })}
              className="block w-full rounded-lg border border-slate-700 bg-slate-800/70 p-2 text-left text-xs text-slate-200 hover:border-sky-500">
              <span style={{ color: stopColor(stop.stopType, stop.status) }} className="font-bold">#{stop.sequenceNo} {stop.stopType.toUpperCase()}</span>
              <span className="ml-2">{stop.jobReference}</span>
              <div className="truncate text-slate-400">{stop.address}</div>
              <div className="truncate text-slate-400">{stop.driverName || 'Belum dialokasikan'} · {stop.vehicleCode || 'Belum ada armada'}</div>
            </button>
          ))}
          {filteredVehicles.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Tidak ada data armada yang cocok
            </div>
          ) : (
            filteredVehicles.map((v) => (
              <div
                key={v.vehicleId}
                onClick={() => focusVehicle(v)}
                className={`p-3.5 rounded-xl border text-xs cursor-pointer transition-all duration-200 ${
                  selectedVehicle?.vehicleId === v.vehicleId
                    ? 'border-amber-500/80 bg-amber-500/10 shadow-lg shadow-amber-500/5'
                    : 'border-slate-800 bg-slate-800/60 hover:bg-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="flex items-start justify-between">
                  <div>
                    <span className="font-bold text-slate-100 text-sm tracking-tight">{v.vehicleCode}</span>
                    <span className="text-slate-400 ml-2 font-mono text-[11px]">({v.plateNumber || 'No Plat'})</span>
                  </div>
                  <Badge
                    variant={
                      v.freshnessStatus === 'fresh'
                        ? 'success'
                        : v.freshnessStatus === 'stale'
                        ? 'stale'
                        : 'secondary'
                    }
                  >
                    {v.freshnessStatus === 'fresh'
                      ? 'Live'
                      : v.freshnessStatus === 'stale'
                      ? 'Stale (>2m)'
                      : 'No GPS'}
                  </Badge>
                </div>

                {v.activeTrip ? (
                  <div className="mt-2.5 text-slate-300 space-y-1 bg-slate-900/60 p-2.5 rounded-lg border border-slate-800/80">
                    <div className="flex justify-between">
                      <span className="text-slate-400">Pengemudi:</span>
                      <span className="font-medium text-slate-200">{v.activeTrip.driverName}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Tugas:</span>
                      <span className="font-medium text-amber-300 truncate max-w-[170px]">{v.activeTrip.jobReference}</span>
                    </div>
                    {v.activeTrip.jobId && (
                      <a
                        href={`/jobs/${v.activeTrip.jobId}`}
                        onClick={(e) => e.stopPropagation()}
                        className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-sky-400 hover:text-sky-300"
                      >
                        Buka detail job <span aria-hidden>→</span>
                      </a>
                    )}
                  </div>
                ) : (
                  <div className="mt-2 text-slate-500 text-[11px] italic">Standby • Belum ada trip berjalan</div>
                )}

                {v.position && (
                  <div className="mt-2.5 pt-2 border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
                    <span className="flex items-center" title="Waktu diterima server">
                      <Clock className="w-3 h-3 mr-1 text-slate-500" />
                      {new Date(v.position.receivedAt).toLocaleTimeString('id-ID')}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      ±{Math.round(v.position.accuracyM)}m
                    </span>
                    <span className="font-mono text-[10px] text-slate-500" title="Waktu sampel diambil perangkat">
                      cap {new Date(v.position.capturedAt).toLocaleTimeString('id-ID')}
                    </span>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
