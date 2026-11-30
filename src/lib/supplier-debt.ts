// What we owe a supplier (carrier). Its price for a shipment is «Доставка» (delivery_cost, USD).
// We owe it once the container has reached the KZ border (arrival date, or a later stage); before that the amount
// only counts in the total. Paid = expense operations whose counterparty is this supplier.
export type DebtShipment = { delivery_cost: number | null; reachedBorder: boolean }

export function supplierDebt(shipments: DebtShipment[], paid: number): { total: number; current: number } {
  const sum = (list: DebtShipment[]) => list.reduce((t, s) => t + (s.delivery_cost ?? 0), 0)
  return {
    total: Math.max(0, sum(shipments) - paid),
    current: Math.max(0, sum(shipments.filter(s => s.reachedBorder)) - paid),
  }
}

// Reached the KZ border: arrival date or any later stage.
export const reachedBorder = (s: { arrival_date?: string | null; customs_date?: string | null; delivery_date?: string | null; is_completed?: boolean | null }) =>
  !!(s.arrival_date || s.customs_date || s.delivery_date || s.is_completed)

// A payment in USD: the amount itself, or what reached a USD account. Other currencies are left out.
// ponytail: no FX conversion; add it when suppliers get paid in tenge.
export function paidUsd(t: { amount: number; currency: string; account_amount: number | null; account?: { currency: string } | null }): number {
  if (t.currency === 'USD') return Number(t.amount)
  if (t.account?.currency === 'USD' && t.account_amount != null) return Number(t.account_amount)
  return 0
}
