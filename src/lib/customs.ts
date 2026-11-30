// Customs clearance grid: rows «up to weight_t tonnes → amount». A weight takes the first row at or above it
// (21 t → the 22 t row). Heavier than the last row: no price, the grid has to be extended.
export type CustomsRow = { id: string; weight_t: number; amount: number; currency: string }

export function customsCost(grid: CustomsRow[], weightT: number): CustomsRow | null {
  if (!(weightT > 0)) return null
  return [...grid].sort((a, b) => a.weight_t - b.weight_t).find(r => weightT <= r.weight_t) ?? null
}
