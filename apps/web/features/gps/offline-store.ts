import { openDB, DBSchema, IDBPDatabase } from 'idb';

export interface PendingGpsSample {
  sampleId: string;
  tripId: string;
  latitude: number;
  longitude: number;
  accuracyM: number;
  speedMps?: number | null;
  capturedAt: string;
  status: 'pending' | 'in_flight' | 'acked' | 'rejected';
  retryCount: number;
  nextAttemptAt?: number;
  rejectedReason?: string;
  createdAt: number;
}

export interface PendingAction {
  id: string;
  type: 'end_trip';
  tripId: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'in_flight';
  retryCount: number;
  nextAttemptAt?: number;
  createdAt: number;
}

interface FleetOpsDbSchema extends DBSchema {
  gps_samples: {
    key: string; // sampleId
    value: PendingGpsSample;
    indexes: {
      'by-trip': string;
      'by-status': string;
    };
  };
  pending_actions: {
    key: string; // id
    value: PendingAction;
    indexes: {
      'by-type': string;
    };
  };
}

let dbPromise: Promise<IDBPDatabase<FleetOpsDbSchema>> | null = null;

function getDb() {
  if (typeof window === 'undefined') return null;
  if (!dbPromise) {
    dbPromise = openDB<FleetOpsDbSchema>('fleetops_offline_store', 2, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('gps_samples')) {
          const store = db.createObjectStore('gps_samples', { keyPath: 'sampleId' });
          store.createIndex('by-trip', 'tripId');
          store.createIndex('by-status', 'status');
        }
        if (!db.objectStoreNames.contains('pending_actions')) {
          const actions = db.createObjectStore('pending_actions', { keyPath: 'id' });
          actions.createIndex('by-type', 'type');
        }
      },
    });
  }
  return dbPromise;
}

export async function enqueueGpsSample(
  sample: Omit<PendingGpsSample, 'status' | 'retryCount' | 'createdAt'>
): Promise<void> {
  const db = await getDb();
  if (!db) return;

  await db.put('gps_samples', {
    ...sample,
    status: 'pending',
    retryCount: 0,
    nextAttemptAt: 0,
    createdAt: Date.now(),
  });
}

/**
 * Ambil sampel pending yang siap dikirim, diurutkan menurut capturedAt agar
 * batch mengikuti kronologi perjalanan (bukan urutan insert IndexedDB).
 */
export async function getPendingGpsSamples(tripId: string, limit = 100): Promise<PendingGpsSample[]> {
  const db = await getDb();
  if (!db) return [];

  const tx = db.transaction('gps_samples', 'readonly');
  const index = tx.store.index('by-trip');
  const allForTrip = await index.getAll(tripId);
  const now = Date.now();

  return allForTrip
    .filter((s) => s.status === 'pending' && (!s.nextAttemptAt || s.nextAttemptAt <= now))
    .sort((a, b) => new Date(a.capturedAt).getTime() - new Date(b.capturedAt).getTime())
    .slice(0, limit);
}

export async function markSamplesInFlight(sampleIds: string[]): Promise<void> {
  const db = await getDb();
  if (!db) return;

  const tx = db.transaction('gps_samples', 'readwrite');
  for (const id of sampleIds) {
    const item = await tx.store.get(id);
    if (item) {
      item.status = 'in_flight';
      item.retryCount += 1;
      await tx.store.put(item);
    }
  }
  await tx.done;
}

export async function removeAckedSamples(sampleIds: string[]): Promise<void> {
  const db = await getDb();
  if (!db) return;

  const tx = db.transaction('gps_samples', 'readwrite');
  for (const id of sampleIds) {
    await tx.store.delete(id);
  }
  await tx.done;
}

/**
 * Sampel yang ditolak permanen tidak boleh di-retry tanpa perubahan data.
 * Disimpan agar UI dapat menampilkan "perlu perhatian".
 */
export async function markSamplesRejected(
  samples: Array<{ sampleId: string; reason?: string }>
): Promise<void> {
  const db = await getDb();
  if (!db) return;

  const tx = db.transaction('gps_samples', 'readwrite');
  for (const { sampleId, reason } of samples) {
    const item = await tx.store.get(sampleId);
    if (item) {
      item.status = 'rejected';
      item.rejectedReason = reason || 'Rejected by server';
      item.nextAttemptAt = undefined;
      await tx.store.put(item);
    }
  }
  await tx.done;
}

/**
 * Kembalikan item in_flight menjadi pending dengan exponential backoff + jitter.
 */
export async function resetInFlightSamples(): Promise<void> {
  const db = await getDb();
  if (!db) return;

  const tx = db.transaction('gps_samples', 'readwrite');
  const index = tx.store.index('by-status');
  const inFlight = await index.getAll('in_flight');

  for (const item of inFlight) {
    item.status = 'pending';
    const backoffMs = Math.min(5 * 60 * 1000, 5000 * Math.pow(2, Math.max(0, item.retryCount - 1)));
    item.nextAttemptAt = Date.now() + backoffMs + Math.floor(Math.random() * 1000);
    await tx.store.put(item);
  }
  await tx.done;
}

export async function countPendingSamples(tripId: string): Promise<number> {
  const db = await getDb();
  if (!db) return 0;

  const tx = db.transaction('gps_samples', 'readonly');
  const index = tx.store.index('by-trip');
  const all = await index.getAll(tripId);
  return all.filter((s) => s.status === 'pending' || s.status === 'in_flight').length;
}

export async function countRejectedSamples(tripId: string): Promise<number> {
  const db = await getDb();
  if (!db) return 0;

  const tx = db.transaction('gps_samples', 'readonly');
  const index = tx.store.index('by-trip');
  const all = await index.getAll(tripId);
  return all.filter((s) => s.status === 'rejected').length;
}

export async function getRejectedSamples(tripId: string): Promise<PendingGpsSample[]> {
  const db = await getDb();
  if (!db) return [];
  const tx = db.transaction('gps_samples', 'readonly');
  const all = await tx.store.index('by-trip').getAll(tripId);
  return all.filter((s) => s.status === 'rejected');
}

export async function enqueuePendingAction(
  action: Omit<PendingAction, 'status' | 'retryCount' | 'createdAt'>
): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await db.put('pending_actions', {
    ...action,
    status: 'pending',
    retryCount: 0,
    nextAttemptAt: 0,
    createdAt: Date.now(),
  });
}

export async function getPendingActions(type?: PendingAction['type']): Promise<PendingAction[]> {
  const db = await getDb();
  if (!db) return [];
  const all = await db.getAll('pending_actions');
  const now = Date.now();
  return all
    .filter(
      (a) =>
        (!type || a.type === type) &&
        a.status === 'pending' &&
        (!a.nextAttemptAt || a.nextAttemptAt <= now)
    )
    .sort((a, b) => a.createdAt - b.createdAt);
}

export async function removePendingAction(id: string): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await db.delete('pending_actions', id);
}

export async function resetInFlightActions(): Promise<void> {
  const db = await getDb();
  if (!db) return;
  const all = await db.getAll('pending_actions');
  const tx = db.transaction('pending_actions', 'readwrite');
  for (const action of all) {
    if (action.status === 'in_flight') {
      action.status = 'pending';
      const backoffMs = Math.min(5 * 60 * 1000, 5000 * Math.pow(2, Math.max(0, action.retryCount - 1)));
      action.nextAttemptAt = Date.now() + backoffMs;
      await tx.store.put(action);
    }
  }
  await tx.done;
}

export async function markActionInFlight(id: string): Promise<void> {
  const db = await getDb();
  if (!db) return;
  const action = await db.get('pending_actions', id);
  if (action) {
    action.status = 'in_flight';
    action.retryCount += 1;
    await db.put('pending_actions', action);
  }
}
