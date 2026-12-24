import { soonDue } from './border-lead'
// «Таможня»: customs-only jobs (kind = 'customs') and our shipments past the border. The latest filled date decides the stage.
export const CUSTOMS_STAGES = [
  { key: 'soon', label: 'Скоро на границе' },
  { key: 'border', label: 'На границе' },
  { key: 'customs', label: 'На таможне' },
  { key: 'released', label: 'Выпущен' },
  { key: 'truck', label: 'Авто в пути' },
  { key: 'delivered', label: 'Доставлен' },
] as const
export type CustomsStage = (typeof CUSTOMS_STAGES)[number]['key']

// soon = our shipment is not at the border yet, but the BL came or the carrier's tracking put it just before KZ.
export function customsStage(s: { arrival_date?: string | null; customs_date?: string | null; pre_border_at?: string | null; bl_at?: string | null; release_date?: string | null; truck_date?: string | null; delivery_date?: string | null; is_completed?: boolean | null }): CustomsStage | null {
  if (s.delivery_date || s.is_completed) return 'delivered'
  if (s.truck_date) return 'truck'
  if (s.release_date) return 'released'
  // BL or tracking only: «Скоро на границе» starts 7 days after the BL; before that the job is not shown here.
  if (!s.arrival_date && !s.customs_date && (s.pre_border_at || s.bl_at)) return soonDue(s.bl_at) ? 'soon' : null
  // At the border but not entered customs yet: only a customs date means «На таможне».
  if (s.arrival_date && !s.customs_date) return 'border'
  return 'customs'
}

// Date the current stage started.
export const stageDate = (s: { arrival_date?: string | null; customs_date?: string | null; pre_border_at?: string | null; bl_at?: string | null; release_date?: string | null; truck_date?: string | null; delivery_date?: string | null }, st: CustomsStage) =>
  ({ soon: s.bl_at ?? s.pre_border_at?.slice(0, 10), border: s.arrival_date, customs: s.customs_date ?? s.arrival_date, released: s.release_date, truck: s.truck_date, delivered: s.delivery_date })[st] ?? null
