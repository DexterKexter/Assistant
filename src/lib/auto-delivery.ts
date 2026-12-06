// «Авто»: the truck leg from the KZ border / customs to the client, for containers and customs-only jobs alike.
export const AUTO_STAGES = [
  { key: 'soon', label: 'Скоро на границе' },
  { key: 'waiting', label: 'Ждёт авто' },
  { key: 'truck', label: 'Авто в пути' },
  { key: 'delivered', label: 'Доставлен' },
] as const
export type AutoStage = (typeof AUTO_STAGES)[number]['key']

type S = {
  kind?: string | null; arrival_date?: string | null; customs_date?: string | null; release_date?: string | null
  truck_date?: string | null; delivery_date?: string | null; is_completed?: boolean | null; bl_at?: string | null
}

// soon = the bill of lading came (on the ferry to Aktau): time to find a truck before it arrives.
// null = not on the «Авто» page: not at the border yet and no BL (a customs job: not released yet),
// or delivered without a truck date (old shipments, other ways of delivery).
export function autoStage(s: S): AutoStage | null {
  if (s.delivery_date || s.is_completed) return s.truck_date ? 'delivered' : null
  if (s.truck_date) return 'truck'
  if (s.kind === 'customs' ? s.release_date : s.arrival_date || s.customs_date) return 'waiting'
  return s.kind !== 'customs' && s.bl_at ? 'soon' : null
}

// Date the current stage started.
export const autoStageDate = (s: S, st: AutoStage) =>
  ({ soon: s.bl_at, waiting: s.kind === 'customs' ? s.release_date : s.customs_date || s.arrival_date, truck: s.truck_date, delivered: s.delivery_date })[st] ?? null
