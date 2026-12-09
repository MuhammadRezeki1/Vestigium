'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { UpdateMemberPhoneSchema } from '@fleetops/contracts';
import { apiFetch } from '@/lib/api-client';
import { useToast } from '@/components/ui/notification';

type Member = { id: string; userName: string; userEmail: string; userPhone: string | null; roleCode: string; status: string };

function normalizePhone(value: string) {
  const compact = value.replace(/[\s()-]/g, '');
  return compact.startsWith('0') ? `+62${compact.slice(1)}` : compact;
}

export default function SettingsPage() {
  const { success, error } = useToast();
  const [members, setMembers] = useState<Member[]>([]);
  const [admin, setAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [phoneDraft, setPhoneDraft] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    try { setMembers(await apiFetch<Member[]>('/memberships')); }
    catch (cause: any) { error(cause.message || 'Gagal memuat pengguna'); }
    finally { setLoading(false); }
  }
  useEffect(() => {
    apiFetch<{ activeMembership: { roleCode: string } }>('/me')
      .then((me) => setAdmin(me.activeMembership.roleCode === 'admin'))
      .catch(() => {});
    void load();
  }, []);

  async function savePhone(member: Member) {
    const parsed = UpdateMemberPhoneSchema.safeParse({ phoneE164: normalizePhone(phoneDraft) });
    if (!parsed.success) { error('Nomor tidak valid. Contoh: 081266104300 atau +6281266104300'); return; }
    setBusy(true);
    try {
      const result = await apiFetch<{ consentRequiresRenewal: boolean }>(`/memberships/${member.id}/phone`, {
        method: 'PATCH', body: JSON.stringify(parsed.data),
      });
      setEditingId(null);
      await load();
      success(result.consentRequiresRenewal ? 'Nomor tersimpan. Catat ulang izin WA sebelum mengirim laporan.' : 'Nomor tersimpan.');
    } catch (cause: any) { error(cause.message || 'Gagal menyimpan nomor'); }
    finally { setBusy(false); }
  }

  async function recordConsent(member: Member) {
    if (!member.userPhone) { error('Simpan nomor pengguna terlebih dahulu'); return; }
    setBusy(true);
    try {
      await apiFetch(`/report-recipients/${member.id}/consent`, {
        method: 'POST',
        body: JSON.stringify({ phoneE164: member.userPhone, consentSource: 'admin_recorded' }),
      });
      success(`Izin laporan WhatsApp untuk ${member.userName} tercatat`);
    } catch (cause: any) { error(cause.message || 'Gagal mencatat izin WA'); }
    finally { setBusy(false); }
  }

  return <div className="space-y-6 text-slate-100">
    <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-5">
      <div><h1 className="text-2xl font-bold">Pengguna & Akses</h1><p className="mt-1 text-sm text-slate-400">Kelola nomor pengguna dan izin menerima laporan WhatsApp.</p></div>
      {admin && <Link href="/users/new" className="rounded-lg bg-amber-500 px-4 py-2 font-semibold text-slate-950 hover:bg-amber-400">Tambah pengguna</Link>}
    </header>
    <section className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-slate-800 text-slate-400"><tr><th className="p-4">Nama</th><th className="p-4">Email login</th><th className="p-4">Nomor WhatsApp</th><th className="p-4">Peran</th><th className="p-4">Status</th><th className="p-4">Izin laporan</th></tr></thead>
        <tbody>
          {loading ? <tr><td colSpan={6} className="p-6 text-center text-slate-400">Memuat pengguna...</td></tr>
            : members.length === 0 ? <tr><td colSpan={6} className="p-6 text-center text-slate-400">Belum ada pengguna.</td></tr>
            : members.map((member) => <tr key={member.id} className="border-b border-slate-800/70">
              <td className="p-4 font-medium">{member.userName}</td>
              <td className="p-4">{member.userEmail}</td>
              <td className="min-w-64 p-4">{editingId === member.id ? <div className="flex items-center gap-2">
                <input type="tel" aria-label={`Nomor WhatsApp ${member.userName}`} value={phoneDraft} onChange={(event) => setPhoneDraft(event.target.value)} placeholder="081266104300" className="min-w-0 flex-1 rounded-lg border border-slate-600 bg-slate-800 px-2 py-1.5" />
                <button type="button" data-confirm-action="" disabled={busy} onClick={() => void savePhone(member)} className="text-amber-300 disabled:opacity-50">Simpan</button>
                <button type="button" onClick={() => setEditingId(null)} className="text-slate-400">Batal</button>
              </div> : <div className="flex items-center gap-2"><span>{member.userPhone || '—'}</span>{admin && <button type="button" onClick={() => { setEditingId(member.id); setPhoneDraft(member.userPhone || ''); }} className="text-amber-300 hover:underline">Edit</button>}</div>}</td>
              <td className="p-4 capitalize">{member.roleCode}</td><td className="p-4 capitalize">{member.status}</td>
              <td className="p-4">{admin && <button type="button" data-confirm-action="" disabled={busy || !member.userPhone} onClick={() => void recordConsent(member)} className="rounded-lg border border-slate-600 px-3 py-1.5 text-amber-300 hover:bg-slate-800 disabled:opacity-50">Catat izin</button>}</td>
            </tr>)}
        </tbody>
      </table>
    </section>
    <p className="text-sm text-slate-400">Setelah nomor berubah, izin lama berhenti berlaku. Klik “Catat izin” hanya jika pemilik nomor baru telah menyetujui penerimaan ringkasan dan PDF laporan. Pengguna juga harus terdaftar pada jadwal laporan.</p>
  </div>;
}
