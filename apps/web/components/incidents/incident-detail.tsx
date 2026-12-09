'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api-client';
import { useToast } from '@/components/ui/notification';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { ArrowLeft, AlertTriangle, Truck, ClipboardList, User, Clock, Paperclip } from 'lucide-react';

interface IncidentEvent {
  id: string; event_type: string; from_status: string | null; to_status: string;
  note: string | null; actor_name: string | null; created_at: string;
}
interface IncidentAttachment { id: string; mimeType: string; sizeBytes: number; createdAt: string; }
interface IncidentDetail {
  id: string; type: string; type_detail: string | null; severity: string; status: string;
  description: string; created_at: string; updated_at: string; resolved_at: string | null;
  job_id: string | null; job_reference: string | null; job_title: string | null;
  related_vehicle_id: string | null; vehicle_code: string | null; vehicle_plate: string | null;
  reporter_name: string | null; assignee_name: string | null;
  events: IncidentEvent[]; attachments: IncidentAttachment[];
}

function dateTime(value: string | null) {
  return value ? new Date(value).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
}

export function IncidentDetailView({ id, operator }: { id: string; operator: boolean }) {
  const backHref = operator ? '/incidents' : '/my-incidents';
  const { success, error } = useToast();
  const [incident, setIncident] = useState<IncidentDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [canManage, setCanManage] = useState(false);
  useEffect(() => {
    if (!operator) return;
    apiFetch<{ activeMembership: { roleCode: string } }>('/me')
      .then((profile) => setCanManage(['admin', 'operator'].includes(profile.activeMembership.roleCode)))
      .catch(() => setCanManage(false));
  }, [operator]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<IncidentDetail>(`/incidents/${id}`);
      setIncident(data);
      setLoadError('');
    } catch (cause: any) { setLoadError(cause.message || 'Gagal memuat insiden.'); }
    finally { setLoading(false); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  const changeStatus = async (action: 'acknowledge' | 'resolve' | 'reopen') => {
    if (!incident || busy) return;
    const trimmed = note.trim();
    if (action !== 'acknowledge' && (!trimmed || trimmed.length > 500)) {
      error('Catatan wajib diisi, maksimal 500 karakter.'); return;
    }
    setBusy(true);
    try {
      await apiFetch(`/incidents/${incident.id}/${action}`, { method: 'POST', body: JSON.stringify(
        action === 'reopen' ? { reason: trimmed } : { note: trimmed }) });
      setNote('');
      await load();
      success('Status insiden berhasil diperbarui.');
    } catch (cause: any) { error(cause.message || 'Gagal mengubah status insiden.'); }
    finally { setBusy(false); }
  };

  return <div className="mx-auto max-w-5xl space-y-5 text-slate-100">
    <Link href={backHref} className="inline-flex items-center gap-2 text-sm text-sky-300 hover:text-sky-200"><ArrowLeft className="h-4 w-4" /> Kembali ke daftar insiden</Link>
    {loading && <p role="status" className="text-slate-400">Memuat detail insiden...</p>}
    {loadError && <Card className="border-rose-700 bg-rose-950/40"><CardContent className="p-5 text-rose-200">{loadError}</CardContent></Card>}
    {incident && <>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
        <div><h1 className="flex items-center gap-2 text-2xl font-bold"><AlertTriangle className="h-6 w-6 text-rose-400" /> Detail Insiden</h1>
          <p className="mt-1 font-mono text-xs text-slate-400">{incident.id}</p></div>
        <div className="flex gap-2"><Badge variant={incident.status === 'resolved' ? 'success' : incident.status === 'open' ? 'destructive' : 'default'}>{incident.status}</Badge>
          <Badge variant={['critical', 'high'].includes(incident.severity) ? 'destructive' : 'secondary'}>{incident.severity}</Badge></div>
      </div>

      <Card className="border-slate-800 bg-slate-900"><CardContent className="space-y-5 p-5 sm:p-6">
        <div><p className="text-xs uppercase tracking-wide text-slate-400">Jenis kendala</p><p className="mt-1 font-semibold">{incident.type_detail || incident.type}</p></div>
        <div><p className="text-xs uppercase tracking-wide text-slate-400">Deskripsi lengkap</p><p className="mt-1 whitespace-pre-wrap leading-relaxed">{incident.description}</p></div>
        <div className="grid gap-4 border-t border-slate-800 pt-4 sm:grid-cols-2">
          <div className="flex gap-3"><Truck className="h-5 w-5 shrink-0 text-amber-400" /><div><p className="text-xs text-slate-400">Armada</p><p>{incident.vehicle_code ? `${incident.vehicle_code} · ${incident.vehicle_plate || 'Plat belum tersedia'}` : 'Belum ada armada pada saat laporan dibuat'}</p></div></div>
          <div className="flex gap-3"><ClipboardList className="h-5 w-5 shrink-0 text-sky-400" /><div><p className="text-xs text-slate-400">Penugasan</p><p>{incident.job_reference ? `${incident.job_reference} · ${incident.job_title || ''}` : 'Insiden kendaraan langsung'}</p>{operator && incident.job_id && <Link href={`/jobs/${incident.job_id}`} className="text-xs text-sky-300">Buka penugasan</Link>}</div></div>
          <div className="flex gap-3"><User className="h-5 w-5 shrink-0 text-slate-400" /><div><p className="text-xs text-slate-400">Pelapor</p><p>{incident.reporter_name || 'Sistem'}</p></div></div>
          <div className="flex gap-3"><User className="h-5 w-5 shrink-0 text-slate-400" /><div><p className="text-xs text-slate-400">Penangan</p><p>{incident.assignee_name || 'Belum ditugaskan'}</p></div></div>
          <div className="flex gap-3"><Clock className="h-5 w-5 shrink-0 text-slate-400" /><div><p className="text-xs text-slate-400">Dilaporkan</p><p>{dateTime(incident.created_at)}</p></div></div>
          <div className="flex gap-3"><Clock className="h-5 w-5 shrink-0 text-slate-400" /><div><p className="text-xs text-slate-400">Selesai</p><p>{dateTime(incident.resolved_at)}</p></div></div>
        </div>
      </CardContent></Card>

      <Card className="border-slate-800 bg-slate-900"><CardContent className="p-5 sm:p-6">
        <h2 className="mb-3 flex items-center gap-2 font-bold"><Paperclip className="h-4 w-4 text-sky-400" /> Lampiran ({incident.attachments?.length || 0})</h2>
        {incident.attachments?.length ? <div className="flex flex-wrap gap-2">{incident.attachments.map((attachment, index) =>
          <a key={attachment.id} href={`/api/v1/incidents/attachments/${attachment.id}/content`} className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-sky-300 hover:bg-slate-700">
            Unduh {attachment.mimeType.startsWith('video/') ? 'video' : 'foto'} {index + 1} · {(attachment.sizeBytes / 1048576).toFixed(1)} MB
          </a>)}</div> : <p className="text-sm text-slate-400">Tidak ada lampiran.</p>}
      </CardContent></Card>

      <Card className="border-slate-800 bg-slate-900"><CardContent className="p-5 sm:p-6">
        <h2 className="mb-4 font-bold">Riwayat dan catatan tindakan</h2>
        <ol className="space-y-3">{incident.events?.map(event => <li key={event.id} className="border-l-2 border-amber-500/50 pl-4">
          <p className="text-sm font-semibold capitalize">{event.event_type} · {event.to_status}</p>
          <p className="text-xs text-slate-400">{dateTime(event.created_at)} · {event.actor_name || 'Sistem'}</p>
          {event.note && <p className="mt-1 whitespace-pre-wrap text-sm text-slate-200">{event.note}</p>}
        </li>)}</ol>
      </CardContent></Card>

      {operator && canManage && <Card className="border-slate-800 bg-slate-900"><CardContent className="space-y-3 p-5 sm:p-6">
        <h2 className="font-bold">Tindakan operator</h2>
        {incident.status === 'resolved' ? <p className="text-sm text-slate-400">Insiden sudah selesai.</p> : <>
          <label htmlFor="incident-note" className="text-xs text-slate-400">Catatan tindakan {incident.status !== 'open' && '(wajib untuk penyelesaian)'}</label>
          <Input id="incident-note" value={note} maxLength={500} onChange={event => setNote(event.target.value)} placeholder="Tuliskan penanganan insiden" className="border-slate-700 bg-slate-800" />
          <div className="flex flex-wrap gap-2">
            {incident.status === 'open' && <Button type="button" data-confirm-action="" disabled={busy} onClick={() => changeStatus('acknowledge')}>Terima insiden</Button>}
            <Button type="button" data-confirm-action="" disabled={busy || !note.trim()} onClick={() => changeStatus('resolve')} className="bg-emerald-600 hover:bg-emerald-500">Selesaikan insiden</Button>
          </div>
        </>}
      </CardContent></Card>}
    </>}
  </div>;
}
