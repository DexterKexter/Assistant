// What we owe for customs clearance. A container counts once it is released (release_date). Its amount is the grid
// price for its weight (customs_estimates in the database) — only the grid; «Растаможка» typed in the card is ignored.
// The price is fixed at release (customs_charges): later grid edits do not change it; editing the card's weight, size, type or city does.
// No amount (no weight, or no grid row for it) = left out of the debt and listed apart until it is filled in.
// Paid = expense operations with this category; one running total, not tied to a container.
export const CUSTOMS_CATEGORY = 'Растаможка'

export type ReleasedShipment = { weight_tons: number | null; estimate?: number | null }

export const customsAmount = (s: ReleasedShipment): number | null => s.estimate ?? null

// Why a released container has no amount.
export const noAmountReason = (s: ReleasedShipment) => (Number(s.weight_tons) > 0 ? 'нет в сетке' : 'нет веса')

export function customsDebt(released: ReleasedShipment[], paid: number): { accrued: number; debt: number; noAmount: number } {
  const amounts = released.map(customsAmount)
  const accrued = amounts.reduce((t: number, a) => t + (a ?? 0), 0)
  return { accrued, debt: Math.max(0, accrued - paid), noAmount: amounts.filter(a => a == null).length }
}

// Net weight typed in kg → tonnes. Null when it cannot be a container's net weight (empty, tonnes typed by mistake, an extra digit).
export function netTons(kg: string): number | null {
  const n = Number(kg.replace(/\s/g, '').replace(',', '.'))
  return n >= 100 && n <= 40000 ? n / 1000 : null
}
