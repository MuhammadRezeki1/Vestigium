import { apiFetch } from '@/lib/api-client';
import {
  enqueueGpsSample,
  getPendingGpsSamples,
  markSamplesInFlight,
  markSamplesRejected,
  removeAckedSamples,
  resetInFlightSamples,
  countPendingSamples,
  countRejectedSamples,
} from './offline-store';

export interface GpsTrackerOptions {
  tripId: string;
  onPositionUpdate?: (pos: { latitude: number; longitude: number; accuracyM: number; capturedAt: string }) => void;
  onStatusChange?: (status: {
    isWatching: boolean;
    isOnline: boolean;
    isForeground: boolean;
    pendingCount: number;
    rejectedCount: number;
    error?: string;
  }) => void;
}

export class GpsTracker {
  private tripId: string;
  private watchId: number | null = null;
  private isWatching = false;
  private isOnline = true;
  private isForeground = true;
  private syncTimer: NodeJS.Timeout | null = null;
  private onPositionUpdate?: GpsTrackerOptions['onPositionUpdate'];
  private onStatusChange?: GpsTrackerOptions['onStatusChange'];

  constructor(options: GpsTrackerOptions) {
    this.tripId = options.tripId;
    this.onPositionUpdate = options.onPositionUpdate;
    this.onStatusChange = options.onStatusChange;

    if (typeof window !== 'undefined') {
      this.isOnline = navigator.onLine;
      this.isForeground = !document.hidden;

      window.addEventListener('online', this.handleOnline);
      window.addEventListener('offline', this.handleOffline);
      document.addEventListener('visibilitychange', this.handleVisibilityChange);

      resetInFlightSamples().catch(console.error);
    }
  }

  start() {
    if (typeof window === 'undefined' || !navigator.geolocation) {
      this.notifyStatus('Geolocation API not supported in this browser environment');
      return;
    }

    this.isWatching = true;
    this.notifyStatus();

    this.watchId = navigator.geolocation.watchPosition(
      (position) => {
        this.handlePosition(position);
      },
      (error) => {
        this.notifyStatus(`GPS error: ${error.message} (${error.code})`);
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 5000,
      }
    );

    // Periodic flush timer every 10 seconds
    this.syncTimer = setInterval(() => {
      this.flushQueue().catch(console.error);
    }, 10000);
  }

  stop() {
    if (this.watchId !== null && typeof window !== 'undefined') {
      navigator.geolocation.clearWatch(this.watchId);
      this.watchId = null;
    }

    if (this.syncTimer) {
      clearInterval(this.syncTimer);
      this.syncTimer = null;
    }

    this.isWatching = false;
    this.notifyStatus();

    // Final flush
    this.flushQueue().catch(console.error);
  }

  destroy() {
    this.stop();
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.handleOnline);
      window.removeEventListener('offline', this.handleOffline);
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }

  async recordSimulatedPoint(lat: number, lng: number, accuracyM = 10) {
    const sampleId = crypto.randomUUID();
    const capturedAt = new Date().toISOString();

    await enqueueGpsSample({
      sampleId,
      tripId: this.tripId,
      latitude: lat,
      longitude: lng,
      accuracyM,
      capturedAt,
      speedMps: 8.5,
    });

    this.onPositionUpdate?.({
      latitude: lat,
      longitude: lng,
      accuracyM,
      capturedAt,
    });

    await this.notifyStatus();
    await this.flushQueue();
  }

  private handlePosition(pos: GeolocationPosition) {
    const sampleId = crypto.randomUUID();
    const capturedAt = new Date(pos.timestamp).toISOString();

    const sample = {
      sampleId,
      tripId: this.tripId,
      latitude: pos.coords.latitude,
      longitude: pos.coords.longitude,
      accuracyM: pos.coords.accuracy,
      speedMps: pos.coords.speed !== null && !isNaN(pos.coords.speed) ? pos.coords.speed : null,
      capturedAt,
    };

    // Buffer locally first into IndexedDB
    enqueueGpsSample(sample)
      .then(() => {
        this.onPositionUpdate?.(sample);
        this.notifyStatus();
        this.flushQueue().catch(console.error);
      })
      .catch(console.error);
  }

  async flushQueue() {
    if (!this.isOnline || typeof window === 'undefined') return;

    const pending = await getPendingGpsSamples(this.tripId, 100);
    if (pending.length === 0) return;

    const sampleIds = pending.map((s) => s.sampleId);
    await markSamplesInFlight(sampleIds);

    try {
      const response = await apiFetch<{
        samples: Array<{ sampleId: string; status: string; reason?: string }>;
      }>(
        `/trips/${this.tripId}/gps-points`,
        {
          method: 'POST',
          body: JSON.stringify({
            samples: pending.map((s) => ({
              sampleId: s.sampleId,
              latitude: s.latitude,
              longitude: s.longitude,
              accuracyM: s.accuracyM,
              speedMps: s.speedMps,
              capturedAt: s.capturedAt,
            })),
          }),
        }
      );

      // Accepted/duplicate dihapus; rejected ditandai agar tidak di-retry buta.
      const ackedIds = response.samples
        .filter((r) => r.status === 'accepted' || r.status === 'duplicate')
        .map((r) => r.sampleId);
      const rejected = response.samples
        .filter((r) => r.status === 'rejected')
        .map((r) => ({ sampleId: r.sampleId, reason: r.reason }));

      await removeAckedSamples(ackedIds);
      if (rejected.length > 0) {
        await markSamplesRejected(rejected);
      }

      // Sampel yang tidak ada dalam respons dianggap belum diakui server.
      const acknowledged = new Set(response.samples.map((r) => r.sampleId));
      const unacknowledged = pending.filter((s) => !acknowledged.has(s.sampleId));
      if (unacknowledged.length > 0) {
        await resetInFlightSamples();
      }

      await this.notifyStatus();
    } catch (err) {
      console.warn('Sync failed, points will retry on next flush:', err);
      await resetInFlightSamples();
      await this.notifyStatus();
    }
  }

  private handleOnline = () => {
    this.isOnline = true;
    this.notifyStatus();
    this.flushQueue().catch(console.error);
  };

  private handleOffline = () => {
    this.isOnline = false;
    this.notifyStatus();
  };

  private handleVisibilityChange = () => {
    this.isForeground = !document.hidden;
    this.notifyStatus();
    if (this.isForeground) {
      this.flushQueue().catch(console.error);
    }
  };

  private async notifyStatus(error?: string) {
    const [pendingCount, rejectedCount] = await Promise.all([
      countPendingSamples(this.tripId),
      countRejectedSamples(this.tripId),
    ]);
    this.onStatusChange?.({
      isWatching: this.isWatching,
      isOnline: this.isOnline,
      isForeground: this.isForeground,
      pendingCount,
      rejectedCount,
      error,
    });
  }
}
