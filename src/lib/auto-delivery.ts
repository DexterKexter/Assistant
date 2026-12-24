import { soonDue } from './border-lead'
// «Авто»: the truck leg from the KZ border / customs to the client, for containers and customs-only jobs alike.
export const AUTO_STAGES = [
  { key: 'soon', label: 'Скоро на границе' },
  { key: 'waiting', label: 'Ждут машину' },
  { key: 'approve', label: 'Ждут добро' },
  { key: 'truck', label: 'Авто в пути' },
  { key: 'delivered', label: 'Доставлен' },
] as const
export type AutoStage = (typeof AUTO_STAGES)[number]['key']

type S = {
  kind?: string | null; arrival_date?: string | null; customs_date?: string | null; release_date?: string | null
  truck_date?: string | null; delivery_date?: string | null; is_completed?: boolean | null; bl_at?: string | null; release_ok_at?: string | null
}

// soon = the bill of lading came (on the ferry to Aktau): time to find a truck before it arrives.
// approve = released, waiting for «Добро» from Ерлан or Алтынай; waiting = «Добро» given, a truck can be found.
// null = not on the «Авто» page: not released yet (still at the border or at customs), or delivered without a truck date.
export function autoStage(s: S): AutoStage | null {
  if (s.delivery_date || s.is_completed) return s.truck_date ? 'delivered' : null
  if (s.truck_date) return 'truck'
  if (s.release_date) return s.release_ok_at ? 'waiting' : 'approve'
  return s.kind !== 'customs' && soonDue(s.bl_at) ? 'soon' : null
}

// Date the current stage started.
export const autoStageDate = (s: S, st: AutoStage) =>
  ({ soon: s.bl_at, approve: s.release_date, waiting: s.release_date, truck: s.truck_date, delivered: s.delivery_date })[st] ?? null

// Two plates in one column, «голова / прицеп»: truck_number is plain text everywhere else it is shown.
export const plates = (v: string | null | undefined) => { const [head = '', trailer = ''] = (v ?? '').split(' / '); return { head: head === '—' ? '' : head, trailer } }
export const plateText = (head: string, trailer: string) => {
  const [h, t] = [head, trailer].map(v => v.trim().toUpperCase())
  return t ? `${h || '—'} / ${t}` : h || null
}
