'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Users, UserRound } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { FinanceTabs } from '@/components/finance-tabs'
import { PageHeader } from '@/components/page-header'
import { StatCard } from '@/components/stat-card'
import { FilterBar, FilterTabs, SearchInput } from '@/components/filter-bar'
import { money } from '@/lib/accounts'
import { groupCounterparties, type Counterparty, type CpTx } from '@/lib/counterparties'
import { cn, fmtDate } from '@/lib/utils'

const ops = (n: number) => new Intl.PluralRules('ru').select(n) === 'one' ? 'операция' : new Intl.PluralRules('ru').select(n) === 'few' ? 'операции' : 'операций'

export default function CounterpartiesPage() {
  const [rows, setRows] = useState<Counterparty[] | null>(null)
  const [filter, setFilter] = useState<'all' | 'clients' | 'other'>('all')
  const [search, setSearch] = useState('')

  useEffect(() => {
    createClient().from('transactions')
      .select('type, amount, currency, account_amount, date, counterparty, client:clients(name), account:accounts(currency)')
      .limit(5000) // ponytail: grouped in the browser, move to a SQL view when history outgrows this
      .then(({ data }) => setRows(groupCounterparties((data as unknown as CpTx[]) ?? [])))
  }, [])

  const all = rows ?? []
  const q = search.trim().toLowerCase()
  const visible = all.filter(c => (filter === 'all' || (filter === 'clients') === c.client) && (!q || c.name.toLowerCase().includes(q)))
  const clients = all.filter(c => c.client).length

  return (
    <div className="space-y-5 pb-6">
      <FinanceTabs />
      <PageHeader title="Контрагенты" />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard icon={Users} label="Контрагентов" value={all.length} />
        <StatCard icon={UserRound} label="Из них клиентов" value={clients} />
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white">
        <FilterBar className="border-b border-slate-100 px-4 py-3">
          <FilterTabs label="Контрагенты" value={filter} onChange={setFilter} options={[
            { key: 'all', label: 'Все', count: all.length },
            { key: 'clients', label: 'Клиенты', count: clients },
            { key: 'other', label: 'Не в базе', count: all.length - clients },
          ]} />
          <SearchInput value={search} onChange={setSearch} placeholder="Имя контрагента" />
        </FilterBar>

        {rows === null ? (
          <div className="space-y-2 p-4">{[...Array(3)].map((_, i) => <div key={i} className="skeleton h-12 w-full rounded-lg" />)}</div>
        ) : visible.length === 0 ? (
          <p className="px-6 py-14 text-center text-[14px] font-medium text-slate-500">{q ? 'Ничего не найдено' : 'Контрагентов пока нет'}</p>
        ) : (
          // Same row as the accounts list: initial in a square, name + activity, money per currency on the right.
          <ul className="divide-y divide-slate-100">
            {visible.map(c => (
              <li key={c.name}>
                <Link href={`/dashboard/finance/counterparties/${encodeURIComponent(c.name)}`} className="flex w-full items-center gap-3 px-4 py-3 hover:bg-slate-50/70">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-[13px] font-semibold text-slate-600">{c.name.charAt(0).toUpperCase()}</div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold text-slate-900">{c.name}</p>
                  <p className="truncate text-[12px] text-slate-400">
                    {[`${c.count} ${ops(c.count)}`, `последняя ${fmtDate(c.last)}`, c.client ? 'клиент' : 'нет в клиентах'].join(' · ')}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  {c.totals.map(([cur, v]) => (
                    <p key={cur} className={cn('text-[14px] font-semibold tabular-nums', v < 0 ? 'text-red-600' : 'text-slate-900')}>{money(v, cur)}</p>
                  ))}
                </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
