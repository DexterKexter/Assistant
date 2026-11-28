'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { ArrowLeft, Coins, ReceiptText, CalendarDays, UserRound } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { PageHeader, PageActionLink } from '@/components/page-header'
import { StatCard } from '@/components/stat-card'
import { FilterBar, FilterTabs } from '@/components/filter-bar'
import { OperationPopup } from '@/components/operation-popup'
import { MonthlyChart, OperationRows, OP_COLS, type OpRow } from '@/components/operation-list'
import { cpKey, groupCounterparties } from '@/lib/counterparties'
import { money } from '@/lib/accounts'
import { fmtDate } from '@/lib/utils'

// One counterparty (a name on operations): totals per currency, monthly chart and its operations.
export default function CounterpartyPage() {
  const name = decodeURIComponent(useParams<{ name: string }>().name)
  const [rows, setRows] = useState<OpRow[] | null>(null)
  const [filter, setFilter] = useState<'all' | 'income' | 'expense'>('all')
  const [openId, setOpenId] = useState<string | null>(null)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    // ponytail: filtered in the browser by the grouping key (case/spacing-insensitive); a counterparties table when they get ids.
    createClient().from('transactions').select(OP_COLS).order('date', { ascending: false }).order('created_at', { ascending: false }).limit(5000)
      .then(({ data }) => {
        const key = cpKey({ counterparty: name, client: null })
        setRows(((data as unknown as OpRow[]) ?? []).filter(t => cpKey(t) === key))
      })
  }, [name, reload])

  const back = <Link href="/dashboard/finance/counterparties" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-slate-500 hover:text-slate-800"><ArrowLeft className="h-4 w-4" /> Контрагенты</Link>
  if (rows === null) return <div className="space-y-4">{back}<div className="skeleton h-40 w-full rounded-2xl" /></div>
  if (!rows.length) return <div className="space-y-4">{back}<p className="py-14 text-center text-[14px] text-slate-500">Операций с «{name}» нет</p></div>

  const g = groupCounterparties(rows)[0]
  const first = rows[rows.length - 1].date
  const clientId = rows.find(t => t.client_id)?.client_id
  const visible = rows.filter(t => filter === 'all' || t.type === filter)

  return (
    <div className="space-y-5 pb-6">
      {back}
      <PageHeader title={<span className="inline-flex items-center gap-2.5"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-[14px] font-semibold text-slate-600">{g.name.charAt(0).toUpperCase()}</span>{g.name}</span>}
        subtitle={clientId ? 'Клиент в базе' : 'Нет в клиентах'}>
        {clientId && <PageActionLink href={`/dashboard/clients/${clientId}`} icon={UserRound}>Карточка клиента</PageActionLink>}
      </PageHeader>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {g.totals.map(([cur, v]) => <StatCard key={cur} icon={Coins} label={`Итого · ${cur}`} value={money(v, cur)} />)}
        <StatCard icon={ReceiptText} label="Операций" value={g.count} />
        <StatCard icon={CalendarDays} label="Последняя" value={fmtDate(g.last)} hint={first !== g.last ? `первая ${fmtDate(first)}` : undefined} />
      </div>

      {g.totals.map(([cur]) => <MonthlyChart key={cur} rows={rows} currency={cur} />)}

      <div className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white">
        <FilterBar className="border-b border-slate-100 px-4 py-3">
          <FilterTabs label="Тип операции" value={filter} onChange={setFilter} options={[
            { key: 'all', label: 'Все', count: rows.length },
            { key: 'income', label: 'Приходы', count: rows.filter(t => t.type !== 'expense').length },
            { key: 'expense', label: 'Расходы', count: rows.filter(t => t.type === 'expense').length },
          ]} />
        </FilterBar>
        {visible.length ? <OperationRows rows={visible} onOpen={setOpenId} /> : <p className="px-6 py-14 text-center text-[14px] font-medium text-slate-500">Нет операций</p>}
      </div>
      {openId && <OperationPopup id={openId} onClose={() => setOpenId(null)} onChanged={() => setReload(r => r + 1)} />}
    </div>
  )
}
