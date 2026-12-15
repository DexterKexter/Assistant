'use client'

import { ArrowDownLeft, ArrowUpRight, Send } from 'lucide-react'
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts'
import { money } from '@/lib/accounts'
import { cn, fmtDate } from '@/lib/utils'

// One operation row as every finance screen lists it (Операции, счёт, контрагент).
export const OP_COLS = 'id, type, amount, currency, rate, account_amount, counterparty, source, description, category, date, account_id, client_id, client:clients(name), account:accounts(name, currency)'
export type OpRow = {
  id: string; type: string; amount: number; currency: string; rate: number | string | null; account_amount: number | string | null
  counterparty: string | null; source: string | null; description: string | null; category: string | null; date: string
  account_id: string | null; client_id: string | null
  client: { name: string } | null; account: { name: string; currency: string } | null
}
// What hit the account, in the account's currency; old rows without an account fall back to the typed amount.
export const booked = (t: OpRow) => ({ value: Number(t.account_amount ?? t.amount), currency: t.account?.currency ?? t.currency })

export function OperationRows({ rows, onOpen }: { rows: OpRow[]; onOpen: (id: string) => void }) {
  return (
    <ul className="divide-y divide-slate-100">
      {rows.map(t => {
        const { value, currency } = booked(t)
        const expense = t.type === 'expense'
        const Icon = expense ? ArrowUpRight : ArrowDownLeft
        return (
          <li key={t.id}><button type="button" onClick={() => onOpen(t.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50/70">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100"><Icon className="h-4 w-4 text-slate-600" aria-label={expense ? 'Расход' : 'Приход'} /></div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold text-slate-900">{t.counterparty || t.client?.name || t.description || t.category || '—'}</p>
              <p className="flex items-center gap-1 text-[12px] text-slate-400">
                <span className="truncate">{[fmtDate(t.date), t.account?.name, t.category].filter(Boolean).join(' · ')}</span>
                {t.source === 'telegram' && <Send className="h-3 w-3 shrink-0" aria-label="Из Telegram" />}
              </p>
            </div>
            <div className="shrink-0 text-right">
              <p className={cn('text-[14px] font-semibold tabular-nums', expense ? 'text-red-600' : 'text-emerald-600')}>{expense ? '−' : '+'}{money(value, currency)}</p>
              {currency !== t.currency && <p className="text-[12px] tabular-nums text-slate-400">{money(t.amount, t.currency)}{t.rate ? ` × ${Number(t.rate)}` : ''}</p>}
            </div>
          </button></li>
        )
      })}
    </ul>
  )
}

const MONTHS = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']

// Incomes and expenses by month for the last 6 months, in one currency (an account has one; a counterparty may have several).
export function MonthlyChart({ rows, currency }: { rows: OpRow[]; currency: string }) {
  const now = new Date()
  const data = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - 5 + i, 1)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    let inc = 0, exp = 0
    for (const t of rows) {
      const b = booked(t)
      if (b.currency !== currency || !t.date.startsWith(key)) continue
      if (t.type === 'expense') exp += b.value; else inc += b.value
    }
    return { name: MONTHS[d.getMonth()], Приход: inc, Расход: exp }
  })
  return (
    <div className="rounded-2xl border border-slate-200/70 bg-white p-4">
      <p className="mb-3 text-[13px] font-semibold text-slate-900">По месяцам · {currency}</p>
      <ResponsiveContainer width="100%" height={200}>
        <BarChart data={data} barGap={4}>
          <CartesianGrid stroke="#e2e8f0" strokeOpacity={0.8} vertical={false} />
          <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
          <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} width={48}
            tickFormatter={v => Number(v).toLocaleString('ru-RU', { notation: 'compact' })} />
          <Tooltip cursor={{ fill: '#f1f5f9' }} contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12 }} formatter={v => money(Number(v), currency)} />
          <Bar dataKey="Приход" fill="#10b981" radius={[6, 6, 0, 0]} maxBarSize={22} />
          <Bar dataKey="Расход" fill="#ef4444" radius={[6, 6, 0, 0]} maxBarSize={22} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
