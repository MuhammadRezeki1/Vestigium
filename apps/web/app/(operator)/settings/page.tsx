'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api-client';
import { useToast } from '@/components/ui/notification';

type Member = { id: string; userName: string; userEmail: string; userPhone: string | null; roleCode: string; status: string };
const phonePattern = /^\+[1-9]\d{7,14}$/;

export default function SettingsPage() {
  const { success, error } = useToast();
  const [members, setMembers] = useState<Member[]>([]);
  const [admin, setAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Member | null>(null);
  const [phone, setPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  async function load() {
    try { setMembers(await apiFetch<Member[]>('/memberships')); }
    catch (err: any) { error(err.message || 'Gagal memuat pengguna'); }
    finally { setLoading(false); }
  }
  useEffect(() => {
    apiFetch<{ activeMembership: { roleCode: string } }>('/me').then((me) => setAdmin(me.activeMembership.roleCode === 'admin')).catch(() => {});
    load();
  }, []);
  async function saveConsent(event: FormEvent) {
    event.preventDefault();
    if (!selected || !phonePattern.test(phone.trim())) { error('Nomor WhatsApp harus dalam format E.164, misalnya +6281234567890'); return; }
    setSubmitting(true);
    try {
      await apiFetch(`/report-recipients/${selected.id}/consent`, { method: 'POST', body: JSON.stringify({ phoneE164: phone.trim(), consentSource: 'admin_recorded' }) });
      success('Izin penerimaan laporan WhatsApp tercatat'); setSelected(null); setPhone('');
    } catch (err: any) { error(err.message || 'Gagal menyimpan izin penerima'); }
    finally { setSubmitting(false); }
  }
  return <div className="space-y-6 text-slate-100">
    <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-5"><div><h1 className="text-2xl font-bold">Pengguna & Akses</h1><p className="mt-1 text-sm text-slate-400">Kelola anggota organisasi dan izin menerima laporan WhatsApp.</p></div>{admin && <Link href="/users/new" className="rounded-lg bg-amber-500 px-4 py-2 font-semibold text-slate-950 hover:bg-amber-400">Tambah pengguna</Link>}</header>
    <section className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900"><table className="w-full text-left text-sm"><thead className="border-b border-slate-800 text-slate-400"><tr><th className="p-4">Nama</th><th className="p-4">Email login</th><th className="p-4">Telepon</th><th className="p-4">Peran</th><th className="p-4">Status</th><th className="p-4">Laporan WA</th></tr></thead><tbody>{loading ? <tr><td colSpan={6} className="p-6 text-center text-slate-400">Memuat pengguna...</td></tr> : members.length === 0 ? <tr><td colSpan={6} className="p-6 text-center text-slate-400">Belum ada pengguna.</td></tr> : members.map((member) => <tr key={member.id} className="border-b border-slate-800/70"><td className="p-4 font-medium">{member.userName}</td><td className="p-4">{member.userEmail}</td><td className="p-4">{member.userPhone || '—'}</td><td className="p-4 capitalize">{member.roleCode}</td><td className="p-4 capitalize">{member.status}</td><td className="p-4">{admin && <button type="button" onClick={() => { setSelected(member); setPhone(member.userPhone || '+62'); }} className="rounded-lg border border-slate-600 px-3 py-1.5 text-amber-300 hover:bg-slate-800">Catat izin</button>}</td></tr>)}</tbody></table></section>
    <p className="text-sm text-slate-400">Izin ini mencatat persetujuan pemilik nomor untuk menerima ringkasan dan PDF laporan armada melalui WhatsApp. Pastikan pemilik nomor telah memberi izin sebelum menyimpannya.</p>
    {selected && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4"><form onSubmit={saveConsent} className="w-full max-w-md space-y-4 rounded-xl border border-slate-700 bg-slate-900 p-6 shadow-2xl"><h2 className="text-lg font-bold">Izin laporan WhatsApp</h2><p className="text-sm text-slate-300">Catat izin dari {selected.userName} untuk menerima laporan armada via WhatsApp.</p><label className="block text-sm">Nomor WhatsApp (E.164)<input required value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+6281234567890" className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-800 p-2" /></label><div className="flex justify-end gap-3"><button type="button" onClick={() => setSelected(null)} className="rounded-lg border border-slate-600 px-4 py-2">Batal</button><button disabled={submitting} className="rounded-lg bg-amber-500 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50">{submitting ? 'Menyimpan...' : 'Simpan izin'}</button></div></form></div>}
  </div>;
}
