'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { apiFetch } from '@/lib/api-client';

export default function RootPage() {
  const router = useRouter();

  useEffect(() => {
    async function checkAuth() {
      try {
        const res = await apiFetch('/me');
        const role = res?.activeMembership?.roleCode;
        if (role === 'driver') {
          router.replace('/my-jobs');
        } else {
          router.replace('/dashboard');
        }
      } catch (err) {
        router.replace('/login');
      }
    }

    checkAuth();
  }, [router]);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-[#0b1120] text-slate-400 text-xs gap-3">
      <div className="w-8 h-8 rounded-full border-2 border-amber-500 border-t-transparent animate-spin" />
      <span>Mengarahkan ke portal FleetOps...</span>
    </div>
  );
}
