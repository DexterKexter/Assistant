// «Скоро на границе» is shown only 7 days after the bill of lading (bl_at) came.
// Before that the container is not marked as near the border, even if tracking or a date says so.
export const SOON_AFTER_BL_DAYS = 7

export function soonDue(blAt: string | null | undefined, now = Date.now()): boolean {
  if (!blAt) return false
  const t = Date.parse(blAt)
  return Number.isFinite(t) && now >= t + SOON_AFTER_BL_DAYS * 864e5
}
