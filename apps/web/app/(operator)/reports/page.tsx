'use client';

import React, { useEffect, useState } from 'react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from '@/components/ui/table';
import { Pagination, usePagination } from '@/components/ui/pagination';
import { apiFetch } from '@/lib/api-client';
import { useToast } from '@/components/ui/notification';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Play, FileText, CheckCircle2, Clock, Send, Eye, Calendar, Sparkles } from 'lucide-react';

function deliverySummary(run: any): string {
  const labels: Array<[string, string]> = [
    ['read_deliveries', 'dibaca'], ['delivered_deliveries', 'diterima'],
    ['sent_deliveries', 'dikirim'], ['submitted_deliveries', 'diajukan'],
    ['uncertain_deliveries', 'perlu rekonsiliasi'], ['failed_deliveries', 'gagal'],
  ];
  const parts = labels.filter(([key]) => Number(run[key] || 0) > 0).map(([key, label]) => `${run[key]} ${label}`);
  return `${parts.join(' · ') || 'Belum dikirim'} / ${run.total_deliveries || 0}`;
}

export default function OperatorReportsPage() {
  const confirm = useConfirm();
  const { success: toastSuccess, error: toastError } = useToast();
  const [schedules, setSchedules] = useState<any[]>([]);
  const [runs, setRuns] = useState<any[]>([]);
  const [members, setMembers] = useState<any[]>([]);
  const [isExecutingTest, setIsExecutingTest] = useState(false);
  const [reconcilingRunId, setReconcilingRunId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const [canManage, setCanManage] = useState(false);
  const [selectedRecipient, setSelectedRecipient] = useState<Record<string, string>>({});
  const [form, setForm] = useState({
    name: 'Laporan Harian',
    localTime: '09:00',
    timezone: 'Asia/Jakarta',
    weekdays: [1, 2, 3, 4, 5] as number[],
    recipientMembershipIds: [] as string[],
  });

  const loadData = async (manage = canManage) => {
    setIsLoading(true);
    try {
      const [schedRes, runsRes, memberRes] = await Promise.all([
        manage ? apiFetch('/report-schedules') : Promise.resolve([]),
        apiFetch('/report-runs'),
        manage ? apiFetch('/memberships') : Promise.resolve([]),
      ]);
      setSchedules(schedRes?.data || schedRes || []);
      setRuns(runsRes?.data || runsRes || []);
      const memberList = Array.isArray(memberRes?.data) ? memberRes.data : Array.isArray(memberRes) ? memberRes : [];
      setMembers(memberList.filter((m: any) => m.status === 'active'));
    } catch (err: any) {
      console.error('Failed to load reports data:', err);
      toastError(err.message || 'Gagal memuat jadwal dan riwayat laporan');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    apiFetch<{ activeMembership: { roleCode: string } }>('/me').then((profile) => {
      const permitted = ['admin', 'operator'].includes(profile.activeMembership.roleCode);
      setCanManage(permitted);
      return loadData(permitted);
    }).catch((err) => toastError(err.message || 'Gagal memuat akses laporan'));
  }, []);

  const handleTestRun = async (scheduleId: string) => {
    const recipientMembershipId = selectedRecipient[scheduleId];
    const schedule = schedules.find((item) => item.id === scheduleId);
    const recipient = schedule?.recipients?.find((item: any) => item.membershipId === recipientMembershipId);
    if (!recipient || !await confirm({ title: 'Kirim laporan nyata?', message: `PDF dan ringkasan WhatsApp akan dikirim hanya kepada ${recipient.name}. Laporan berisi data hari ini sampai saat pengiriman.`, confirmLabel: 'Kirim sekarang' })) return;
    setIsExecutingTest(true);
    try {
      const result = await apiFetch<{ deliveryStatus: string }>(`/report-schedules/${scheduleId}/test`, { method: 'POST', body: JSON.stringify({ recipientMembershipId, period: 'today' }) });
      await loadData();
      toastSuccess(`PDF dibuat. Status pengiriman WhatsApp: ${result.deliveryStatus}. Periksa riwayat untuk PDF dan status akhir.`);
    } catch (err: any) {
      toastError(err.message || 'Gagal menjalankan laporan');
    } finally {
      setIsExecutingTest(false);
    }
  };

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.weekdays.length || !form.recipientMembershipIds.length) {
      toastError('Pilih minimal satu hari dan satu penerima.');
      return;
    }
    setIsCreating(true);
    try {
      await apiFetch('/report-schedules', {
        method: 'POST',
        body: JSON.stringify({
          name: form.name,
          localTime: form.localTime,
          timezone: form.timezone,
          weekdays: form.weekdays,
          recipientMembershipIds: form.recipientMembershipIds,
          enabled: true,
        }),
      });
      toastSuccess('Jadwal laporan dibuat. Penerima harus berupa anggota aktif.');
      await loadData();
    } catch (err: any) {
      toastError(err.message || 'Gagal membuat jadwal laporan');
    } finally {
      setIsCreating(false);
    }
  };

  const reconcileRun = async (runId: string) => {
    setReconcilingRunId(runId);
    try {
      const result = await apiFetch<{ checked: number; updated: number }>(`/report-runs/${runId}/reconcile`, { method: 'POST' });
      await loadData();
      successToastReconcile(result);
    } catch (err: any) { toastError(err.message || 'Gagal memperbarui status WhatsApp'); }
    finally { setReconcilingRunId(null); }
  };

  const successToastReconcile = (result: { checked: number; updated: number }) => {
    toastSuccess(result.updated > 0 ? 'Status WhatsApp diperbarui dari WAHA.' : result.checked > 0 ? 'Status WhatsApp sudah sesuai dengan WAHA.' : 'Status provider belum tersedia. Jangan kirim ulang saat status masih ambigu.');
  };

  const toggleWeekday = (day: number) => {
    setForm((prev) => ({
      ...prev,
      weekdays: prev.weekdays.includes(day)
        ? prev.weekdays.filter((d) => d !== day)
        : [...prev.weekdays, day].sort(),
    }));
  };

  const toggleRecipient = (id: string) => {
    setForm((prev) => ({
      ...prev,
      recipientMembershipIds: prev.recipientMembershipIds.includes(id)
        ? prev.recipientMembershipIds.filter((r) => r !== id)
        : [...prev.recipientMembershipIds, id],
    }));
  };

  const weekdayNames = ['', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

  const { data: paginatedRuns, pagination, setPage } = usePagination(runs, 6);

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-800 pb-4">
        <h1 className="text-2xl font-bold tracking-tight text-slate-100 flex items-center gap-2">
          <FileText className="w-6 h-6 text-amber-400" />
          <span>Laporan Operasional Otomatis & Distribusi WhatsApp</span>
        </h1>
        <p className="text-xs text-slate-400 mt-1">
          {canManage ? 'Pengaturan jadwal laporan harian armada, snapshot agregasi satu periode, dokumen PDF, dan pengiriman WhatsApp.' : 'Baca riwayat laporan dan dokumen PDF organisasi.'}
        </p>
      </div>

      {/* Create Schedule */}
      {canManage && <Card className="border-slate-800 bg-slate-900/80 backdrop-blur-md">
        <CardHeader className="border-b border-slate-800 pb-3">
          <CardTitle className="text-sm font-bold text-slate-100 flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-amber-400" />
            <span>Buat Jadwal Laporan Baru</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-4">
          <form onSubmit={handleCreateSchedule} className="space-y-3 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div>
                <label className="block text-slate-300 mb-1 font-medium">Nama Jadwal</label>
                <Input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="h-8 text-xs bg-slate-800 border-slate-700 text-slate-100"
                  required
                />
              </div>
              <div>
                <label className="block text-slate-300 mb-1 font-medium">Jam Lokal (HH:mm)</label>
                <Input
                  type="time"
                  value={form.localTime}
                  onChange={(e) => setForm({ ...form, localTime: e.target.value })}
                  className="h-8 text-xs bg-slate-800 border-slate-700 text-slate-100"
                  required
                />
              </div>
              <div>
                <label className="block text-slate-300 mb-1 font-medium">Timezone IANA</label>
                <select
                  value={form.timezone}
                  onChange={(e) => setForm({ ...form, timezone: e.target.value })}
                  className="h-8 w-full rounded-lg border border-slate-700 bg-slate-800 px-2 text-xs text-slate-100"
                >
                  <option value="Asia/Jakarta">Asia/Jakarta</option>
                  <option value="Asia/Makassar">Asia/Makassar</option>
                  <option value="Asia/Jayapura">Asia/Jayapura</option>
                  <option value="Europe/London">Europe/London (DST)</option>
                  <option value="America/New_York">America/New_York (DST)</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-300 mb-1 font-medium">Hari Aktif</label>
                <div className="flex flex-wrap gap-1">
                  {[1, 2, 3, 4, 5, 6, 7].map((day) => (
                    <button
                      key={day}
                      type="button"
                      onClick={() => toggleWeekday(day)}
                      className={`h-8 px-2 rounded border text-[11px] font-semibold ${
                        form.weekdays.includes(day)
                          ? 'bg-amber-500 text-slate-950 border-amber-400'
                          : 'bg-slate-800 text-slate-300 border-slate-700'
                      }`}
                    >
                      {weekdayNames[day]}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label className="block text-slate-300 mb-1 font-medium">
                Penerima Opt-In (anggota aktif)
              </label>
              <div className="flex flex-wrap gap-2">
                {members.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => toggleRecipient(m.id)}
                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] ${
                      form.recipientMembershipIds.includes(m.id)
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                        : 'bg-slate-800 text-slate-300 border-slate-700'
                    }`}
                  >
                    {m.userName} · {m.userPhone || 'tanpa nomor'}
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-slate-500 mt-1">
                Persetujuan dicatat oleh admin. Nomor penerima mengikuti profil user yang terverifikasi.
              </p>
            </div>

            <Button
              type="submit"
              disabled={isCreating}
              className="h-8 text-xs bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold"
            >
              {isCreating ? 'Menyimpan...' : 'Simpan Jadwal'}
            </Button>
          </form>
        </CardContent>
      </Card>}

      {/* Schedules Section */}
      {canManage && <Card className="border-slate-800 bg-slate-900/80 backdrop-blur-md overflow-hidden">
        <CardHeader className="border-b border-slate-800 pb-3">
          <CardTitle className="text-sm font-bold text-slate-100 flex items-center gap-1.5">
            <Clock className="w-4 h-4 text-amber-400" />
            <span>Jadwal Pengiriman Laporan Aktif</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow className="border-slate-800 hover:bg-transparent">
                <TableHead>Nama Jadwal</TableHead>
                <TableHead>Waktu Lokal & Zona</TableHead>
                <TableHead>Hari Pelaksanaan</TableHead>
                <TableHead>Kebijakan Periode</TableHead>
                <TableHead>Penerima Opt-In</TableHead>
                <TableHead className="text-right">Aksi Eksekusi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {schedules.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center py-8 text-xs text-slate-500">
                    Tidak ada jadwal laporan yang dikonfigurasi.
                  </TableCell>
                </TableRow>
              ) : (
                schedules.map((s) => (
                  <TableRow key={s.id} className="border-slate-800 hover:bg-slate-800/40">
                    <TableCell className="font-semibold text-xs text-slate-100">{s.name}</TableCell>
                    <TableCell className="text-xs text-slate-300">
                      <span className="font-mono font-bold text-amber-400">{s.local_time?.substring(0, 5) || '18:00'}</span> ({s.timezone || 'Asia/Jakarta'})
                      {s.nextRunAt && (
                        <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                          Next: {new Date(s.nextRunAt).toLocaleString('id-ID')}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-slate-400">
                      {s.weekdays?.map((d: number) => weekdayNames[d]).join(', ') || 'Senin-Jumat'}
                    </TableCell>
                    <TableCell className="text-xs font-mono text-slate-400">{s.period_policy || 'previous_day'}</TableCell>
                    <TableCell className="text-xs text-slate-300">
                      <span className="font-semibold text-slate-200">{s.recipients?.length || 0}</span> kontak terdaftar
                      <select aria-label={`Penerima uji ${s.name}`} value={selectedRecipient[s.id] || ''} onChange={(event) => setSelectedRecipient((current) => ({ ...current, [s.id]: event.target.value }))} className="mt-1 block w-full rounded border border-slate-700 bg-slate-800 p-1 text-xs text-slate-100">
                        <option value="">Pilih satu penerima</option>
                        {(s.recipients || []).filter((recipient: any) => recipient.optedInAt && !recipient.optedOutAt).map((recipient: any) => <option key={recipient.membershipId} value={recipient.membershipId}>{recipient.name} ({recipient.phone})</option>)}
                      </select>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        data-confirm-action=""
                        onClick={() => handleTestRun(s.id)}
                        disabled={isExecutingTest || !selectedRecipient[s.id]}
                        className="h-7 text-xs border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 font-semibold"
                      >
                        <Play className="w-3 h-3 mr-1 text-amber-400" />
                        {isExecutingTest ? 'Memproses...' : 'Kirim PDF + WA'}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>}

      {/* Report Runs History */}
      <Card className="border-slate-800 bg-slate-900/80 backdrop-blur-md overflow-hidden">
        <CardHeader className="border-b border-slate-800 pb-3 flex flex-row items-center justify-between">
          <CardTitle className="text-sm font-bold text-slate-100 flex items-center gap-1.5">
            <FileText className="w-4 h-4 text-emerald-400" />
            <span>Riwayat Eksekusi Laporan (Report Runs Snapshot)</span>
          </CardTitle>
          <span className="text-xs text-slate-400 font-mono">
            Total Riwayat: <span className="font-bold text-slate-200">{runs.length}</span>
          </span>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow className="border-slate-800 hover:bg-transparent">
                <TableHead>Tanggal Periode</TableHead>
                <TableHead>Nama Jadwal</TableHead>
                <TableHead>Status Run</TableHead>
                <TableHead>Delivery WhatsApp</TableHead>
                <TableHead>Waktu Dibuat</TableHead>
                <TableHead className="text-right">Dokumen PDF</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center py-10 text-xs text-slate-400">
                    Memuat riwayat laporan...
                  </TableCell>
                </TableRow>
              ) : paginatedRuns.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center py-10 text-xs text-slate-500">
                    Belum ada riwayat snapshot laporan yang dihasilkan.
                  </TableCell>
                </TableRow>
              ) : (
                paginatedRuns.map((r) => (
                  <TableRow key={r.id} className="border-slate-800 hover:bg-slate-800/40">
                    <TableCell className="font-mono text-xs font-bold text-slate-200">
                      {new Date(r.period_start_at).toLocaleDateString('id-ID')}
                    </TableCell>
                    <TableCell className="text-xs text-slate-300">{r.schedule_name}</TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          r.status === 'completed'
                            ? 'success'
                            : r.status === 'generated'
                            ? 'default'
                            : r.status === 'partial_failed'
                            ? 'warning'
                            : 'secondary'
                        }
                      >
                        {r.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-slate-300 font-mono">
                      {deliverySummary(r)}
                    </TableCell>
                    <TableCell className="text-xs text-slate-400 font-mono">
                      {new Date(r.created_at).toLocaleString('id-ID')}
                    </TableCell>
                    <TableCell className="text-right">
                      {canManage && (Number(r.submitted_deliveries || 0) + Number(r.sent_deliveries || 0) + Number(r.uncertain_deliveries || 0) > 0) && <button type="button" disabled={reconcilingRunId === r.id} onClick={() => void reconcileRun(r.id)} className="mr-2 rounded border border-slate-600 px-2 py-1 text-xs text-amber-300 disabled:opacity-50">{reconcilingRunId === r.id ? 'Memeriksa...' : 'Perbarui WA'}</button>}
                      <a
                        href={`/api/v1/report-runs/${r.id}/pdf`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <Button size="sm" variant="outline" className="h-7 text-xs border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200">
                          <Eye className="w-3.5 h-3.5 mr-1 text-amber-400" /> Buka PDF
                        </Button>
                      </a>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>

          <Pagination
            totalItems={pagination.totalItems}
            itemsPerPage={pagination.itemsPerPage}
            currentPage={pagination.page}
            onPageChange={setPage}
          />
        </CardContent>
      </Card>
    </div>
  );
}
