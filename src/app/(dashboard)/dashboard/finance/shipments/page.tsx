'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useState } from 'react'
import { createElement } from 'react'
import { Container, Wallet, Receipt, TrendingUp, Ship, Stamp, Truck, CirclePlus } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { FinanceTabs } from '@/components/finance-tabs'
import { PageHeader } from '@/components/page-header'
import { StatCard } from '@/components/stat-card'
import { FilterBar, FilterTabs, SearchInput } from '@/components/filter-bar'
import { hidesCosts } from '@/lib/hidden-costs'
import { useProfile } from '@/lib/useProfile'
import { useShipmentModal } from '@/lib/shipment-modal'
import { shipmentMargin, type MarginRow } from '@/lib/shipment-margin'
import { cn } from '@/lib/utils'

type Row = MarginRow & {
  id: string; container_number: string | null; delivery_date: string | null; client: { name: string } | null
  origin: string | null; port: string | null; via: string | null; destination_station: string | null; destination_city: string | null
  customs_est?: boolean // customs_cost was not typed in and comes from the «Растаможка» grid
}
type Period = 'all' | 'month' | 'prev' | 'year'
type Show = 'all' | 'priced' | 'unpriced'

const COLS = 'id, container_number, delivery_date, client:clients(name), origin, port, via, destination_station, destination_city, delivery_cost, customs_cost, truck_cost, additional_cost, price'
type MoneyKey = 'delivery_cost' | 'customs_cost' | 'truck_cost' | 'additional_cost' | 'price' | 'left'
const CLOSED: MoneyKey[] = ['customs_cost', 'truck_cost', 'left'] // not for managers; «Остаётся» would give the costs away
const ALL_MONEY: [MoneyKey, string, typeof Ship][] = [['delivery_cost', 'Перевозка', Ship], ['customs_cost', 'Растаможка', Stamp], ['truck_cost', 'Авто', Truck], ['additional_cost', 'Доп.', CirclePlus], ['price', 'Цена', Wallet], ['left', 'Остаётся', TrendingUp]]
const usd = (n: number) => `${n < 0 ? '−' : ''}$${Math.abs(Math.round(n)).toLocaleString('ru-RU')}`
// First day of this month / last month / this year as YYYY-MM-DD.
const since = (p: Period) => {
  const d = new Date()
  if (p === 'year') return `${d.getFullYear()}-01-01`
  return new Date(d.getFullYear(), d.getMonth() - (p === 'prev' ? 1 : 0), 1).toLocaleDateString('sv-SE')
}

// The database returns at most 1000 rows per request: read page by page.
async function loadDelivered(period: Period, costs: boolean): Promise<Row[]> {
  const out: Row[] = []
  for (let from = 0; ; from += 1000) {
    let q = createClient().from('shipments').select(costs ? COLS : COLS.replace('customs_cost, truck_cost, ', '')).not('delivery_date', 'is', null)
      .order('delivery_date', { ascending: false }).order('id').range(from, from + 999)
    if (period !== 'all') q = q.gte('delivery_date', since(period))
    if (period === 'prev') q = q.lt('delivery_date', since('month'))
    const { data } = await q
    out.push(...((data as unknown as Row[]) ?? []))
    if (!data || data.length < 1000) break
  }
  // Customs not typed in: take it from the grid by the shipment card and net weight (computed in the database).
  if (!costs) return out
  const missing = out.filter(s => s.customs_cost == null).map(s => s.id)
  if (!missing.length) return out
  const { data: est } = await createClient().rpc('customs_estimates', { ids: missing })
  const byId = new Map((est as { id: string; amount: number }[] | null ?? []).map(e => [e.id, Number(e.amount)]))
  return out.map(s => (byId.has(s.id) ? { ...s, customs_cost: byId.get(s.id)!, customs_est: true } : s))
}

// Финансы → Перевозки: delivered shipments, what they cost us and what is left from the client's price.
export default function FinanceShipmentsPage() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [period, setPeriod] = useState<Period>('month')
  const [show, setShow] = useState<Show>('all')
  const [search, setSearch] = useState('')
  const { openShipment, selectedId } = useShipmentModal()

  const { profile } = useProfile()
  const role = profile?.role, costs = !!role && !hidesCosts(role)
  const MONEY = ALL_MONEY.filter(([k]) => costs || !CLOSED.includes(k))

  useEffect(() => { if (role) loadDelivered(period, !hidesCosts(role)).then(setRows) }, [period, selectedId, role]) // selectedId: costs may change in the shipment window

  const q = search.trim().toLowerCase()
  const found = (rows ?? []).filter(s => !q || [s.container_number, s.client?.name].some(v => v?.toLowerCase().includes(q)))
  const priced = found.filter(s => s.price != null)
  const visible = show === 'priced' ? priced : show === 'unpriced' ? found.filter(s => s.price == null) : found
  const sum = (list: Row[], f: (s: Row) => number) => list.reduce((t, s) => t + f(s), 0)

  return (
    <div className="space-y-5 pb-6">
      <FinanceTabs />
      <PageHeader title="Перевозки" subtitle={costs ? 'Доставленные: себестоимость и что остаётся от цены клиенту' : 'Доставленные: цена клиенту и перевозка'} />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard icon={Container} label="Доставлено" value={found.length} />
        <StatCard icon={Wallet} label="Цена клиентам" value={usd(sum(priced, s => s.price!))} hint={`${priced.length} с ценой`} />
        {costs && <><StatCard icon={Receipt} label="Себестоимость" value={usd(sum(found, s => shipmentMargin(s).cost))} />
        <StatCard icon={TrendingUp} label="Остаётся" value={usd(sum(priced, s => shipmentMargin(s).revenue!))} hint="по перевозкам с ценой" /></>}
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white">
        <FilterBar className="border-b border-slate-100 px-4 py-3">
          <div className="flex flex-wrap gap-2">
            <FilterTabs label="Период" value={period} onChange={setPeriod} options={[
              { key: 'month', label: 'Этот месяц' }, { key: 'prev', label: 'Прошлый' }, { key: 'year', label: 'Год' }, { key: 'all', label: 'Все' },
            ]} />
            <FilterTabs label="Цена" value={show} onChange={setShow} options={[
              { key: 'all', label: 'Все', count: found.length }, { key: 'priced', label: 'С ценой', count: priced.length }, { key: 'unpriced', label: 'Без цены', count: found.length - priced.length },
            ]} />
          </div>
          <SearchInput value={search} onChange={setSearch} placeholder="Контейнер или клиент" />
        </FilterBar>

        {rows === null ? (
          <div className="space-y-2 p-4">{[...Array(4)].map((_, i) => <div key={i} className="skeleton h-14 w-full rounded-lg" />)}</div>
        ) : visible.length === 0 ? (
          <p className="px-6 py-14 text-center text-[14px] font-medium text-slate-500">{q ? 'Ничего не найдено' : 'Перевозок нет'}</p>
        ) : (
          // Real columns, fixed widths so the whole table fits without sideways scrolling.
          // Phones keep the price and what is left; the cost columns appear from md up.
          <table className="w-full table-fixed text-[13px]">
            <colgroup>
              <col className="w-[180px]" /><col />
              {MONEY.map(([k]) => <col key={k} className={cn('w-[100px]', k !== 'price' && k !== 'left' && 'hidden md:table-column')} />)}
            </colgroup>
            <thead>
              <tr className="border-b border-slate-100 text-[12px] text-slate-500">
                <th className="px-4 py-2.5 text-left font-semibold">Контейнер</th>
                <th className="px-3 py-2.5 text-left font-semibold">Клиент</th>
                {MONEY.map(([k, label, icon]) => (
                  <th key={k} className={cn('px-2 py-2.5 text-right font-normal', k !== 'price' && k !== 'left' && 'hidden md:table-cell')}>
                    <span className="inline-flex items-center gap-1">{createElement(icon, { className: 'size-3.5', 'aria-hidden': true })}{label}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visible.map(s => {
                const m = shipmentMargin(s)
                const v: Record<MoneyKey, number | null> = { delivery_cost: s.delivery_cost, customs_cost: s.customs_cost, truck_cost: s.truck_cost, additional_cost: s.additional_cost, price: s.price, left: m.revenue }
                return (
                  <tr key={s.id} onClick={() => openShipment(s.id)} className="cursor-pointer hover:bg-slate-50/70">
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2.5">
                        <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500"><Container className="size-4" aria-hidden="true" /></div>
                        <div className="min-w-0">
                          <p className="truncate font-semibold tabular-nums text-slate-900">{s.container_number || '—'}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2.5">
                        <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-[12px] font-semibold text-slate-600">{(s.client?.name || '?').charAt(0).toUpperCase()}</div>
                        <p className="truncate font-medium text-slate-800">{s.client?.name || 'Без клиента'}</p>
                      </div>
                    </td>
                    {MONEY.map(([k]) => (
                      <td key={k} className={cn('px-2 py-2.5 text-right tabular-nums', k !== 'price' && k !== 'left' && 'hidden md:table-cell',
                        v[k] == null ? 'text-slate-300' : k === 'left' ? cn('font-semibold', v[k]! < 0 ? 'text-red-600' : 'text-emerald-600') : k === 'price' ? 'font-medium text-slate-900' : 'text-slate-600')}>
                        {v[k] == null ? '—' : k === 'customs_cost' && s.customs_est
                          ? <span title="По сетке растаможки (вес нетто), в перевозке не вписана" className="border-b border-dashed border-slate-300">{usd(v[k]!)}</span>
                          : usd(v[k]!)}
                      </td>
                    ))}
                  </tr>
                )
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-200 bg-slate-50/60 font-semibold">
                <td className="px-4 py-3 text-slate-500" colSpan={2}>Итого · {visible.length}</td>
                {MONEY.map(([k]) => {
                  const total = visible.reduce((t, s) => t + ((k === 'left' ? shipmentMargin(s).revenue : s[k]) ?? 0), 0)
                  return <td key={k} className={cn('px-2 py-3 text-right tabular-nums', k !== 'price' && k !== 'left' && 'hidden md:table-cell', k === 'left' ? (total < 0 ? 'text-red-600' : 'text-emerald-600') : 'text-slate-900')}>{usd(total)}</td>
                })}
              </tr>
            </tfoot>
          </table>
        )}
      </div>
    </div>
  )
}
