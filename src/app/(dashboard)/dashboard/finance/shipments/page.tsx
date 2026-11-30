'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useState } from 'react'
import { Container, Wallet, Receipt, TrendingUp } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { FinanceTabs } from '@/components/finance-tabs'
import { PageHeader } from '@/components/page-header'
import { StatCard } from '@/components/stat-card'
import { FilterBar, FilterTabs, SearchInput } from '@/components/filter-bar'
import { useShipmentModal } from '@/lib/shipment-modal'
import { shipmentMargin, type MarginRow } from '@/lib/shipment-margin'
import { cn, fmtDate } from '@/lib/utils'

type Row = MarginRow & {
  id: string; container_number: string | null; delivery_date: string | null; client: { name: string } | null
  origin: string | null; port: string | null; via: string | null; destination_station: string | null; destination_city: string | null
}
type Period = 'all' | 'month' | 'prev' | 'year'
type Show = 'all' | 'priced' | 'unpriced'

const COLS = 'id, container_number, delivery_date, client:clients(name), origin, port, via, destination_station, destination_city, delivery_cost, customs_cost, truck_cost, additional_cost, price'
type MoneyKey = 'delivery_cost' | 'customs_cost' | 'truck_cost' | 'additional_cost' | 'price' | 'left'
const MONEY: [MoneyKey, string][] = [['delivery_cost', 'Перевозка'], ['customs_cost', 'Растаможка'], ['truck_cost', 'Авто'], ['additional_cost', 'Доп.'], ['price', 'Цена'], ['left', 'Остаётся']]
const usd = (n: number) => `${n < 0 ? '−' : ''}$${Math.abs(Math.round(n)).toLocaleString('ru-RU')}`
const route = (s: Row) => [s.origin, s.port, s.via, s.destination_station, s.destination_city].filter(Boolean).join(' → ')
// First day of this month / last month / this year as YYYY-MM-DD.
const since = (p: Period) => {
  const d = new Date()
  if (p === 'year') return `${d.getFullYear()}-01-01`
  return new Date(d.getFullYear(), d.getMonth() - (p === 'prev' ? 1 : 0), 1).toLocaleDateString('sv-SE')
}

// The database returns at most 1000 rows per request: read page by page.
async function loadDelivered(period: Period): Promise<Row[]> {
  const out: Row[] = []
  for (let from = 0; ; from += 1000) {
    let q = createClient().from('shipments').select(COLS).not('delivery_date', 'is', null)
      .order('delivery_date', { ascending: false }).order('id').range(from, from + 999)
    if (period !== 'all') q = q.gte('delivery_date', since(period))
    if (period === 'prev') q = q.lt('delivery_date', since('month'))
    const { data } = await q
    out.push(...((data as unknown as Row[]) ?? []))
    if (!data || data.length < 1000) return out
  }
}

// Финансы → Перевозки: delivered shipments, what they cost us and what is left from the client's price.
export default function FinanceShipmentsPage() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [period, setPeriod] = useState<Period>('month')
  const [show, setShow] = useState<Show>('all')
  const [search, setSearch] = useState('')
  const { openShipment, selectedId } = useShipmentModal()

  useEffect(() => { loadDelivered(period).then(setRows) }, [period, selectedId]) // selectedId: costs may change in the shipment window

  const q = search.trim().toLowerCase()
  const found = (rows ?? []).filter(s => !q || [s.container_number, s.client?.name].some(v => v?.toLowerCase().includes(q)))
  const priced = found.filter(s => s.price != null)
  const visible = show === 'priced' ? priced : show === 'unpriced' ? found.filter(s => s.price == null) : found
  const sum = (list: Row[], f: (s: Row) => number) => list.reduce((t, s) => t + f(s), 0)

  return (
    <div className="space-y-5 pb-6">
      <FinanceTabs />
      <PageHeader title="Перевозки" subtitle="Доставленные: себестоимость и что остаётся от цены клиенту" />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard icon={Container} label="Доставлено" value={found.length} />
        <StatCard icon={Wallet} label="Цена клиентам" value={usd(sum(priced, s => s.price!))} hint={`${priced.length} с ценой`} />
        <StatCard icon={Receipt} label="Себестоимость" value={usd(sum(found, s => shipmentMargin(s).cost))} />
        <StatCard icon={TrendingUp} label="Остаётся" value={usd(sum(priced, s => shipmentMargin(s).revenue!))} hint="по перевозкам с ценой" />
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
              <col className="w-[132px]" /><col />
              {MONEY.map(([k]) => <col key={k} className={cn('w-[92px]', k !== 'price' && k !== 'left' && 'hidden md:table-column')} />)}
            </colgroup>
            <thead>
              <tr className="border-b border-slate-100 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <th className="px-4 py-2.5 text-left font-semibold">Контейнер</th>
                <th className="px-3 py-2.5 text-left font-semibold">Клиент · маршрут</th>
                {MONEY.map(([k, label]) => <th key={k} className={cn('px-3 py-2.5 text-right font-semibold', k !== 'price' && k !== 'left' && 'hidden md:table-cell')}>{label}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visible.map(s => {
                const m = shipmentMargin(s)
                const v: Record<MoneyKey, number | null> = { delivery_cost: s.delivery_cost, customs_cost: s.customs_cost, truck_cost: s.truck_cost, additional_cost: s.additional_cost, price: s.price, left: m.revenue }
                return (
                  <tr key={s.id} onClick={() => openShipment(s.id)} className="cursor-pointer hover:bg-slate-50/70">
                    <td className="px-4 py-2.5">
                      <p className="truncate font-mono font-semibold text-slate-900">{s.container_number || '—'}</p>
                      <p className="text-[11.5px] text-slate-400">{fmtDate(s.delivery_date)}</p>
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="truncate font-medium text-slate-800">{s.client?.name || 'Без клиента'}</p>
                      <p className="truncate text-[11.5px] text-slate-400" title={route(s)}>{route(s) || '—'}</p>
                    </td>
                    {MONEY.map(([k]) => (
                      <td key={k} className={cn('px-3 py-2.5 text-right tabular-nums', k !== 'price' && k !== 'left' && 'hidden md:table-cell',
                        v[k] == null ? 'text-slate-300' : k === 'left' ? cn('font-semibold', v[k]! < 0 ? 'text-red-600' : 'text-emerald-600') : k === 'price' ? 'font-medium text-slate-900' : 'text-slate-600')}>
                        {v[k] == null ? '—' : usd(v[k]!)}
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
                  return <td key={k} className={cn('px-3 py-3 text-right tabular-nums', k !== 'price' && k !== 'left' && 'hidden md:table-cell', k === 'left' ? (total < 0 ? 'text-red-600' : 'text-emerald-600') : 'text-slate-900')}>{usd(total)}</td>
                })}
              </tr>
            </tfoot>
          </table>
        )}
      </div>
    </div>
  )
}
