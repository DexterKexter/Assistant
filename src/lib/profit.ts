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
