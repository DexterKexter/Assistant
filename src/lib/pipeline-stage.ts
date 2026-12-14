// A shipment's pipeline column is derived from its dates; the furthest filled date wins.
// export = transshipment port (Бандар-Аббас…, arrival = export_date), transit = intermediate point (Амирабад…, via_date).
export const STAGES = ['loading', 'export', 'transit', 'border', 'customs', 'truck', 'delivered'] as const
export type Stage = (typeof STAGES)[number]

const DATE = { export: 'export_date', transit: 'via_date', border: 'arrival_date', customs: 'customs_date', truck: 'truck_date', delivered: 'delivery_date' } as const
type Dates = { [K in (typeof DATE)[keyof typeof DATE]]?: string | null } & { departure_date?: string | null; release_date?: string | null; is_completed?: boolean | null }

export function stageOf(s: Dates): Stage {
  if (s.delivery_date || s.is_completed) return 'delivered'
  if (s.truck_date) return 'truck'
  // Released without a customs entry date is past the border too.
  if (s.customs_date || s.release_date) return 'customs'
  if (s.arrival_date) return 'border'
  if (s.via_date) return 'transit'
  // Left the origin but no port date yet (all older shipments): heading to the port.
  return s.export_date || s.departure_date ? 'export' : 'loading'
}

// Forward: stamp the target stage with today (skipped stages stay empty — export and customs are optional).
// Back: clear every date after the target, so the card lands exactly there.
export function movePatch(from: Stage, to: Stage, today: string): Record<string, string | boolean | null> {
  const a = STAGES.indexOf(from), b = STAGES.indexOf(to)
  if (a === b) return {}
  if (b > a) return { [DATE[to as keyof typeof DATE]]: today }
  const patch: Record<string, string | boolean | null> = { is_completed: false }
  for (const st of STAGES.slice(b + 1)) patch[DATE[st as keyof typeof DATE]] = null
  if (b < STAGES.indexOf('customs')) patch.release_date = null // else the card would stay in «Таможня»
  if (to === 'loading') patch.departure_date = null
  return patch
}

// Loading starts when the empty container is delivered and should take no more than LOADING_DAYS.
export const LOADING_DAYS = 5
export function loadingProgress(start: string, today: string): { days: number; text: string; tone: 'late' | 'soon' | 'ok' } {
  const spent = Math.max(0, Math.round((Date.parse(today) - Date.parse(start)) / 86400000))
  const left = LOADING_DAYS - spent
  return { days: left, text: `${spent} из ${LOADING_DAYS} дн.`, tone: left < 0 ? 'late' : left <= 1 ? 'soon' : 'ok' }
}

// How urgent a request's loading date is. Dates are plain YYYY-MM-DD, compared as calendar days.
export function loadingDue(date: string, today: string): { days: number; text: string; tone: 'late' | 'soon' | 'ok' } {
  const d = Math.round((Date.parse(date) - Date.parse(today)) / 86400000)
  if (d < 0) return { days: d, text: `${-d} дн.`, tone: 'late' }
  if (d === 0) return { days: d, text: 'сегодня', tone: 'soon' }
  if (d === 1) return { days: d, text: 'завтра', tone: 'soon' }
  return { days: d, text: `через ${d} дн.`, tone: d <= 3 ? 'soon' : 'ok' }
}
