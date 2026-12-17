// A shipment file's name for people. Uploads put the paper's type into the stored file name
// (…/files/1733300000000_invoice_Invoice.pdf) or its folder (…/declaration/…, …/release/…);
// older files have none and keep «Документ N».
const TYPES: [RegExp, string][] = [
  [/_invoice_/i, 'Инвойс'], [/_(list|excel)_/i, 'Упаковочный лист'], [/_bl_/i, 'Коносамент'], [/_requisites_/i, 'Реквизиты'],
  [/_customs_|\/declaration\//i, 'Таможенная декларация'], [/\/release\//i, 'Документ о выпуске'], [/_waybill_/i, 'Накладная из порта'], [/_contract_pdf_/i, 'Договор'],
  [/_esf_/i, 'ЭСФ'], [/_snt_/i, 'СНТ'], [/_tax_letter_/i, 'Сопроводительное письмо с Налоговой'], [/_nakladnaya_/i, 'Накладная'],
]

const path = (url: string) => decodeURIComponent(url.split('?')[0])
const typeOf = (url: string) => TYPES.find(([re]) => re.test(path(url)))?.[1]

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
