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
import { fmtDate } from '@/lib/utils'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Chip } from '@/components/chip'
import { AddPriceButton, PriceDialog } from '@/components/price-dialog'
import { costHints, type CostShip } from '@/lib/cost-hints'

type Ship = CostShip & {
  container_number: string | null; client: { name: string } | null
  arrival_date: string | null; customs_date: string | null; delivery_date: string | null; is_completed: boolean | null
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
      .select('id, container_number, delivery_cost, origin, destination_city, container_size, container_type, client:clients(name), departure_date, arrival_date, customs_date, delivery_date, is_completed')
      .eq('carrier_id', carrierId).order('departure_date', { ascending: false, nullsFirst: true }).order('id').range(from, from + 999)
    out.push(...((data as unknown as Ship[]) ?? []))
    if (!data || data.length < 1000) return out
  }
}

// Past costs of other suppliers on the same route, for the price hints.
async function loadOthers(s: Ship, carrierId: string): Promise<CostShip[]> {
  if (!s.origin || !s.destination_city || !s.container_size) return []
  const { data } = await createClient().from('shipments').select('id, delivery_cost, origin, destination_city, container_size, container_type, departure_date')
    .neq('carrier_id', carrierId).gt('delivery_cost', 0).eq('origin', s.origin).eq('destination_city', s.destination_city).eq('container_size', s.container_size)
    .order('departure_date', { ascending: false }).limit(1000)
  return data ?? []
}

const route = (s: Ship) => [s.origin, s.destination_city].filter(Boolean).join(' → ')
const kind = (s: Ship) => [s.container_size && `${s.container_size} фт`, s.container_type].filter(Boolean).join(' · ')

// Финансы → Поставщики → one supplier: what we owe it. Separate from the carrier dossier on the «Перевозчики» tab.
// Owed once the container reached the KZ border; payments are expense operations to this supplier (lib/supplier-debt).
export default function SupplierFinancePage() {
  const { id } = useParams<{ id: string }>()
  const [name, setName] = useState('')
  const [ships, setShips] = useState<Ship[] | null>(null)
  const [payments, setPayments] = useState<{ date: string; usd: number }[]>([])
  const [show, setShow] = useState<Show>('owed')
  const [search, setSearch] = useState('')
  const [pricing, setPricing] = useState<Ship | null>(null) // the shipment whose cost is being typed in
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
        <StatCard icon={DollarSign} label="Общий долг" value={usd(debt.total)} hint={paid ? `оплачено ${usd(paid)}` : 'оплат нет'} />
        <StatCard icon={Clock} label="Текущий долг" value={usd(debt.current)} hint="с границы" />
      </div>

      {ships && <SupplierChart ships={ships} payments={payments} />}

      <div className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white">
        <FilterBar className="border-b border-slate-100 px-4 py-3">
          <FilterTabs label="Перевозки" value={show} onChange={setShow} options={[
            { key: 'owed', label: 'На границе', count: owed.length },
            { key: 'before', label: 'В пути', count: all.length - owed.length },
            { key: 'all', label: 'Все', count: all.length },
          ]} />
          <SearchInput value={search} onChange={setSearch} placeholder="Контейнер или клиент" />
        </FilterBar>
        {ships === null ? (
          <div className="space-y-2 p-4">{[...Array(4)].map((_, i) => <div key={i} className="skeleton h-12 w-full rounded-lg" />)}</div>
        ) : visible.length === 0 ? (
          <p className="px-6 py-14 text-center text-[14px] font-medium text-slate-500">{q ? 'Ничего не найдено' : 'Перевозок нет'}</p>
        ) : (
          // Phones keep the container, client and price; route, date and status appear as the screen widens.
          <table className="w-full table-fixed text-[13px]">
            <thead>
              <tr className="border-b border-slate-100 text-left text-[12px] text-slate-500 [&>th]:py-2.5 [&>th]:font-medium">
                <th className="w-[148px] pl-4 pr-3 sm:w-[190px]">Контейнер</th>
                <th className="pr-3">Клиент</th>
                <th className="hidden w-[220px] pr-3 xl:table-cell">Маршрут</th>
                <th className="hidden w-[104px] pr-3 lg:table-cell">Отправлен</th>
                <th className="hidden w-[116px] pr-3 sm:table-cell">Статус</th>
                <th className="w-[100px] pr-4 text-right sm:w-[116px]">Цена, $</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visible.map(s => {
                const atBorder = reachedBorder(s)
                return (
                  <tr key={s.id} onClick={() => openShipment(s.id)} className="cursor-pointer hover:bg-slate-50/70">
                    <td className="whitespace-nowrap py-2.5 pl-4 pr-3">
                      <button type="button" onClick={e => { e.stopPropagation(); openShipment(s.id) }} className="font-semibold tabular-nums text-slate-900">{s.container_number || '—'}</button>
                      <span className="block text-[12px] text-slate-400">{kind(s) || '—'}</span>
                    </td>
                    <td className="truncate pr-3 text-slate-700">{s.client?.name || <span className="text-slate-300">—</span>}</td>
                    <td className="hidden truncate pr-3 text-slate-600 xl:table-cell">{route(s) || <span className="text-slate-300">—</span>}</td>
                    <td className="hidden whitespace-nowrap pr-3 tabular-nums text-slate-600 lg:table-cell">{s.departure_date ? fmtDate(s.departure_date) : <span className="text-slate-300">—</span>}</td>
                    <td className="hidden pr-3 sm:table-cell"><Chip tone={atBorder ? 'amber' : 'gray'}>{atBorder ? 'к оплате' : 'до границы'}</Chip></td>
                    <td className="whitespace-nowrap pr-4 text-right font-semibold tabular-nums text-slate-900">
                      {s.delivery_cost ? usd(s.delivery_cost) : <AddPriceButton onClick={() => setPricing(s)} />}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
      {pricing && <PriceDialog title="Цена поставщика" description={`Сколько мы платим ${name}.`} field="delivery_cost" row={pricing}
        detail={[route(pricing), kind(pricing), pricing.departure_date && fmtDate(pricing.departure_date)].filter(Boolean).join(' · ')}
        loadHints={async () => costHints(pricing, all, await loadOthers(pricing, id))} onClose={() => setPricing(null)}
        onSaved={delivery_cost => { setShips(l => l && l.map(x => (x.id === pricing.id ? { ...x, delivery_cost } : x))); setPricing(null) }} />}
    </div>
  )
}
