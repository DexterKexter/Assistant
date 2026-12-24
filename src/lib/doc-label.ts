// A shipment file's name for people. Uploads put the paper's type into the stored file name right after the time
// (…/files/1733300000000_invoice_Invoice.pdf) or its folder (…/declaration/…, …/release/…);
// older files have none and keep «Документ N».
const TYPES: Record<string, string> = {
  invoice: 'Инвойс', list: 'Упаковочный лист', excel: 'Упаковочный лист', bl: 'Коносамент', requisites: 'Реквизиты',
  customs: 'Таможенная декларация', release: 'Документ о выпуске', waybill: 'Накладная из порта', contract_pdf: 'Договор',
  esf: 'ЭСФ', snt: 'СНТ', tax_letter: 'Сопроводительное письмо с Налоговой', nakladnaya: 'Накладная', client: 'Файл клиента',
}
const MARK = /^\d+_(invoice|list|excel|bl|requisites|customs|waybill|contract_pdf|esf|snt|tax_letter|nakladnaya)_/i

const OLD_LINK_END = Date.UTC(2027, 0, 1)
const path = (url: string) => decodeURIComponent(url.split('?')[0])
// The type the system wrote (folder, or the tag right after the time) — never a word from the uploader's own file name.
export function docKind(url: string): string | undefined {
  const p = path(url), file = p.split('/').pop() ?? ''
  if (p.includes('/declaration/')) return 'customs'
  if (p.includes('/release/')) return 'release'
  // The client's link used to store the file from its «Инвойс» field as <time>_invoice_<n>_<name>.
  // The invoice is ours, a client never supplies one: that file is the client's paper, not the invoice.
  // Staff files are named <time>_invoice_<name> too, and a name may start with «1_»: only files from before the link
  // stopped taking invoices (end of 2026) are read this way.
  const old = file.match(/^(\d+)_invoice_\d_/i)
  if (old && Number(old[1]) < OLD_LINK_END) return 'client'
  // The old link kept the sheet's files (PDF, Excel) under loading/; the new one keeps only cargo photos there, and those are not in the documents.
  if (p.includes('/loading/')) return 'list'
  return file.match(MARK)?.[1].toLowerCase()
}
const typeOf = (url: string) => TYPES[docKind(url) ?? '']

export function docLabel(url: string, i: number): string {
  return typeOf(url) ?? `Документ ${i + 1}`
}

// Labels for a whole list: a type that appears more than once is numbered in upload order
// («Таможенная декларация 1», «Таможенная декларация 2»).
export function docLabels(urls: string[]): string[] {
  const types = urls.map(typeOf)
  const total = new Map<string, number>()
  types.forEach(t => t && total.set(t, (total.get(t) ?? 0) + 1))
  const seen = new Map<string, number>()
  return types.map((t, i) => {
    if (!t) return `Документ ${i + 1}`
    const n = (seen.get(t) ?? 0) + 1
    seen.set(t, n)
    return total.get(t)! > 1 ? `${t} ${n}` : t
  })
}

// The name the file had on the uploader's computer (after safeName), without our timestamp and type tag.
export function docFileName(url: string): string {
  const file = path(url).split('/').pop() ?? ''
  return file.replace(/^\d+_/, '').replace(/^(invoice|list|excel|bl|requisites|customs|waybill|contract_pdf|esf|snt|tax_letter|nakladnaya|other)_/i, '')
}
