'use client';

import { useEffect, useRef } from 'react';
import maplibregl from 'maplibre-gl';

type PoolPoint = { latitude: number; longitude: number };

export function PoolPickerMap({ point, onSelect }: { point: PoolPoint | null; onSelect?: (latitude: number, longitude: number) => void }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const selectRef = useRef(onSelect);
  selectRef.current = onSelect;

  useEffect(() => {
    if (!containerRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: {
        version: 8,
        sources: { osm: { type: 'raster', tiles: ['https://a.tile.openstreetmap.org/{z}/{x}/{y}.png', 'https://b.tile.openstreetmap.org/{z}/{x}/{y}.png', 'https://c.tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, attribution: '&copy; OpenStreetMap contributors' } },
        layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
      },
      center: point ? [point.longitude, point.latitude] : [106.8456, -6.2088],
      zoom: point ? 14 : 10,
      maxZoom: 19,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    map.on('click', (event) => selectRef.current?.(event.lngLat.lat, event.lngLat.lng));
    mapRef.current = map;
    return () => { markerRef.current?.remove(); markerRef.current = null; map.remove(); mapRef.current = null; };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    markerRef.current?.remove();
    markerRef.current = null;
    if (!point) return;
    markerRef.current = new maplibregl.Marker({ color: '#f59e0b' }).setLngLat([point.longitude, point.latitude]).addTo(map);
    map.flyTo({ center: [point.longitude, point.latitude], zoom: Math.max(map.getZoom(), 14) });
  }, [point]);

  return <div ref={containerRef} role="img" aria-label={onSelect ? 'Peta untuk memilih titik pool awal' : 'Peta titik pool awal'} className="h-72 w-full overflow-hidden rounded-lg border border-slate-700" />;
}
