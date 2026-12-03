// «Авто»: the truck leg from the KZ border / customs to the client, for containers and customs-only jobs alike.
export const AUTO_STAGES = [
  { key: 'waiting', label: 'Ждёт авто' },
  { key: 'truck', label: 'Авто в пути' },
  { key: 'delivered', label: 'Доставлен' },
] as const
export type AutoStage = (typeof AUTO_STAGES)[number]['key']

type S = {
  kind?: string | null; arrival_date?: string | null; customs_date?: string | null; release_date?: string | null
  truck_date?: string | null; delivery_date?: string | null; is_completed?: boolean | null
}

// null = not on the «Авто» page: not at the border yet (a customs job: not released yet),
// or delivered without a truck date (old shipments, other ways of delivery).
export function autoStage(s: S): AutoStage | null {
  if (s.delivery_date || s.is_completed) return s.truck_date ? 'delivered' : null
  if (s.truck_date) return 'truck'
  return (s.kind === 'customs' ? s.release_date : s.arrival_date || s.customs_date) ? 'waiting' : null
}

// Date the current stage started.
export const autoStageDate = (s: S, st: AutoStage) =>
  ({ waiting: s.kind === 'customs' ? s.release_date : s.customs_date || s.arrival_date, truck: s.truck_date, delivered: s.delivery_date })[st] ?? null
