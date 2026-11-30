// Finance → Перевозки: what a delivered shipment cost us and what is left from the client's price.
// All shipment money fields are USD. Revenue only when the price is set; empty costs count as 0.
export type MarginRow = {
  delivery_cost: number | null; customs_cost: number | null; truck_cost: number | null; additional_cost: number | null; price: number | null
}
export function shipmentMargin(s: MarginRow): { cost: number; revenue: number | null } {
  const cost = (s.delivery_cost ?? 0) + (s.customs_cost ?? 0) + (s.truck_cost ?? 0) + (s.additional_cost ?? 0)
  return { cost, revenue: s.price == null ? null : s.price - cost }
}
