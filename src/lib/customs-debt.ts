// What we owe for customs clearance. A container counts once it is released, put on a truck or delivered. Its amount is the grid
// price for its weight (customs_estimates in the database) — only the grid; «Растаможка» typed in the card is ignored.
// The price is fixed at release (customs_charges): later grid edits do not change it; editing the card's weight, size, type or city does.
// No amount (no weight, or no grid row for it) = left out of the debt and listed apart until it is filled in.
// Paid = expense operations with this category. A payment from a container's row carries its shipment_id and counts only
// for that container (paying a container without a price does not lower the others); a common payment lowers the total.
export const CUSTOMS_CATEGORY = 'Растаможка'

export type ReleasedShipment = { id?: string; weight_tons: number | null; estimate?: number | null }
export type CustomsPayment = { shipment_id: string | null; usd: number }

export const customsAmount = (s: ReleasedShipment): number | null => s.estimate ?? null

// Why a released container has no amount.
export const noAmountReason = (s: ReleasedShipment) => (Number(s.weight_tons) > 0 ? 'нет в сетке' : 'нет веса')

// Current debt = what is left on each priced container, minus common payments.
export function customsDebt(released: ReleasedShipment[], payments: CustomsPayment[]): { accrued: number; paid: number; debt: number; credit: number; noAmount: number } {
  const amounts = released.map(customsAmount)
  const accrued = amounts.reduce((t: number, a) => t + (a ?? 0), 0)
  const by = paidByShipment(payments)
  const left = released.reduce((t, s, i) => t + (customsLeft(amounts[i], by.get(s.id ?? '') ?? 0) ?? 0), 0)
  const common = payments.reduce((t, p) => t + (p.shipment_id ? 0 : p.usd), 0)
  const net = Math.round((left - common) * 100) / 100 // below zero = common payments went past the debt (credit)
  return { accrued, paid: payments.reduce((t, p) => t + p.usd, 0), debt: Math.max(0, net), credit: Math.max(0, -net), noAmount: amounts.filter(a => a == null).length }
}

// What was paid for each container, by shipment id. Common payments are left out.
export function paidByShipment(payments: { shipment_id: string | null; usd: number }[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const p of payments) if (p.shipment_id) out.set(p.shipment_id, (out.get(p.shipment_id) ?? 0) + p.usd)
  return out
}

// What is left to pay for a container, rounded to cents; null when it has no price.
export const customsLeft = (amount: number | null, paid: number): number | null => (amount == null ? null : Math.max(0, Math.round((amount - paid) * 100) / 100))

// Net weight typed in kg → tonnes. Null when it cannot be a container's net weight (empty, tonnes typed by mistake, an extra digit).
export function netTons(kg: string): number | null {
  const n = Number(kg.replace(/\s/g, '').replace(',', '.'))
  return n >= 100 && n <= 40000 ? n / 1000 : null
}
