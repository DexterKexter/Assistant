// Packing list the client fills on the public page (/load/<token>): rows of name / quantity / weight.
export type PackingItem = { name: string; qty: number; weight_kg: number | null }
export const MAX_FILES = 20
export const MAX_FILE_MB = 15
export const MAX_ITEMS = 300
export const MAX_PARSES = 20 // photo/PDF auto-parse calls per link

const num = (v: unknown) => typeof v === 'number' ? v : Number(String(v ?? '').replace(/\s/g, '').replace(',', '.'))

// Blank rows are dropped; a started row needs a name and a quantity, weight is optional.
export function cleanItems(raw: unknown): { items: PackingItem[] } | { error: string } {
  if (!Array.isArray(raw)) return { items: [] }
  const items: PackingItem[] = []
  for (const [i, r] of raw.entries()) {
    const row = (r ?? {}) as Record<string, unknown>
    const name = String(row.name ?? '').trim().slice(0, 200)
    const qtyRaw = String(row.qty ?? '').trim(), wRaw = String(row.weight_kg ?? '').trim()
    if (!name && !qtyRaw && !wRaw) continue
    const qty = num(qtyRaw), w = wRaw ? num(wRaw) : null
    if (!name) return { error: `Строка ${i + 1}: укажите наименование · Row ${i + 1}: name is required` }
    if (!(qty > 0)) return { error: `Строка ${i + 1}: укажите количество · Row ${i + 1}: quantity is required` }
    if (w !== null && !(w >= 0)) return { error: `Строка ${i + 1}: вес — число · Row ${i + 1}: weight must be a number` }
    items.push({ name, qty, weight_kg: w })
  }
  if (items.length > MAX_ITEMS) return { error: `Не больше ${MAX_ITEMS} строк · Max ${MAX_ITEMS} rows` }
  return { items }
}

export function itemsTotal(items: PackingItem[]) {
  return { rows: items.length, qty: items.reduce((s, i) => s + i.qty, 0), weight: items.reduce((s, i) => s + (i.weight_kg ?? 0), 0) }
}

// Images go to the photo carousel, everything else to documents.
export const isImage = (type: string) => type.startsWith('image/')
export const safeName = (name: string) => name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80)
