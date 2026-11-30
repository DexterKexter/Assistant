'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { Container, Truck, DollarSign, Clock } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { FinanceTabs } from '@/components/finance-tabs'
import { PageHeader, PageActionLink } from '@/components/page-header'
import { StatCard } from '@/components/stat-card'
import { FilterBar, FilterTabs, SearchInput } from '@/components/filter-bar'
import { useShipmentModal } from '@/lib/shipment-modal'
import { cpKey } from '@/lib/counterparties'
import { paidUsd, reachedBorder, supplierDebt } from '@/lib/supplier-debt'
import { cn, fmtDate } from '@/lib/utils'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

type Ship = {
  id: string; container_number: string | null; delivery_cost: number | null; client: { name: string } | null
  departure_date: string | null; arrival_date: string | null; customs_date: string | null; delivery_date: string | null; is_completed: boolean | null
}
type Show = 'all' | 'owed' | 'before'

const MONTHS = ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек']
// The month a shipment became owed: when it reached the KZ border (or the first later stage known).
const owedOn = (s: Ship) => s.arrival_date ?? s.customs_date ?? s.delivery_date

// Last 12 months: what became owed to the supplier vs what we paid it.
function SupplierChart({ ships, payments }: { ships: Ship[]; payments: { date: string; usd: number }[] }) {
  const now = new Date()
  const data = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    return {
      name: `${MONTHS[d.getMonth()]}${d.getMonth() === 0 ? ` ${String(d.getFullYear()).slice(2)}` : ''}`,
      Начислено: ships.filter(s => owedOn(s)?.startsWith(key)).reduce((t, s) => t + (s.delivery_cost ?? 0), 0),
      Оплачено: payments.filter(p => p.date.startsWith(key)).reduce((t, p) => t + p.usd, 0),
    }
  })
  return (
    <div className="rounded-2xl border border-slate-200/70 bg-white p-4">
      <p className="mb-3 text-[13px] font-semibold text-slate-900">По месяцам · USD</p>
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={data} barGap={3}>
          <CartesianGrid stroke="#e2e8f0" strokeOpacity={0.8} vertical={false} />
          <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
          <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} width={48} tickFormatter={v => Number(v).toLocaleString('ru-RU', { notation: 'compact' })} />
          <Tooltip cursor={{ fill: '#f1f5f9' }} contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12 }} formatter={v => usd(Number(v))} />
          <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, color: '#64748b' }} />
          <Bar dataKey="Начислено" fill="#cbd5e1" radius={[6, 6, 0, 0]} maxBarSize={18} />
          <Bar dataKey="Оплачено" fill="#6366f1" radius={[6, 6, 0, 0]} maxBarSize={18} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

const usd = (n: number) => `$${Math.round(n).toLocaleString('ru-RU')}`

// All of a carrier's shipments, page by page (the database returns at most 1000 rows per request).
async function loadShipments(carrierId: string): Promise<Ship[]> {
  const out: Ship[] = []
  for (let from = 0; ; from += 1000) {
    const { data } = await createClient().from('shipments')
      .select('id, container_number, delivery_cost, client:clients(name), departure_date, arrival_date, customs_date, delivery_date, is_completed')
      .eq('carrier_id', carrierId).order('departure_date', { ascending: false, nullsFirst: true }).order('id').range(from, from + 999)
    out.push(...((data as unknown as Ship[]) ?? []))
    if (!data || data.length < 1000) return out
  }
}

// Финансы → Поставщики → one supplier: what we owe it. Separate from the carrier dossier on the «Перевозчики» tab.
// Owed once the container reached the KZ border; payments are expense operations to this supplier (lib/supplier-debt).
export default function SupplierFinancePage() {
  const { id } = useParams<{ id: string }>()
  const [name, setName] = useState('')
  const [ships, setShips] = useState<Ship[] | null>(null)
  const [payments, setPayments] = useState<{ date: string; usd: number }[]>([])
  const [show, setShow] = useState<Show>('all')
  const [search, setSearch] = useState('')
  const { openShipment, selectedId } = useShipmentModal()

  useEffect(() => {
    const db = createClient()
    db.from('carriers').select('name').eq('id', id).single().then(async ({ data: c }) => {
      if (!c) return
      setName(c.name)
      const key = cpKey({ counterparty: c.name, client: null })
      const { data: tx } = await db.from('transactions').select('date, amount, currency, account_amount, counterparty, client:clients(name), account:accounts(currency)').eq('type', 'expense')
      setPayments((tx ?? []).filter(t => cpKey(t as never) === key).map(t => ({ date: t.date as string, usd: paidUsd(t as never) })))
    })
    loadShipments(id).then(setShips)
  }, [id, selectedId]) // selectedId: costs or dates may change in the shipment window

  const all = ships ?? []
  const paid = payments.reduce((t, p) => t + p.usd, 0)
  const debt = supplierDebt(all.map(s => ({ delivery_cost: s.delivery_cost, reachedBorder: reachedBorder(s) })), paid)
  const onTheWay = all.filter(s => !(s.delivery_date || s.is_completed)).length
  const owed = all.filter(reachedBorder)
  const q = search.trim().toLowerCase()
  const visible = (show === 'owed' ? owed : show === 'before' ? all.filter(s => !reachedBorder(s)) : all)
    .filter(s => !q || [s.container_number, s.client?.name].some(v => v?.toLowerCase().includes(q)))

  return (
    <div className="space-y-5 pb-6">
      <FinanceTabs />
      <PageHeader title={name || 'Поставщик'} subtitle="Сколько мы должны поставщику">
        <PageActionLink href={`/dashboard/carriers/${id}`}>Досье перевозчика</PageActionLink>
      </PageHeader>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard icon={Container} label="Перевозок" value={all.length} />
        <StatCard icon={Truck} label="В пути" value={onTheWay} />
        <StatCard icon={DollarSign} label="Общая задолженность" value={usd(debt.total)} hint={paid ? `оплачено ${usd(paid)}` : 'оплат нет'} />
        <StatCard icon={Clock} label="Текущая задолженность" value={usd(debt.current)} hint="дошли до границы РК" />
      </div>

      {ships && <SupplierChart ships={ships} payments={payments} />}

      <div className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white">
        <FilterBar className="border-b border-slate-100 px-4 py-3">
          <FilterTabs label="Перевозки" value={show} onChange={setShow} options={[
            { key: 'all', label: 'Все', count: all.length },
            { key: 'owed', label: 'Дошли до границы', count: owed.length },
            { key: 'before', label: 'До границы', count: all.length - owed.length },
          ]} />
          <SearchInput value={search} onChange={setSearch} placeholder="Контейнер или клиент" />
        </FilterBar>
        {ships === null ? (
          <div className="space-y-2 p-4">{[...Array(4)].map((_, i) => <div key={i} className="skeleton h-12 w-full rounded-lg" />)}</div>
        ) : visible.length === 0 ? (
          <p className="px-6 py-14 text-center text-[14px] font-medium text-slate-500">{q ? 'Ничего не найдено' : 'Перевозок нет'}</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {visible.map(s => {
              const atBorder = reachedBorder(s)
              return (
                <li key={s.id}>
                  <button type="button" onClick={() => openShipment(s.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50/70">
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500"><Container className="size-4" aria-hidden="true" /></div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-semibold tabular-nums text-slate-900">{s.container_number || '—'}</p>
                      <p className="truncate text-[12px] text-slate-400">{[s.client?.name, s.departure_date && `отправлен ${fmtDate(s.departure_date)}`].filter(Boolean).join(' · ')}</p>
                    </div>
                    <span className={cn('shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium', atBorder ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-500')}>
                      {atBorder ? 'к оплате' : 'до границы'}
                    </span>
                    <p className={cn('w-[96px] shrink-0 text-right text-[14px] font-semibold tabular-nums', s.delivery_cost == null ? 'text-slate-300' : 'text-slate-900')}>
                      {s.delivery_cost == null ? '—' : usd(s.delivery_cost)}
                    </p>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
