import type { PriceHint } from '@/components/price-dialog'
import { fmtDate } from '@/lib/utils'

// What the supplier probably charged for a shipment without a cost: the cost of the most similar shipment, nearest by
// date (costs change over time and old shipments are being filled in too). Best kind of match first, but figures
// more than a year away go last.
// ponytail: one real past figure per kind of match, no averages.
export type CostShip = {
  id: string; delivery_cost: number | null; departure_date: string | null
  origin: string | null; destination_city: string | null; container_size: number | null; container_type: string | null
}

export function costHints(me: CostShip, own: CostShip[], others: CostShip[]): PriceHint[] {
  if (!me.origin || !me.container_size) return []
  const at = (s: CostShip) => (s.departure_date ? Date.parse(s.departure_date) : Date.now())
  const alike = (list: CostShip[], ...keys: (keyof CostShip)[]) => list
    .filter(s => s.id !== me.id && s.delivery_cost && ([...keys, 'origin', 'container_size'] as const).every(k => s[k] === me[k]))
    .sort((a, b) => Math.abs(at(a) - at(me)) - Math.abs(at(b) - at(me)))
  const hint = (label: string, list: CostShip[]): (PriceHint & { far: boolean })[] => (list.length ? [{
    label, far: Math.abs(at(list[0]) - at(me)) > 365 * 864e5, price: list[0].delivery_cost!,
    note: `${list.length > 1 ? `ближайшая из ${list.length}` : 'одна перевозка'}${list[0].departure_date ? ` · ${fmtDate(list[0].departure_date)}` : ''}`,
  }] : [])
  const city = me.destination_city, type = me.container_type
  return [
    ...(city && type ? hint('Такая же перевозка', alike(own, 'destination_city', 'container_type')) : []),
    ...(city ? hint('Тот же маршрут, другой тип', alike(own, 'destination_city').filter(s => s.container_type !== type)) : []),
    ...(type ? hint('Тот же тип, другой город', alike(own, 'container_type').filter(s => s.destination_city !== city)) : []),
    ...(city && type ? hint('Такая же у других поставщиков', alike(others, 'destination_city', 'container_type')) : []),
  ].sort((a, b) => Number(a.far) - Number(b.far)).filter((h, i, all) => all.findIndex(x => x.price === h.price) === i) // the same figure once
}
