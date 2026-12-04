// A shipment file's name for people. Uploads put the paper's type into the stored file name
// (…/files/1733300000000_invoice_Invoice.pdf); older files have none and keep «Документ N».
const TYPES: [RegExp, string][] = [
  [/_invoice_/i, 'Инвойс'], [/_(list|excel)_/i, 'Упаковочный лист'], [/_bl_/i, 'Коносамент'], [/_requisites_/i, 'Реквизиты'],
  [/_customs_/i, 'Таможенная декларация'], [/_waybill_/i, 'Накладная из порта'], [/_contract_pdf_/i, 'Договор'],
]

export function docLabel(url: string, i: number): string {
  const file = decodeURIComponent(url.split('?')[0].split('/').pop() ?? '')
  return TYPES.find(([re]) => re.test(file))?.[1] ?? `Документ ${i + 1}`
}
