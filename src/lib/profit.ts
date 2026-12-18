// Финансы → Прибыль. Margin of a container = client's price − supplier − customs − truck − extras (all USD).
// Fully paid by the client → «получено»; anything else → «ожидается» (a part payment covers our costs first,
// so none of the margin counts as received). No client price or no supplier price → not counted, listed apart.
// Costs are taken from the shipment's prices, whether or not we have paid them yet.

import { CUSTOMS_CATEGORY } from './customs-debt'

export type ProfitShipment = {
  price: number | null; delivery_cost: number | null; customs: number | null; truck_cost: number | null; additional_cost: number | null
  paid: number // client payments tied to this shipment, USD
}
export type ProfitState = 'received' | 'expected' | 'unknown'

export const profitCost = (s: ProfitShipment) => (s.delivery_cost ?? 0) + (s.customs ?? 0) + (s.truck_cost ?? 0) + (s.additional_cost ?? 0)

// Why a container is not counted; null when it is. A supplier price of 0 is an empty field, not a free delivery.
export const profitGap = (s: ProfitShipment) => (s.price == null ? 'нет цены клиенту' : !s.delivery_cost ? 'нет цены поставщика' : null)

export const profitState = (s: ProfitShipment): ProfitState => (profitGap(s) ? 'unknown' : s.paid >= s.price! ? 'received' : 'expected')

export function profitTotals(ships: ProfitShipment[], overheads: number) {
  let received = 0, expected = 0, unknown = 0
  for (const s of ships) {
    const state = profitState(s)
    if (state === 'unknown') unknown++
    else if (state === 'received') received += s.price! - profitCost(s)
    else expected += s.price! - profitCost(s)
  }
  return { received, expected, overheads, net: received - overheads, unknown }
}

// Approximate prices for containers that have none: the median of the known prices of containers like it, loaded in
// the three months before it — same origin, border crossing and size; fewer than 3 such → same origin and size;
// then same size. null when nothing fits. (The owner's rule: only the three months behind, so old rates don't leak in.)
export type Route = { origin: string | null; destination_station: string | null; container_size: number | null; departure_date: string }
type Priced = Route & { price: number | null; delivery_cost: number | null }
const routeKeys = (s: Route) => [`${s.origin}|${s.destination_station}|${s.container_size}`, `${s.origin}|${s.container_size}`, `${s.container_size}`]
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }
const monthsBack = (iso: string, n: number) => { const d = new Date(iso.slice(0, 10)); d.setUTCMonth(d.getUTCMonth() - n); return d.toISOString().slice(0, 10) }

export function priceEstimator(ships: Priced[]) {
  const known = { price: new Map<string, [string, number][]>(), delivery_cost: new Map<string, [string, number][]>() }
  for (const s of ships) for (const f of ['price', 'delivery_cost'] as const) {
    if (s[f]) for (const k of routeKeys(s)) known[f].set(k, [...(known[f].get(k) ?? []), [s.departure_date.slice(0, 10), s[f]]])
  }
  const guess = (s: Route, f: 'price' | 'delivery_cost') => {
    const to = s.departure_date.slice(0, 10), from = monthsBack(to, 3)
    for (const k of routeKeys(s)) {
      const v = (known[f].get(k) ?? []).filter(([d]) => d >= from && d < to).map(([, n]) => n)
      if (v.length >= 3) return median(v)
    }
    return null
  }
  return (s: Route) => ({ price: guess(s, 'price'), delivery_cost: guess(s, 'delivery_cost') })
}

// Approximate truck price: today's rate — the median of the truck prices recorded in the last three months for the
// same border crossing and city. null when no truck went that way.
// ponytail: one recorded truck is enough for a rate (there are few of them yet); raise the floor when there are more.
export type TruckRoute = { destination_station: string | null; destination_city: string | null }
const truckKey = (s: TruckRoute) => `${s.destination_station}|${s.destination_city}`.toLowerCase()
export function truckEstimator(ships: (TruckRoute & { truck_cost: number | null; truck_date: string | null })[], today = new Date().toISOString().slice(0, 10)) {
  const from = monthsBack(today, 3)
  const known = Map.groupBy(ships.filter(s => s.truck_cost && s.truck_date && s.truck_date.slice(0, 10) >= from), truckKey)
  return (s: TruckRoute) => { const v = known.get(truckKey(s)); return v ? median(v.map(x => x.truck_cost!)) : null }
}

// Real money by month: what came in from clients and what went out, by the operation's date — not the containers' prices.
// An expense is customs by its category, a supplier's when its counterparty is a carrier, a truck when its category is
// «Доставка» and it is not a supplier's; the rest is «прочее».
export type Flow = { date: string; type: string; amount: number | string; currency: string; account_amount: number | string | null; shipment_usd: number | string | null; category: string | null; account?: { currency: string } | null; supplier: boolean }
export const FLOW_KINDS = ['clients', 'suppliers', 'customs', 'truck', 'other'] as const
export type MonthFlow = Record<(typeof FLOW_KINDS)[number], number> & { skipped: number }

// An operation in USD; null when its currency cannot be turned into dollars.
// ponytail: the dirham is pegged to the dollar, so one fixed rate; tenge and roubles need a rate per day — add when they appear.
const AED_PER_USD = 3.6725
export const flowUsd = (t: Pick<Flow, 'amount' | 'currency' | 'account_amount' | 'shipment_usd' | 'account'>): number | null =>
  t.currency === 'USD' ? Number(t.amount) : t.shipment_usd != null ? Number(t.shipment_usd)
    : t.account?.currency === 'USD' && t.account_amount != null ? Number(t.account_amount) : t.currency === 'AED' ? Number(t.amount) / AED_PER_USD : null

export const flowKind = (t: Pick<Flow, 'type' | 'category' | 'supplier'>): (typeof FLOW_KINDS)[number] =>
  t.type === 'income' ? 'clients' : t.category === CUSTOMS_CATEGORY ? 'customs' : t.supplier ? 'suppliers' : t.category === 'Доставка' ? 'truck' : 'other'

// An income counts only when it is a client's payment: other incomes (category «Прочее» and the like) are not earnings.
export const isFlow = (t: Pick<Flow, 'type' | 'category'>) => t.type !== 'income' || t.category === 'Оплата от клиента'

export const flowBalance = (m: MonthFlow) => m.clients - m.suppliers - m.customs - m.truck - m.other

export function monthFlows(txs: Flow[]): Map<string, MonthFlow> {
  const out = new Map<string, MonthFlow>()
  for (const t of txs) {
    if (!isFlow(t)) continue
    const ym = t.date.slice(0, 7), m = out.get(ym) ?? { clients: 0, suppliers: 0, customs: 0, truck: 0, other: 0, skipped: 0 }
    const v = flowUsd(t)
    if (v == null) m.skipped++; else m[flowKind(t)] += v
    out.set(ym, m)
  }
  return out
}
