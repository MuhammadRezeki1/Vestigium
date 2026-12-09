'use client';

import { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api-client';
import { useToast } from '@/components/ui/notification';
import { useConfirm } from '@/components/ui/confirm-dialog';

type Provider = '9router' | 'openrouter' | 'openai' | 'anthropic' | 'deepseek';
type Row = { provider: Provider; model: string; isActive: boolean; updatedAt: string };
const providers: { id: Provider; name: string; link: string }[] = [
  { id: '9router', name: '9Router', link: 'https://9router.github.io/en/getting-started/quick-start/' },
  { id: 'openrouter', name: 'OpenRouter', link: 'https://openrouter.ai/keys' },
  { id: 'openai', name: 'OpenAI (GPT)', link: 'https://platform.openai.com/api-keys' },
  { id: 'anthropic', name: 'Anthropic (Claude)', link: 'https://console.anthropic.com/settings/keys' },
  { id: 'deepseek', name: 'DeepSeek', link: 'https://platform.deepseek.com/api_keys' },
];

export function AiSettings() {
  const confirm = useConfirm();
  const { success, error } = useToast();
  const [rows, setRows] = useState<Row[]>([]);
  const [provider, setProvider] = useState<Provider>('9router');
  const [model, setModel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [active, setActive] = useState(true);
  const [busy, setBusy] = useState(false);
  const [verifiedProvider, setVerifiedProvider] = useState<Provider | null>(null);

  async function load() {
    const rows = await apiFetch<Row[]>('/ai/providers');
    setRows(rows);
    const current = rows.find((row) => row.isActive);
    if (current) setProvider(current.provider);
  }
  useEffect(() => { load().catch(() => error('Gagal memuat koneksi AI')); }, []);
  useEffect(() => {
    const current = rows.find((row) => row.provider === provider);
    setModel(current?.model ?? '');
    setApiKey('');
    setActive(current?.isActive ?? !rows.some((row) => row.isActive));
  }, [provider, rows]);

  async function save() {
    setBusy(true);
    try {
      await apiFetch(`/ai/providers/${provider}`, { method: 'PUT', body: JSON.stringify({ model: model.trim(), apiKey: apiKey.trim() || undefined, isActive: active }) });
      setVerifiedProvider(null);
      setApiKey('');
      await load();
      success('Koneksi AI tersimpan. API key tidak ditampilkan kembali.');
    } catch (err: any) { error(err.message || 'Gagal menyimpan koneksi AI'); }
    finally { setBusy(false); }
  }

  async function test() {
    setBusy(true);
    try {
      await apiFetch(`/ai/providers/${provider}/test`, { method: 'POST' });
      setVerifiedProvider(provider);
      success('Provider menjawab permintaan uji.');
    } catch (err: any) { setVerifiedProvider(null); error(err.message || 'Koneksi gagal'); }
    finally { setBusy(false); }
  }

  async function remove() {
    if (!await confirm({ message: 'Hapus koneksi dan API key provider ini?', confirmLabel: 'Hapus koneksi', danger: true })) return;
    setBusy(true);
    try { await apiFetch(`/ai/providers/${provider}`, { method: 'DELETE' }); await load(); success('Koneksi dihapus'); }
    catch (err: any) { error(err.message || 'Gagal menghapus koneksi'); }
    finally { setBusy(false); }
  }

  const selected = providers.find((item) => item.id === provider)!;
  const existing = rows.find((row) => row.provider === provider);
  const connected = rows.find((row) => row.isActive);
  return <section className="rounded-xl border border-slate-800 bg-slate-900/80 p-5 space-y-4 text-sm">
    <div><h2 className="font-semibold text-slate-100">Koneksi AI</h2><p className="text-xs text-slate-400 mt-1">Satu provider aktif untuk asisten dan analisis laporan. API key disimpan terenkripsi di server per organisasi.</p></div>
    <div className="rounded-lg border border-slate-700 bg-slate-800/70 p-3 text-slate-200" aria-live="polite">{connected ? <><strong className="text-emerald-300">Provider aktif: {providers.find((item) => item.id === connected.provider)?.name || connected.provider}</strong><span className="ml-2">Model: <strong>{connected.model}</strong></span><span className="ml-2 text-xs text-slate-400">API key tersimpan aman; {verifiedProvider === connected.provider ? 'koneksi berhasil diuji pada sesi ini' : 'tekan Uji koneksi untuk memverifikasi akses'}.</span></> : 'Belum ada provider AI aktif.'}</div>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="space-y-1 text-slate-300">Provider<select value={provider} onChange={(event) => setProvider(event.target.value as Provider)} className="w-full rounded-md border border-slate-700 bg-slate-800 p-2 text-slate-100">{providers.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label className="space-y-1 text-slate-300">Model<input value={model} onChange={(event) => setModel(event.target.value)} placeholder="ID model dari provider" className="w-full rounded-md border border-slate-700 bg-slate-800 p-2 text-slate-100" /></label>
    </div>
    <label className="block space-y-1 text-slate-300">API key {existing && <span className="text-slate-400">(sudah tersimpan; kosongkan jika tidak diganti)</span>}<input type="password" autoComplete="new-password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder="Masukkan API key" className="w-full rounded-md border border-slate-700 bg-slate-800 p-2 text-slate-100" /></label>
    <div className="flex flex-wrap items-center gap-3"><label className="flex items-center gap-2 text-slate-300"><input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} /> Jadikan provider aktif</label><a className="text-amber-400 underline" href={selected.link} target="_blank" rel="noreferrer">Buka halaman API key {selected.name}</a></div>
    <div className="flex flex-wrap gap-2"><button data-confirm-action="" disabled={busy || !model.trim() || (!existing && !apiKey.trim())} onClick={save} className="rounded-md bg-amber-500 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50">Simpan</button><button disabled={busy || !existing} onClick={test} className="rounded-md border border-slate-600 px-4 py-2 text-slate-100 disabled:opacity-50">Uji koneksi</button><button disabled={busy || !existing} onClick={remove} className="rounded-md border border-red-800 px-4 py-2 text-red-300 disabled:opacity-50">Hapus</button></div>
    {provider === 'deepseek' && <p className="text-xs text-slate-400">DeepSeek: gunakan key dari platform.deepseek.com/api_keys dan model <code>deepseek-flash</code>. HTTP 401 berarti key ditolak oleh DeepSeek; setelah mengganti key klik Simpan sebelum Uji koneksi. HTTP 402 berarti saldo API tidak cukup.</p>}
    <p className="text-xs text-slate-400">Uji koneksi mengirim permintaan kecil ke provider dan dapat memakai kuota akun Anda. Asisten hanya mengirim ringkasan metrik; data pribadi, koordinat, dan PDF tidak dikirim.</p>
  </section>;
}
