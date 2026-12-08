// «Таможня»: customs-only jobs (kind = 'customs') and our shipments past the border. The latest filled date decides the stage.
export const CUSTOMS_STAGES = [
  { key: 'customs', label: 'На таможне' },
  { key: 'released', label: 'Выпущен' },
  { key: 'truck', label: 'Авто в пути' },
  { key: 'delivered', label: 'Доставлен' },
] as const
export type CustomsStage = (typeof CUSTOMS_STAGES)[number]['key']

export function customsStage(s: { release_date?: string | null; truck_date?: string | null; delivery_date?: string | null; is_completed?: boolean | null }): CustomsStage {
  if (s.delivery_date || s.is_completed) return 'delivered'
  if (s.truck_date) return 'truck'
  if (s.release_date) return 'released'
  return 'customs'
}

// Date the current stage started.
export const stageDate = (s: { arrival_date?: string | null; customs_date?: string | null; release_date?: string | null; truck_date?: string | null; delivery_date?: string | null }, st: CustomsStage) =>
  ({ customs: s.customs_date ?? s.arrival_date, released: s.release_date, truck: s.truck_date, delivered: s.delivery_date })[st] ?? null
