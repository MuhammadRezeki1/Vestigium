'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { RegisterMemberSchema, type RegisterMemberDto } from '@fleetops/contracts';
import { apiFetch } from '@/lib/api-client';
import { useToast } from '@/components/ui/notification';

const inputStyle = 'mt-1 w-full rounded-lg border border-slate-700 bg-slate-800 p-3 text-slate-100';
export default function NewUserPage() {
  const router = useRouter();
  const { success, error } = useToast();
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<RegisterMemberDto>({ name: '', email: '', password: '', phone: '', roleCode: 'driver' });
  useEffect(() => { apiFetch<{ activeMembership: { roleCode: string } }>('/me').then((me) => {
    if (me.activeMembership.roleCode === 'admin') setReady(true);
    else router.replace('/dashboard');
  }).catch(() => router.replace('/login')); }, [router]);
  function update(key: keyof RegisterMemberDto, value: string) { setForm((current) => ({ ...current, [key]: value })); }
  async function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = RegisterMemberSchema.safeParse(form);
    if (!parsed.success) { error(parsed.error.issues[0]?.message || 'Periksa data pengguna'); return; }
    setBusy(true);
    try { await apiFetch('/memberships', { method: 'POST', body: JSON.stringify(parsed.data) }); success('Pengguna berhasil dibuat'); router.push('/settings'); }
    catch (err: any) { error(err.message || 'Gagal membuat pengguna'); }
    finally { setBusy(false); }
  }
  if (!ready) return <p className="text-slate-400">Memeriksa akses pengguna...</p>;
  return <div className="mx-auto max-w-2xl space-y-6 text-slate-100"><header><Link href="/settings" className="text-sm text-amber-300 hover:underline">← Kembali ke pengguna</Link><h1 className="mt-3 text-2xl font-bold">Tambah pengguna</h1><p className="mt-1 text-sm text-slate-400">Akun baru langsung masuk ke organisasi Anda. Gunakan email yang belum terdaftar.</p></header>
    <form onSubmit={submit} className="space-y-5 rounded-xl border border-slate-800 bg-slate-900 p-6">
      <label className="block text-sm">Nama lengkap *<input required minLength={2} maxLength={120} autoComplete="name" value={form.name} onChange={(e) => update('name', e.target.value)} className={inputStyle} /></label>
      <label className="block text-sm">Email login *<input required type="email" maxLength={254} autoComplete="off" value={form.email} onChange={(e) => update('email', e.target.value)} className={inputStyle} /></label>
      <label className="block text-sm">Kata sandi *<input required type="password" minLength={8} maxLength={128} autoComplete="new-password" value={form.password} onChange={(e) => update('password', e.target.value)} className={inputStyle} /><span className="mt-1 block text-xs text-slate-400">Minimal 8 karakter. Berikan kata sandi kepada pengguna lewat saluran privat.</span></label>
      <label className="block text-sm">Nomor telepon (opsional)<input type="tel" placeholder="+6281234567890" value={form.phone || ''} onChange={(e) => update('phone', e.target.value)} className={inputStyle} /><span className="mt-1 block text-xs text-slate-400">Gunakan format internasional E.164.</span></label>
      <label className="block text-sm">Peran *<select value={form.roleCode} onChange={(e) => update('roleCode', e.target.value)} className={inputStyle}><option value="driver">Pengemudi</option><option value="operator">Operator</option><option value="viewer">Viewer</option><option value="admin">Admin</option></select></label>
      <div className="flex justify-end gap-3"><Link href="/settings" className="rounded-lg border border-slate-600 px-4 py-2">Batal</Link><button disabled={busy} type="submit" className="rounded-lg bg-amber-500 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50">{busy ? 'Menyimpan...' : 'Buat pengguna'}</button></div>
    </form>
  </div>;
}
