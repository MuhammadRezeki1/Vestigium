'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiFetch } from '@/lib/api-client';
import { AiSettings } from '@/components/dashboard/ai-settings';
import { WhatsAppConnectionSettings } from '@/components/dashboard/whatsapp-connection-settings';

export default function IntegrationsPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  useEffect(() => { apiFetch<{ activeMembership: { roleCode: string } }>('/me').then((me) => {
    if (me.activeMembership.roleCode === 'admin') setReady(true);
    else router.replace('/dashboard');
  }).catch(() => router.replace('/login')); }, [router]);
  if (!ready) return <p className="text-slate-400">Memeriksa akses integrasi...</p>;
  return <div className="max-w-5xl space-y-6 text-slate-100"><header className="border-b border-slate-800 pb-5"><h1 className="text-2xl font-bold">Koneksi AI & WhatsApp</h1><p className="mt-1 text-sm text-slate-400">Hubungkan WhatsApp pengirim laporan melalui QR dan atur provider AI organisasi.</p></header><WhatsAppConnectionSettings /><AiSettings /></div>;
}
