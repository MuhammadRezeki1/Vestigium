'use client';

import { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api-client';
import { useToast } from '@/components/ui/notification';

type Run = { id: string; schedule_name: string; scheduled_for: string; summary_snapshot: unknown };
type Reply = { answer: string; provider: string; model: string; generatedAt: string };

export default function AiPage() {
  const { error } = useToast();
  const [question, setQuestion] = useState('');
  const [runs, setRuns] = useState<Run[]>([]);
  const [runId, setRunId] = useState('');
  const [reply, setReply] = useState<Reply | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiFetch<{ data: Run[] }>('/report-runs').then((response) => {
      const available = response.data.filter((run) => run.summary_snapshot);
      setRuns(available);
      setRunId(available[0]?.id ?? '');
    }).catch(() => error('Gagal memuat daftar laporan'));
  }, []);

  async function run(endpoint: string, body?: object) {
    setBusy(true);
    setReply(null);
    try {
      const response = await apiFetch<{ data: Reply }>(endpoint, { method: 'POST', body: body ? JSON.stringify(body) : undefined });
      setReply(response.data);
    } catch (err: any) { error(err.message || 'Asisten AI gagal menjawab'); }
    finally { setBusy(false); }
  }

  return <div className="mx-auto max-w-4xl space-y-6 text-slate-100">
    <header><h1 className="text-2xl font-bold">Asisten AI Armada</h1><p className="mt-1 text-sm text-slate-400">Jawaban memakai metrik organisasi dari server. Periksa kembali keputusan operasional sebelum bertindak.</p></header>
    <section className="space-y-3 rounded-xl border border-slate-800 bg-slate-900 p-5">
      <h2 className="font-semibold">Tanyakan kondisi armada</h2>
      <textarea className="min-h-28 w-full rounded-md border border-slate-700 bg-slate-800 p-3 text-sm" maxLength={1000} placeholder="Contoh: Apa yang perlu diprioritaskan hari ini?" value={question} onChange={(event) => setQuestion(event.target.value)} />
      <button disabled={busy || question.trim().length < 3} onClick={() => run('/ai/ask', { question })} className="rounded-md bg-amber-500 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50">Tanya asisten</button>
    </section>
    <section className="space-y-3 rounded-xl border border-slate-800 bg-slate-900 p-5">
      <h2 className="font-semibold">Analisis laporan armada</h2><p className="text-xs text-slate-400">AI menerima metrik dan kualitas data dari snapshot laporan, tanpa nama, nomor, koordinat, atau PDF.</p>
      <select value={runId} onChange={(event) => setRunId(event.target.value)} className="w-full rounded-md border border-slate-700 bg-slate-800 p-2 text-sm"><option value="">Pilih laporan</option>{runs.map((run) => <option value={run.id} key={run.id}>{run.schedule_name} — {new Date(run.scheduled_for).toLocaleString('id-ID')}</option>)}</select>
      <button disabled={busy || !runId} onClick={() => run(`/ai/reports/${runId}/analyze`)} className="rounded-md border border-amber-500 px-4 py-2 font-semibold text-amber-300 disabled:opacity-50">Analisis laporan</button>
    </section>
    {busy && <p role="status" className="text-sm text-slate-400">Menunggu jawaban provider AI…</p>}
    {reply && <section className="rounded-xl border border-slate-700 bg-slate-900 p-5"><div className="mb-3 text-xs text-slate-400">{reply.provider} · {reply.model} · {new Date(reply.generatedAt).toLocaleString('id-ID')}</div><div className="whitespace-pre-wrap text-sm leading-relaxed">{reply.answer}</div></section>}
  </div>;
}
