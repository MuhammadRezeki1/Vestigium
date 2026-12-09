'use client';

import { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api-client';

type SessionStatus = { status: string; phoneE164: string | null };
type QrImage = { imageDataUrl: string };

export function WhatsAppConnectionSettings() {
  const [status, setStatus] = useState('MEMUAT');
  const [phone, setPhone] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let mounted = true;
    async function refresh() {
      try {
        const session = await apiFetch<SessionStatus>('/whatsapp/connection');
        if (!mounted) return;
        setStatus(session.status);
        setPhone(session.phoneE164);
        setError('');
        if (session.status === 'SCAN_QR_CODE') {
          try {
            const image = await apiFetch<QrImage>('/whatsapp/connection/qr');
            if (mounted) setQr(image.imageDataUrl);
          } catch {
            if (mounted) setQr(null);
          }
        } else setQr(null);
      } catch (cause: any) {
        if (mounted) {
          setError(cause.message || 'Gagal membaca status WhatsApp');
          setQr(null);
        }
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 5000);
    return () => { mounted = false; window.clearInterval(timer); };
  }, []);

  async function connect() {
    setBusy(true);
    setError('');
    try {
      const result = await apiFetch<SessionStatus>('/whatsapp/connection/connect', { method: 'POST' });
      setStatus(result.status);
      setPhone(result.phoneE164);
      setQr(null);
    } catch (cause: any) {
      setError(cause.message || 'Gagal menjalankan sesi WhatsApp');
    } finally {
      setBusy(false);
    }
  }

  return <section className="rounded-xl border border-slate-800 bg-slate-900/80 p-5 space-y-4 text-sm" aria-label="Koneksi WhatsApp">
    <div>
      <h2 className="font-semibold text-slate-100">Hubungkan WhatsApp</h2>
      <p className="mt-1 text-xs text-slate-400">Pindai QR di sini dengan akun WhatsApp pengirim laporan. QR dan status diperbarui otomatis.</p>
    </div>
    <div className="flex flex-wrap items-center gap-3">
      <span className="rounded-full border border-slate-700 px-3 py-1 text-slate-200" aria-live="polite">Status: {status}</span>
      {status === 'WORKING' && <span className="rounded-full border border-emerald-700 bg-emerald-950/30 px-3 py-1 text-emerald-200" aria-live="polite">Nomor pengirim: {phone || 'Nomor belum tersedia dari WAHA'}</span>}
      <button type="button" data-confirm-action="" onClick={connect} disabled={busy || status === 'WORKING' || status === 'STARTING'} className="rounded-md bg-amber-500 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50">
        {busy ? 'Memulai...' : status === 'FAILED' ? 'Buat QR baru' : 'Hubungkan WhatsApp'}
      </button>
    </div>
    {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
    {status === 'SCAN_QR_CODE' && (qr
      ? <div className="inline-block rounded-xl bg-white p-3"><img src={qr} width={280} height={280} alt="QR untuk menautkan akun WhatsApp" /></div>
      : <p className="text-xs text-slate-400">Menunggu QR terbaru...</p>)}
    {status === 'SCAN_QR_CODE' && <p className="text-xs text-slate-300">Di ponsel: WhatsApp → Perangkat tertaut → Tautkan perangkat, lalu pindai QR ini.</p>}
    {status === 'WORKING' && <p className="text-xs text-emerald-300">WhatsApp terhubung dan siap mengirim laporan kepada penerima yang menyetujui.</p>}
  </section>;
}
