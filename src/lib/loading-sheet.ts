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

// The client types the list as plain text, one item per line: «Двигатели 120», «2 двери», «Капот 1, 35 кг».
// A line with a quantity becomes a row; a line without one is kept as a note, so nothing the client wrote is lost.
const N = String.raw`\d+(?:[.,]\d+)?`
export function parseListText(text: string): { rows: { name: string; qty: string; weight_kg: string }[]; notes: string } {
  const rows: { name: string; qty: string; weight_kg: string }[] = [], notes: string[] = []
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.trim().replace(/^[-–—•*]\s*/, '')
    if (!line) continue
    const w = line.match(new RegExp(String.raw`[\s,;]+(${N})\s*(?:кг|kg)\.?$`, 'i'))
    if (w) line = line.slice(0, w.index).trim()
    const end = line.match(new RegExp(String.raw`^(.*\S)[\s\-–—:=x×х]+(${N})\s*(?:шт|штук|pcs|pc|мест)?\.?$`, 'i'))
    const start = end ? null : line.match(new RegExp(String.raw`^(${N})\s*(?:шт|штук|pcs|pc|x|×|х)?\.?\s+(.*\S)$`, 'i'))
    const name = (end?.[1] ?? start?.[2] ?? '').replace(/[\s\-–—:=,;]+$/, ''), qty = end?.[2] ?? start?.[1]
    if (name && qty && /\p{L}/u.test(name)) rows.push({ name, qty, weight_kg: w?.[1] ?? '' })
    else notes.push(raw.trim())
  }
  return { rows, notes: notes.join('\n') }
}
export const listText = (items: { name: string; qty: number | string | null; weight_kg: number | string | null }[]) =>
  items.map(i => [i.name, i.qty ?? ''].join(' ').trim() + (i.weight_kg != null && i.weight_kg !== '' ? `, ${i.weight_kg} кг` : '')).join('\n')

export function itemsTotal(items: PackingItem[]) {
  return { rows: items.length, qty: items.reduce((s, i) => s + i.qty, 0), weight: items.reduce((s, i) => s + (i.weight_kg ?? 0), 0) }
}

// Images go to the photo carousel, everything else to documents.
export const isImage = (type: string) => type.startsWith('image/')
export const safeName = (name: string) => name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80)
