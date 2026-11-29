'use client';

import React, { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Navigation, LocateFixed, Maximize2, Package, MapPin, WifiOff } from 'lucide-react';
import { escapeHtml } from '@/lib/security/escape-html';
import { stopColor } from './stop-colors';

export interface DriverTripStop {
  id?: string;
  sequenceNo: number;
  stopType: 'pickup' | 'dropoff';
  address: string;
  lat: number;
  lng: number;
  status?: string;
  itemsDescription?: string;
}

export interface DriverPosition {
  latitude: number;
  longitude: number;
  accuracyM?: number;
  capturedAt?: string;
}

interface DriverTripMapProps {
  stops: DriverTripStop[];
  currentPosition?: DriverPosition | null;
  trackedPoints?: Array<{ latitude: number; longitude: number }>;
  activeStopIndex?: number;
  onSelectStop?: (index: number) => void;
  className?: string;
}

export function DriverTripMap({
  stops,
  currentPosition,
  trackedPoints = [],
  activeStopIndex = 0,
  onSelectStop,
  className = '',
}: DriverTripMapProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const stopMarkersRef = useRef<maplibregl.Marker[]>([]);
  const driverMarkerRef = useRef<maplibregl.Marker | null>(null);
  const [tileError, setTileError] = useState(false);

  const onSelectStopRef = useRef(onSelectStop);
  onSelectStopRef.current = onSelectStop;

  // Initialize MapLibre
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const initialLat = currentPosition?.latitude || stops[0]?.lat || -6.2088;
    const initialLng = currentPosition?.longitude || stops[0]?.lng || 106.8456;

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
      zoom: 13,
      maxZoom: 19,
    });

    // Tile requests can fail when the connection is interrupted or the public
    // OSM tile endpoint rejects a request. Handle tile errors explicitly so
    // MapLibre does not emit an unhandled AJAX error into the app console.
    map.on('error', (event) => {
      const error = event.error as Error & { url?: string };
      const sourceId = (event as maplibregl.ErrorEvent & { sourceId?: string }).sourceId;
      const message = `${error?.message || ''} ${error?.url || ''}`;
      const isOsmTileError = sourceId === 'osm' || message.includes('tile.openstreetmap.org');
      if (isOsmTileError) {
        setTileError(true);
        return;
      }
      console.error('MapLibre error:', error);
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');

    map.on('load', () => {
      // Add GeoJSON line source for route
      if (!map.getSource('driver-route-source')) {
        map.addSource('driver-route-source', {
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

        // Glow line
        map.addLayer({
          id: 'driver-route-glow',
          type: 'line',
          source: 'driver-route-source',
          layout: {
            'line-join': 'round',
            'line-cap': 'round',
          },
          paint: { 'line-color': '#38bdf8', 'line-width': 5, 'line-opacity': 0.08 },
        });

        // Main line
        map.addLayer({
          id: 'driver-route-main',
          type: 'line',
          source: 'driver-route-source',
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

        // Jejak GPS teramati: garis solid hijau, berbeda dari rencana stop.
        map.addSource('driver-track-source', {
          type: 'geojson',
          data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [] } },
        });
        map.addLayer({
          id: 'driver-track-glow',
          type: 'line',
          source: 'driver-track-source',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': '#10b981', 'line-width': 5, 'line-opacity': 0.06 },
        });
        map.addLayer({
          id: 'driver-track-main',
          type: 'line',
          source: 'driver-track-source',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': '#10b981', 'line-width': 3.5 },
        });
      }
    });

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Update stops markers & route polyline
  useEffect(() => {
    if (!mapRef.current) return;
    const map = mapRef.current;

    // Clear old stop markers
    stopMarkersRef.current.forEach((m) => m.remove());
    stopMarkersRef.current = [];

    const coordinates: [number, number][] = [];

    // If driver position exists, start route from driver position
    if (currentPosition) {
      coordinates.push([currentPosition.longitude, currentPosition.latitude]);
    }

    stops.forEach((stop, idx) => {
      if (stop.lat && stop.lng) {
        coordinates.push([stop.lng, stop.lat]);

        const isCurrent = idx === activeStopIndex;
        const isPickup = stop.stopType === 'pickup';
        const isCompleted = stop.status === 'completed';
        const isArrived = stop.status === 'arrived';
        const isFailed = stop.status === 'failed';

        const el = document.createElement('div');
        el.className = 'cursor-pointer transform hover:scale-110 transition-transform select-none';

        const bgColor = stopColor(stop.stopType, stop.status);

        const typeLabel = isPickup ? 'PICKUP' : 'DROPOFF';
        const statusLabel = isCompleted
          ? '✓ Selesai'
          : isArrived
          ? '📍 Tiba'
          : isFailed
          ? '✕ Gagal'
          : 'Menunggu';

        el.innerHTML = `
          <div style="display: flex; flex-direction: column; align-items: center;">
            <div style="
              background: #0b1120;
              color: ${bgColor};
              font-size: 10px;
              font-weight: 800;
              padding: 2px 6px;
              border-radius: 4px;
              border: 1px solid ${bgColor};
              white-space: nowrap;
              margin-bottom: 2px;
              box-shadow: 0 2px 6px rgba(0,0,0,0.6);
            ">
              #${escapeHtml(stop.sequenceNo || idx + 1)} ${escapeHtml(typeLabel)} (${escapeHtml(statusLabel)})
            </div>
            <div style="
              background-color: ${bgColor};
              color: #0b1120;
              font-weight: 900;
              font-size: 12px;
              border-radius: 9999px;
              width: 32px;
              height: 32px;
              display: flex;
              align-items: center;
              justify-content: center;
              box-shadow: 0 4px 12px rgba(0,0,0,0.5);
              border: 2px solid ${isCurrent ? '#ffffff' : '#0b1120'};
            ">
              ${escapeHtml(stop.sequenceNo || idx + 1)}
            </div>
          </div>
        `;

        const cargoHtml = stop.itemsDescription
          ? `<div style="margin-top: 6px; padding: 4px 6px; background: rgba(245,158,11,0.1); border-left: 3px solid #f59e0b; border-radius: 3px; font-size: 11px; color: #fcd34d;">
               <strong>📦 Muatan:</strong> ${escapeHtml(stop.itemsDescription)}
             </div>`
          : '';

        const popup = new maplibregl.Popup({ offset: 35, closeButton: false }).setHTML(`
          <div style="font-family: inherit; font-size: 12px; color: #0f172a; max-width: 220px; line-height: 1.4;">
            <div style="font-weight: 800; font-size: 12px; color: ${bgColor}; text-transform: uppercase;">
              #${escapeHtml(stop.sequenceNo || idx + 1)} Titik ${escapeHtml(typeLabel)}
            </div>
            <div style="font-size: 11px; color: #334155; margin-top: 2px;">
              ${escapeHtml(stop.address)}
            </div>
            ${cargoHtml}
            <div style="margin-top: 6px; font-size: 10px; color: #64748b; font-weight: 600;">
              Status: <span style="color: ${bgColor}; font-weight: bold;">${escapeHtml(statusLabel)}</span>
            </div>
          </div>
        `);

        el.addEventListener('click', (e) => {
          e.stopPropagation();
          if (onSelectStopRef.current) {
            onSelectStopRef.current(idx);
          }
          map.flyTo({ center: [stop.lng, stop.lat], zoom: 14, essential: true });
        });

        const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' })
          .setLngLat([stop.lng, stop.lat])
          .setPopup(popup)
          .addTo(map);

        stopMarkersRef.current.push(marker);
      }
    });

    // Update GeoJSON line rencana stop (bukan rute jalan sebenarnya)
    if (map.getSource('driver-route-source')) {
      const geojson: any = {
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates: coordinates,
        },
      };
      (map.getSource('driver-route-source') as maplibregl.GeoJSONSource).setData(geojson);
    }

    // Update jejak GPS teramati
    if (map.getSource('driver-track-source')) {
      const trackCoords: [number, number][] = trackedPoints
        .filter((p) => Number.isFinite(p.latitude) && Number.isFinite(p.longitude))
        .map((p) => [p.longitude, p.latitude]);

      (map.getSource('driver-track-source') as maplibregl.GeoJSONSource).setData({
        type: 'Feature',
        properties: {},
        geometry: {
          type: trackCoords.length >= 2 ? 'LineString' : 'LineString',
          coordinates: trackCoords,
        },
      } as any);
    }
  }, [stops, activeStopIndex, currentPosition, trackedPoints]);

  // Selecting a stop from the route list pans the map to the matching marker.
  useEffect(() => {
    const selected = stops[activeStopIndex];
    if (!mapRef.current || !selected || !Number.isFinite(selected.lat) || !Number.isFinite(selected.lng)) return;
    mapRef.current.flyTo({ center: [selected.lng, selected.lat], zoom: 14, essential: true });
  }, [activeStopIndex, stops[activeStopIndex]?.lat, stops[activeStopIndex]?.lng]);

  // Update Driver current position marker
  useEffect(() => {
    if (!mapRef.current) return;
    const map = mapRef.current;

    if (!currentPosition || !currentPosition.latitude || !currentPosition.longitude) {
      if (driverMarkerRef.current) {
        driverMarkerRef.current.remove();
        driverMarkerRef.current = null;
      }
      return;
    }

    const { latitude, longitude, accuracyM } = currentPosition;

    if (!driverMarkerRef.current) {
      const el = document.createElement('div');
      el.className = 'select-none';
      el.innerHTML = `
        <div style="position: relative; display: flex; align-items: center; justify-content: center; width: 44px; height: 44px;">
          <!-- Vehicle / Driver Dot -->
          <div style="
            position: relative;
            z-index: 10;
            width: 26px;
            height: 26px;
            border-radius: 9999px;
            background: #0284c7;
            border: 3px solid #ffffff;
            box-shadow: 0 2px 6px rgba(2, 132, 199, 0.28);
            display: flex;
            align-items: center;
            justify-content: center;
          ">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <polygon points="12 2 19 21 12 17 5 21 12 2"></polygon>
            </svg>
          </div>
        </div>
      `;

      const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([longitude, latitude])
        .setPopup(
          new maplibregl.Popup({ offset: 25 }).setHTML(`
            <div style="font-family: inherit; font-size: 11px; color: #0f172a;">
              <strong style="color: #0284c7;">Posisi Anda (Driver)</strong>
              <div>Akurasi: ±${Math.round(accuracyM || 10)}m</div>
            </div>
          `)
        )
        .addTo(map);

      driverMarkerRef.current = marker;
    } else {
      driverMarkerRef.current.setLngLat([longitude, latitude]);
    }
  }, [currentPosition]);

  // Center on Driver Location
  const handleCenterOnDriver = () => {
    if (!mapRef.current) return;
    if (currentPosition && currentPosition.latitude && currentPosition.longitude) {
      mapRef.current.flyTo({
        center: [currentPosition.longitude, currentPosition.latitude],
        zoom: 15,
        essential: true,
      });
    } else if (stops.length > 0 && stops[0].lat && stops[0].lng) {
      mapRef.current.flyTo({
        center: [stops[0].lng, stops[0].lat],
        zoom: 14,
        essential: true,
      });
    }
  };

  // Fit all stops & driver in view
  const handleFitBounds = () => {
    if (!mapRef.current) return;
    const bounds = new maplibregl.LngLatBounds();

    if (currentPosition && currentPosition.latitude && currentPosition.longitude) {
      bounds.extend([currentPosition.longitude, currentPosition.latitude]);
    }

    stops.forEach((s) => {
      if (s.lat && s.lng) {
        bounds.extend([s.lng, s.lat]);
      }
    });

    if (!bounds.isEmpty()) {
      mapRef.current.fitBounds(bounds, {
        padding: { top: 60, bottom: 60, left: 60, right: 60 },
        maxZoom: 15,
        essential: true,
      });
    }
  };

  return (
    <div className={`relative w-full rounded-2xl overflow-hidden border border-slate-800 bg-slate-950 shadow-xl ${className}`}>
      {/* Map Canvas Container */}
      <div ref={mapContainerRef} className="h-full min-h-[320px] w-full" />

      {tileError && <div role="status" className="absolute left-3 right-3 top-16 z-10 flex items-center gap-2 rounded-xl border border-amber-700/80 bg-[#111A2D]/95 px-3 py-2 text-xs text-amber-100 shadow-lg backdrop-blur">
        <WifiOff className="h-4 w-4 shrink-0 text-amber-300" />
        <span className="flex-1">Beberapa bagian peta gagal dimuat. Periksa koneksi; posisi GPS dan daftar tujuan tetap tersedia.</span>
        <button type="button" onClick={() => { setTileError(false); mapRef.current?.refreshTiles('osm'); }} className="min-h-11 shrink-0 rounded-lg px-3 font-semibold text-sky-300 hover:bg-slate-800">Coba lagi</button>
      </div>}

      {/* Floating Map Controls */}
      <div className="absolute top-3 left-3 z-10 flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          onClick={handleCenterOnDriver}
          className="h-11 px-3 text-xs bg-slate-900/90 hover:bg-slate-800 text-sky-400 border border-slate-700/80 shadow-md backdrop-blur-md"
        >
          <LocateFixed className="w-3.5 h-3.5 mr-1.5 text-sky-400" />
          Pusatkan ke Saya
        </Button>

        <Button
          type="button"
          size="sm"
          onClick={handleFitBounds}
          className="h-11 px-3 text-xs bg-slate-900/90 hover:bg-slate-800 text-slate-200 border border-slate-700/80 shadow-md backdrop-blur-md"
        >
          <Maximize2 className="w-3.5 h-3.5 mr-1.5 text-slate-300" />
          Lihat Rute Lengkap
        </Button>
      </div>

      {/* Bottom Map Legend */}
      <div className="absolute bottom-2 left-3 right-3 z-10 pointer-events-none flex items-end justify-between gap-2">
        <div className="bg-slate-950/85 backdrop-blur-md border border-slate-800 px-3 py-1.5 rounded-lg text-[10px] text-slate-300 flex flex-wrap items-center gap-2.5 shadow-lg pointer-events-auto">
          <span className="flex items-center gap-1">
            <span className="inline-block w-4 border-t-2 border-dashed border-sky-500" /> Garis antartujuan (bukan rute jalan)
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block w-4 border-t-2 border-emerald-500" /> Jejak GPS teramati
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-sky-500 inline-block" /> Pickup
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" /> Dropoff
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-purple-500 inline-block" /> Tiba
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" /> Selesai
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500 inline-block" /> Gagal
          </span>
        </div>
      </div>
    </div>
  );
}
