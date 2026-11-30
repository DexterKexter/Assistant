// What we owe a supplier (carrier). Owed = «Доставка» (delivery_cost, USD) of all its shipments;
// paid = expense operations whose counterparty is this supplier. Payments cover the oldest shipments first,
// so the current debt (for shipments still on the way) is what is left of the total, up to their cost.
export type DebtShipment = { delivery_cost: number | null; delivered: boolean }

export function supplierDebt(shipments: DebtShipment[], paid: number): { total: number; current: number } {
  const owed = shipments.reduce((t, s) => t + (s.delivery_cost ?? 0), 0)
  const onTheWay = shipments.filter(s => !s.delivered).reduce((t, s) => t + (s.delivery_cost ?? 0), 0)
  const total = Math.max(0, owed - paid)
  return { total, current: Math.min(total, onTheWay) }
}

// A payment in USD: the amount itself, or what reached a USD account. Other currencies are left out.
// ponytail: no FX conversion; add it when suppliers get paid in tenge.
export function paidUsd(t: { amount: number; currency: string; account_amount: number | null; account?: { currency: string } | null }): number {
  if (t.currency === 'USD') return Number(t.amount)
  if (t.account?.currency === 'USD' && t.account_amount != null) return Number(t.account_amount)
  return 0
}
