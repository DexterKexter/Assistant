// Packing list the client fills on the public page (/load/<token>): rows of name / quantity / weight.
export type PackingItem = { name: string; qty: number; weight_kg: number | null }
export const MAX_FILES = 20
export const MAX_FILE_MB = 4 // one file per request, and the host refuses a request body over ~4.5 MB
export const MAX_ITEMS = 300
export const MAX_PARSES = 20 // photo/PDF auto-parse calls per link

// «1,200» / «1.200» / «1 000» are thousands (exactly three digits after each separator), «1,5» is one and a half.
const num = (v: unknown) => {
  if (typeof v === 'number') return v
  const s = String(v ?? '').replace(/\s/g, '')
  return Number(/^[1-9]\d{0,2}([.,]\d{3})+$/.test(s) ? s.replace(/[.,]/g, '') : s.replace(',', '.'))
}

// Blank rows are dropped; a started row needs a name and a quantity, weight is optional.
export function cleanItems(raw: unknown): { items: PackingItem[] } | { error: string } {
  if (!Array.isArray(raw)) return { items: [] }
  const items: PackingItem[] = []
  for (const [i, r] of raw.entries()) {
    const row = (r ?? {}) as Record<string, unknown>
    const name = String(row.name ?? '').trim().slice(0, 200)
    const qtyRaw = String(row.qty ?? '').trim(), wRaw = String(row.weight_kg ?? '').trim()
    if (!name && !qtyRaw && !wRaw) continue
    const qty = num(typeof row.qty === 'number' ? row.qty : qtyRaw), w = wRaw ? num(typeof row.weight_kg === 'number' ? row.weight_kg : wRaw) : null // a real number is taken as is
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
const N = String.raw`\d{1,3}(?:[ \u00a0]\d{3})+|\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?`
const UNITS = String.raw`шт|штук|pcs|pc|мест[оа]?|ctns?|cartons?|короб(?:ок|ки|ка)|кор|box(?:es)?|упак(?:овок|овки|овка)?|уп|pkgs?|packages?|bags?|меш(?:ков|ка|ок)|рулон(?:ов|а)?|sets?|компл|pallets?|паллет[аы]?`
const WEIGHT = new RegExp(String.raw`[\s,;]+(${N})\s*(?:кг|kg)\.?$`, 'i')
const TAIL = /\s*(\([^()]*\))$/ // «Бампер 10 (б/у)»: the remark in brackets belongs to the name
// The name is matched lazily, so «Cartons 1 000» is 1000 cartons and not «Cartons 1» × 000.
const END = new RegExp(String.raw`^(.*?\S)[\s\-–—:=x×х]+(${N})\s*(?:${UNITS})?\.?$`, 'i')
const START = new RegExp(String.raw`^(${N})\s*(?:шт|штук|pcs|pc|x|×|х)?\.?\s+(.*\S)$`, 'i')
export function parseListText(text: string): { rows: { name: string; qty: string; weight_kg: string }[]; notes: string } {
  const rows: { name: string; qty: string; weight_kg: string }[] = [], notes: string[] = []
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.trim().replace(/^[-–—•*]\s*/, '')
    if (!line) continue
    const cut = (re: RegExp) => { const m = line.match(re); if (m) line = line.slice(0, m.index).trim(); return m?.[1] }
    const tail = cut(TAIL), w = cut(WEIGHT), tail2 = tail ? undefined : cut(TAIL) // the remark may stand before or after the weight
    const end = line.match(END)
    const start = end ? null : line.match(START)
    const name = (end?.[1] ?? start?.[2] ?? '').replace(/[\s\-–—:=,;]+$/, ''), qty = end?.[2] ?? start?.[1]
    if (name && qty && /\p{L}/u.test(name)) rows.push({ name: [name, tail ?? tail2].filter(Boolean).join(' '), qty: String(num(qty)), weight_kg: w ? String(num(w)) : '' })
    else notes.push(raw.trim())
  }
  return { rows, notes: notes.join('\n') }
}
// Numbers go back to text rounded to 0.01, so a weight like 1.234 is not read back as a thousand.
const out = (v: number | string | null) => typeof v === 'number' ? Math.round(v * 100) / 100 : v ?? ''
export const listText = (items: { name: string; qty: number | string | null; weight_kg: number | string | null }[]) =>
  items.map(i => [i.name, out(i.qty)].join(' ').trim() + (i.weight_kg != null && i.weight_kg !== '' ? `, ${out(i.weight_kg)} кг` : '')).join('\n')

export function itemsTotal(items: PackingItem[]) {
  return { rows: items.length, qty: items.reduce((s, i) => s + i.qty, 0), weight: items.reduce((s, i) => s + (i.weight_kg ?? 0), 0) }
}

// Images go to the photo carousel, everything else to documents.
export const isImage = (type: string) => type.startsWith('image/')
export const safeName = (name: string) => name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80)
// A client's file name in storage: no underscores, so no «_invoice_» / «_list_» inside the name itself can be taken for our type tag.
export const clientName = (name: string) => safeName(name).replace(/_/g, '-')
