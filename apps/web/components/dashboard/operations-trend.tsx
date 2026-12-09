'use client';

import { Area, AreaChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

export interface TrendDay { day: string; created: number; completed: number; incidents: number }

export function OperationsTrend({ days, generatedAt, timezone }: { days: TrendDay[]; generatedAt: string; timezone: string }) {
  return <section className="rounded-xl border border-slate-800 bg-slate-900/80 p-5" aria-label="Tren operasi tujuh hari">
    <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
      <div><h2 className="text-base font-semibold text-slate-100">Tren operasi 7 hari</h2><p className="text-xs text-slate-400">Tugas dibuat, tugas selesai, dan insiden yang dilaporkan per hari lokal.</p></div>
      <p className="text-xs text-slate-400">Diperbarui {new Date(generatedAt).toLocaleTimeString('id-ID', { timeZone: timezone })} · otomatis setiap 20 detik</p>
    </div>
    <div className="h-64 w-full" role="img" aria-label={`Grafik tujuh hari: ${days.map((d) => `${d.day}: ${d.created} dibuat, ${d.completed} selesai, ${d.incidents} insiden`).join('; ')}`}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={days} margin={{ top: 8, right: 10, left: -25, bottom: 0 }}>
          <defs>
            <linearGradient id="created-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#f59e0b" stopOpacity={0.28}/><stop offset="100%" stopColor="#f59e0b" stopOpacity={0}/></linearGradient>
          </defs>
          <CartesianGrid stroke="#334155" strokeDasharray="3 5" vertical={false}/>
          <XAxis dataKey="day" tickFormatter={(value: string) => value.slice(5)} stroke="#94a3b8" fontSize={11}/>
          <YAxis allowDecimals={false} stroke="#94a3b8" fontSize={11}/>
          <Tooltip contentStyle={{ background: '#0f172a', borderColor: '#334155', borderRadius: 8, color: '#f8fafc' }} labelFormatter={(value) => `Tanggal ${value}`}/>
          <Legend wrapperStyle={{ fontSize: 12 }}/>
          <Area type="monotone" dataKey="created" name="Dibuat" stroke="#f59e0b" fill="url(#created-fill)" strokeWidth={2} isAnimationActive="auto" animationDuration={650}/>
          <Area type="monotone" dataKey="completed" name="Selesai" stroke="#10b981" fill="transparent" strokeWidth={2} isAnimationActive="auto" animationDuration={650}/>
          <Area type="monotone" dataKey="incidents" name="Insiden" stroke="#fb7185" fill="transparent" strokeWidth={2} isAnimationActive="auto" animationDuration={650}/>
        </AreaChart>
      </ResponsiveContainer>
    </div>
  </section>;
}
