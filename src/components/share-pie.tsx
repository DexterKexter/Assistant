'use client'

import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'

// Slice colours, checked for colour blindness in this order (the same as on «Сводка»); «Остальные» is always gray.
const SLICES = ['#4f46e5', '#0d9488', '#f59e0b', '#db2777', '#0284c7']
const REST = '#cbd5e1'

// What a total consists of: a ring with the total inside, the five biggest parts and everything else named beside it.
export function SharePie({ title, rows, empty, format }: { title: string; rows: { name: string; sum: number }[]; empty: string; format: (n: number) => string }) {
  const sorted = rows.filter(r => r.sum > 0).sort((a, b) => b.sum - a.sum)
  const all = sorted.reduce((t, r) => t + r.sum, 0)
  const rest = sorted.slice(SLICES.length)
  const slices = [
    ...sorted.slice(0, SLICES.length).map((r, i) => ({ ...r, color: SLICES[i] })),
    ...(rest.length ? [{ name: `Остальные · ${rest.length}`, sum: rest.reduce((t, r) => t + r.sum, 0), color: REST }] : []),
  ]
  const share = (n: number) => { const p = (n / all) * 100; return p < 1 ? '<1%' : `${Math.round(p)}%` }
  return (
    <section className="flex h-full flex-col rounded-2xl border border-slate-200/70 bg-white p-4">
      <h2 className="mb-3 text-[13px] font-semibold text-slate-900">{title}</h2>
      {slices.length === 0 ? <p className="flex flex-1 items-center justify-center py-10 text-[13px] text-slate-500">{empty}</p> : (
        <div className="flex flex-col items-center gap-3 sm:flex-row sm:gap-5">
          <div className="relative size-[180px] shrink-0">
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="font-heading text-[17px] font-bold tabular-nums text-slate-900">{format(all)}</span>
              <span className="text-[12px] text-slate-500">всего</span>
            </div>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart accessibilityLayer={false}>
                <Pie data={slices} dataKey="sum" nameKey="name" innerRadius={62} outerRadius={88} startAngle={90} endAngle={-270} stroke="#fff" strokeWidth={2} isAnimationActive={false}>
                  {slices.map(r => <Cell key={r.name} fill={r.color} />)}
                </Pie>
                <Tooltip wrapperStyle={{ zIndex: 10 }} contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12 }} formatter={v => `${format(Number(v))} · ${share(Number(v))}`} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <ul className="w-full min-w-0 flex-1">
            {slices.map(r => (
              <li key={r.name} className="flex items-center gap-2.5 py-1.5 text-[13px]">
                <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: r.color }} aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate text-slate-700">{r.name}</span>
                <span className="shrink-0 font-semibold tabular-nums text-slate-900">{format(r.sum)}</span>
                <span className="w-9 shrink-0 text-right text-[12px] tabular-nums text-slate-500">{share(r.sum)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
