'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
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
  const router = useRouter()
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
          // On narrow screens the date moves under the container number and the weight is hidden.
          <table className="w-full table-fixed text-[13px]">
            <thead>
              <tr className="border-b border-slate-100 text-left text-[12px] text-slate-500 [&>th]:py-2.5 [&>th]:font-medium">
                <th className="w-[136px] pl-4 pr-3 sm:w-[160px]">Контейнер</th>
                <th className="hidden w-[112px] pr-3 lg:table-cell">Выпущен</th>
                <th className="pr-3">Клиент</th>
                <th className="hidden w-[92px] pr-3 text-right lg:table-cell">Вес, т</th>
                <th className="w-[118px] pr-4 text-right sm:w-[140px]">Цена, $</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visible.map(s => {
                const amount = customsAmount(s), href = `/dashboard/shipments/${s.id}`
                return (
                  <tr key={s.id} onClick={() => router.push(href)} className="h-11 cursor-pointer hover:bg-slate-50/70">
                    <td className="whitespace-nowrap py-2 pl-4 pr-3">
                      <Link href={href} onClick={e => e.stopPropagation()} className="font-mono font-semibold text-slate-900">{s.container_number || 'без номера'}</Link>
                      <span className="block text-[12px] tabular-nums text-slate-400 lg:hidden">{fmtDate(s.release_date)}</span>
                    </td>
                    <td className="hidden whitespace-nowrap pr-3 tabular-nums text-slate-600 lg:table-cell">{fmtDate(s.release_date)}</td>
                    <td className="truncate pr-3 text-slate-600">{s.client?.name ?? <span className="text-slate-300">—</span>}</td>
                    <td className="hidden whitespace-nowrap pr-3 text-right tabular-nums text-slate-600 lg:table-cell">{Number(s.weight_tons) > 0 ? Number(s.weight_tons).toLocaleString('ru-RU') : <span className="text-slate-300">—</span>}</td>
                    <td className="whitespace-nowrap pr-4 text-right font-semibold tabular-nums text-slate-900">{amount == null ? <Chip tone="amber">{noAmountReason(s)}</Chip> : usd(amount)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </>
  )
}
