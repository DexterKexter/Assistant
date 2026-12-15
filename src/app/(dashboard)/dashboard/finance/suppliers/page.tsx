'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useState } from 'react'
import { Truck, Container, Receipt, Clock } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { FinanceTabs } from '@/components/finance-tabs'
import { PageHeader } from '@/components/page-header'
import { StatCard } from '@/components/stat-card'
import { FilterBar, SearchInput } from '@/components/filter-bar'
import Link from 'next/link'
import { fmtDate } from '@/lib/utils'
import { cpKey } from '@/lib/counterparties'
import { paidUsd, reachedBorder, supplierDebt } from '@/lib/supplier-debt'

type Supplier = { id: string; name: string; count: number; last: string | null; current: number; total: number }
type Ship = { carrier_id: string | null; delivery_cost: number | null; departure_date: string | null; created_at: string; arrival_date: string | null; customs_date: string | null; delivery_date: string | null; is_completed: boolean | null }

const MONEY = 'w-[84px] shrink-0 whitespace-nowrap text-right tabular-nums sm:w-[110px]'
const usd = (n: number) => `$${Math.round(n).toLocaleString('ru-RU')}`
const word = (n: number) => { const f = new Intl.PluralRules('ru').select(n); return f === 'one' ? 'перевозка' : f === 'few' ? 'перевозки' : 'перевозок' }

// All shipments' carrier and cost, page by page (the database returns at most 1000 rows per request).
async function loadShipments(): Promise<Ship[]> {
  const out: Ship[] = []
  for (let from = 0; ; from += 1000) {
    const { data } = await createClient().from('shipments').select('carrier_id, delivery_cost, departure_date, created_at, arrival_date, customs_date, delivery_date, is_completed').not('carrier_id', 'is', null).order('id').range(from, from + 999)
    out.push(...(data ?? []))
    if (!data || data.length < 1000) return out
  }
}

// Финансы → Поставщики: the carriers (they supply the containers) with what we owe each: current (reached the KZ border) and total (all).
// A row opens the supplier finance page.
export default function SuppliersPage() {
  const [rows, setRows] = useState<Supplier[] | null>(null)
  const [search, setSearch] = useState('')

  useEffect(() => {
    const db = createClient()
    Promise.all([
      db.from('carriers').select('id, name').order('name'), loadShipments(),
      // Payments to suppliers: expense operations, matched to a supplier by the counterparty name.
      db.from('transactions').select('amount, currency, account_amount, counterparty, client:clients(name), account:accounts(currency)').eq('type', 'expense'),
    ]).then(([{ data: carriers }, ships, { data: tx }]) => {
      const by = new Map<string, Ship[]>()
      for (const s of ships) by.set(s.carrier_id!, [...(by.get(s.carrier_id!) ?? []), s])
      const paidBy = new Map<string, number>()
      for (const t of tx ?? []) paidBy.set(cpKey(t as never), (paidBy.get(cpKey(t as never)) ?? 0) + paidUsd(t as never))
      setRows((carriers ?? []).map(c => {
        const list = by.get(c.id) ?? []
        const last = list.map(s => s.departure_date ?? s.created_at.slice(0, 10)).sort().at(-1) ?? null
        const { current, total } = supplierDebt(list.map(s => ({ delivery_cost: s.delivery_cost, reachedBorder: reachedBorder(s) })), paidBy.get(cpKey({ counterparty: c.name, client: null })) ?? 0)
        return { id: c.id, name: c.name, count: list.length, last, current, total }
      }).sort((a, b) => b.count - a.count))
    })
  }, [])

  const all = rows ?? []
  const q = search.trim().toLowerCase()
  const visible = all.filter(s => !q || s.name.toLowerCase().includes(q))

  return (
    <div className="space-y-5 pb-6">
      <FinanceTabs />
      <PageHeader title="Поставщики" subtitle="Перевозчики: сколько перевозок и сколько мы им должны" />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={Truck} label="Поставщиков" value={all.length} />
        <StatCard icon={Container} label="Перевозок" value={all.reduce((t, s) => t + s.count, 0)} />
        <StatCard icon={Receipt} label="Общий долг" value={usd(all.reduce((t, s) => t + s.total, 0))} hint="и в пути" />
        <StatCard icon={Clock} label="Текущий долг" value={usd(all.reduce((t, s) => t + s.current, 0))} hint="с границы" />
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white">
        <FilterBar className="border-b border-slate-100 px-4 py-3">
          <span className="text-[13px] font-medium text-slate-500">{visible.length} из {all.length}</span>
          <SearchInput value={search} onChange={setSearch} placeholder="Название поставщика" />
        </FilterBar>
        {rows === null ? (
          <div className="space-y-2 p-4">{[...Array(4)].map((_, i) => <div key={i} className="skeleton h-12 w-full rounded-lg" />)}</div>
        ) : visible.length === 0 ? (
          <p className="px-6 py-14 text-center text-[14px] font-medium text-slate-500">{q ? 'Ничего не найдено' : 'Поставщиков пока нет'}</p>
        ) : (
          // Same row as the counterparties list: initial in a square, name + activity, money on the right.
          <>
          <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-2 text-[12px] font-medium text-slate-500">
            <span className="min-w-0 flex-1">Поставщик</span>
            <span className={MONEY}>Текущий долг</span>
            <span className={MONEY}>Общий долг</span>
          </div>
          <ul className="divide-y divide-slate-100">
            {visible.map(s => (
              <li key={s.id}>
                <Link href={`/dashboard/finance/suppliers/${s.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50/70">
                <div className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-[13px] font-semibold text-slate-600 sm:flex">{s.name.charAt(0).toUpperCase()}</div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold text-slate-900">{s.name}</p>
                  <p className="truncate text-[12px] text-slate-400">{s.count ? `${s.count} ${word(s.count)} · последняя ${fmtDate(s.last)}` : 'перевозок нет'}</p>
                </div>
                <p className={`${MONEY} text-[13px] font-semibold text-slate-900 sm:text-[14px]`}>{s.current ? usd(s.current) : <span className="text-slate-300">—</span>}</p>
                <p className={`${MONEY} text-[13px] text-slate-500 sm:text-[14px]`}>{s.total ? usd(s.total) : <span className="text-slate-300">—</span>}</p>
                </Link>
              </li>
            ))}
          </ul>
          </>
        )}
      </div>
    </div>
  )
}
