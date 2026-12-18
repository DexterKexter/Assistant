// Финансы → Прибыль. Margin of a container = client's price − supplier − customs − truck − extras (all USD).
// Fully paid by the client → «получено»; anything else → «ожидается» (a part payment covers our costs first,
// so none of the margin counts as received). No client price or no supplier price → not counted, listed apart.
// Costs are taken from the shipment's prices, whether or not we have paid them yet.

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

// Approximate prices for containers that have none: the median of the known prices of containers like it —
// same origin, border crossing and size; fewer than 3 such → same origin and size; then same size. null when nothing fits.
// ponytail: one median over all time, prices of 2023 and 2026 weigh the same; switch to the nearest-in-time N if rates drift apart.
export type Route = { origin: string | null; destination_station: string | null; container_size: number | null }
type Priced = Route & { price: number | null; delivery_cost: number | null }
const routeKeys = (s: Route) => [`${s.origin}|${s.destination_station}|${s.container_size}`, `${s.origin}|${s.container_size}`, `${s.container_size}`]
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }

export function priceEstimator(ships: Priced[]) {
  const known = { price: new Map<string, number[]>(), delivery_cost: new Map<string, number[]>() }
  for (const s of ships) for (const f of ['price', 'delivery_cost'] as const) {
    if (s[f]) for (const k of routeKeys(s)) known[f].set(k, [...(known[f].get(k) ?? []), s[f]])
  }
  const guess = (s: Route, f: 'price' | 'delivery_cost') => {
    for (const k of routeKeys(s)) { const v = known[f].get(k); if (v && v.length >= 3) return median(v) }
    return null
  }
  return (s: Route) => ({ price: guess(s, 'price'), delivery_cost: guess(s, 'delivery_cost') })
}
