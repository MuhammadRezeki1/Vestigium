'use client';

import { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api-client';
import type { DriverNavCounts } from './types';

const EMPTY_COUNTS: DriverNavCounts = {
  assigned: null,
  accepted: null,
  inProgress: null,
  completed: null,
};

async function fetchStatusTotal(assignmentStatus: string): Promise<number> {
  const res: any = await apiFetch(
    `/jobs?assignmentStatus=${encodeURIComponent(assignmentStatus)}&limit=1`
  );
  const total = Number(res?.meta?.total);
  return Number.isFinite(total) ? total : 0;
}

/**
 * Badge sidebar hanya diisi dari `meta.total` filter yang sama dengan halaman
 * Tugas Saya. Jika salah satu permintaan gagal, seluruh badge disembunyikan
 * agar tidak menampilkan angka yang tidak dapat dipertanggungjawabkan.
 */
export function useDriverNavCounts(refreshSignal: string): DriverNavCounts {
  const [counts, setCounts] = useState<DriverNavCounts>(EMPTY_COUNTS);

  useEffect(() => {
    let cancelled = false;
    let refreshKey = 0;

    const load = async () => {
      try {
        const [assigned, accepted, inProgress] = await Promise.all([
          fetchStatusTotal('assigned'),
          fetchStatusTotal('accepted'),
          fetchStatusTotal('in_progress'),
        ]);

        if (!cancelled) {
          setCounts({ assigned, accepted, inProgress, completed: null });
        }
      } catch {
        if (!cancelled) setCounts(EMPTY_COUNTS);
      }
    };

    const onJobsChanged = () => {
      refreshKey += 1;
      load();
    };

    load();
    window.addEventListener('fleetops:driver-jobs-changed', onJobsChanged);

    return () => {
      cancelled = true;
      window.removeEventListener('fleetops:driver-jobs-changed', onJobsChanged);
    };
  }, [refreshSignal]);

  return counts;
}
