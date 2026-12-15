'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Stamp, Receipt, Wallet, Clock } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { StatCard } from '@/components/stat-card'
import { Chip } from '@/components/chip'
import { FilterBar, FilterTabs } from '@/components/filter-bar'
import { fmtDate } from '@/lib/utils'
import { paidUsd } from '@/lib/supplier-debt'
import { CUSTOMS_CATEGORY, customsAmount, customsDebt, noAmountReason } from '@/lib/customs-debt'

type Row = { id: string; container_number: string | null; release_date: string; weight_tons: number | null; estimate?: number | null; client: { name: string } | null }

const usd = (n: number) => `$${Math.round(n).toLocaleString('ru-RU')}`

// Released containers, page by page (the database returns at most 1000 rows per request), with the grid price for those that have a weight.
export async function loadReleased(): Promise<Row[]> {
  const db = createClient()
  const out: Row[] = []
  for (let from = 0; ; from += 1000) {
    const { data } = await db.from('shipments').select('id, container_number, release_date, weight_tons, client:clients(name)')
      .not('release_date', 'is', null).order('release_date', { ascending: false }).order('id').range(from, from + 999)
    out.push(...((data as unknown as Row[]) ?? []))
    if (!data || data.length < 1000) break
  }
  const missing = out.filter(s => Number(s.weight_tons) > 0).map(s => s.id)
  if (!missing.length) return out
  const { data: est } = await db.rpc('customs_estimates', { ids: missing })
  const byId = new Map((est as { id: string; amount: number }[] | null ?? []).map(e => [e.id, Number(e.amount)]))
  return out.map(s => ({ ...s, estimate: byId.get(s.id) ?? null }))
}

// Долг за растаможку: released containers × grid price by weight, minus expense operations with the «Растаможка» category.
export function CustomsDebt() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [paid, setPaid] = useState(0)
  const [tab, setTab] = useState<'all' | 'sum' | 'none'>('all')

  useEffect(() => {
    loadReleased().then(setRows)
    createClient().from('transactions').select('amount, currency, account_amount, account:accounts(currency)').eq('type', 'expense').eq('category', CUSTOMS_CATEGORY)
      .then(({ data }) => setPaid((data ?? []).reduce((t, x) => t + paidUsd(x as never), 0)))
  }, [])

  const all = rows ?? []
  const { accrued, debt, noAmount } = customsDebt(all, paid)
  const visible = tab === 'all' ? all : all.filter(s => (customsAmount(s) == null) === (tab === 'none'))

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard icon={Stamp} label="Выпущено контейнеров" value={all.length} hint={noAmount ? `${noAmount} без цены` : undefined} />
        <StatCard icon={Receipt} label="Начислено" value={usd(accrued)} hint="по весу и сетке" />
        <StatCard icon={Wallet} label="Оплачено" value={usd(paid)} hint={`расходы «${CUSTOMS_CATEGORY}»`} />
        <StatCard icon={Clock} label="Текущий долг" value={usd(debt)} hint="начислено минус оплаты" />
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white">
        <FilterBar className="border-b border-slate-100 px-4 py-3">
          <FilterTabs label="Выпущенные контейнеры" value={tab} onChange={setTab}
            options={[{ key: 'all', label: 'Все', count: all.length }, { key: 'sum', label: 'С ценой', count: all.length - noAmount }, { key: 'none', label: 'Нет цены', count: noAmount }]} />
        </FilterBar>
        {rows === null ? (
          <div className="space-y-2 p-4">{[...Array(3)].map((_, i) => <div key={i} className="skeleton h-10 w-full rounded-lg" />)}</div>
        ) : visible.length === 0 ? (
          <p className="px-6 py-10 text-center text-[14px] font-medium text-slate-500">{{ all: 'Выпущенных контейнеров пока нет', sum: 'Выпущенных контейнеров с ценой нет', none: 'У всех выпущенных есть цена' }[tab]}</p>
        ) : (
          <ul className="max-h-[420px] divide-y divide-slate-100 overflow-y-auto">
            {visible.map(s => {
              const amount = customsAmount(s)
              return (
                <li key={s.id}>
                  <Link href={`/dashboard/shipments/${s.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50/70">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-mono text-[13px] font-semibold text-slate-900">{s.container_number || 'без номера'}</p>
                      <p className="truncate text-[12px] text-slate-400">{[`выпущен ${fmtDate(s.release_date)}`, Number(s.weight_tons) > 0 && `${Number(s.weight_tons).toLocaleString('ru-RU')} т`, s.client?.name].filter(Boolean).join(' · ')}</p>
                    </div>
                    {amount == null ? <Chip tone="amber">нет цены · {noAmountReason(s)}</Chip>
                      : <p className="shrink-0 text-[14px] font-semibold tabular-nums text-slate-900">{usd(amount)}</p>}
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </>
  )
}
