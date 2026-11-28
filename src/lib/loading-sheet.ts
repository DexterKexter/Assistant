// Loading sheet filled by the sender on the public page (/load/<token>): which fields it may set, and how.
export const SHEET_FIELDS = ['seal_number', 'weighbridge_ticket', 'gross_kg', 'cargo_description'] as const
export const MAX_FILES = 20
export const MAX_FILE_MB = 15

// Only filled fields overwrite the shipment; a blank one leaves what we already have.
export function sheetPatch(form: Record<string, string | undefined>): { patch: Record<string, string | number> } | { error: string } {
  const patch: Record<string, string | number> = {}
  for (const k of SHEET_FIELDS) {
    const v = form[k]?.trim()
    if (!v) continue
    if (k === 'gross_kg') {
      const n = Number(v.replace(/\s/g, '').replace(',', '.'))
      if (!(n > 0 && n < 100000)) return { error: 'Брутто: число в кг / Gross weight: number in kg' }
      patch[k] = n
    } else patch[k] = v.slice(0, 200)
  }
  return { patch }
}

// Images go to the photo carousel, everything else to documents.
export const isImage = (type: string) => type.startsWith('image/')
export const safeName = (name: string) => name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80)
