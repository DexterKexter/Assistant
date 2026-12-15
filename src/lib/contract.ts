// Supply contract (договор поставки) generated per shipment: buyer = client's company, supplier = recipient.
export type ContractItem = { name: string; qty: number; price: number }
export type ContractData = {
  no: string; date: string; city: string; inv_no: string
  items: ContractItem[]; currency: 'RUB' | 'KZT' | 'USD'
  address: string; payment_days: number; delivery_days: string; with_delivery: boolean
  buyer_id?: string | null; seller_id?: string | null // picked client / recipient; default is the shipment's own
  buyer?: Party; seller?: Party; bank?: Bank // the parties as typed in this contract; contracts saved before 10.12.2026 have none
  draft_pdf?: string | null // our PDF for the client to sign; shipments.contract_pdf holds only the signed one
  sent_at?: string | null // when the draft went to the client
  // Changed after it was saved: still waiting for the signature, marked with when and by whom. Cleared when sent again.
  edited_at?: string | null; edited_by?: string | null
}
// «Исправлен 15.12.2026, Айгерим»
export const editedNote = (c: ContractData | null) => c?.edited_at ? `Исправлен ${new Date(c.edited_at).toLocaleDateString('ru-RU')}${c.edited_by ? `, ${c.edited_by}` : ''}` : ''
// Saved (our PDF made) or sent → wait for the client's signature → signed copy attached to the shipment.
export type ContractStage = 'todo' | 'wait' | 'signed'
export const contractStage = (s: { contract_pdf: string | null; contract: ContractData | null }): ContractStage =>
  s.contract_pdf ? 'signed' : s.contract?.draft_pdf || s.contract?.sent_at ? 'wait' : 'todo'
export const STAGE = {
  todo: { label: 'Не отправлен', tone: 'gray' },
  wait: { label: 'Ждём подпись', tone: 'amber' }, signed: { label: 'Подписан', tone: 'green' },
} as const
// Our own contract PDF carries this mark: uploaded back as «the signed copy» it is refused, it has no client signature.
export const UNSIGNED_MARK = 'STI-UNSIGNED-CONTRACT'
// The file is our unsigned contract: it has the mark, or it is byte for byte the saved draft (drafts made before the mark).
export async function isOurUnsigned(file: Blob, draftUrl?: string | null) {
  if ((await file.slice(0, 64).text()).includes(UNSIGNED_MARK)) return true
  if (!draftUrl) return false
  const draft = await fetch(draftUrl).then(r => r.ok ? r.blob() : null).catch(() => null)
  if (!draft || draft.size !== file.size) return false
  const hash = async (b: Blob) => new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer())).join()
  return await hash(draft) === await hash(file)
}
export const UNSIGNED_ERROR = 'Это неподписанный договор из системы. Загрузите копию, которую подписал клиент'
// Contracts are made for containers going to Russia only: PostgREST list of cities that are not Russia.
// ponytail: cities carry no country; anything outside this list (Kazakhstan, Belarus) counts as Russia. A country column on the city reference if it drifts.
export const NOT_RF = '(' + ['Алматы', 'Астана', 'Актау', 'Шымкент', 'Актобе', 'Кызылорда', 'Караганды', 'Петропавл', 'Оскемен', 'Семей', 'Атырау', 'Тараз',
  'Павлодар', 'Костанай', 'Уральск', 'Талдыкорган', 'Туркестан', 'Жезказган', 'Кокшетау', 'Экибастуз', 'Минск', 'Пинск'].map(c => `"${c}"`).join(',') + ')'
// Number of an uploaded contract, from its file name: «КИВИ ГРУПП ООО Договор № 60_compressed.pdf»,
// or with the Cyrillic flattened to underscores on upload: «…____139_compressed.pdf».
export function pdfNo(url: string | null | undefined): string | null {
  if (!url) return null
  let f = url.split('?')[0].split('/').pop() ?? ''
  try { f = decodeURIComponent(f) } catch {}
  return f.match(/№\s*(\d+)/)?.[1] ?? f.match(/_(\d{1,4})(?:_compressed|\.pdf|\.docx)/i)?.[1] ?? null
}
export const contractTotal = (c: ContractData) => c.items.reduce((s, i) => s + i.qty * i.price, 0)

export type Party = { legal_name: string | null; signer: string | null; signer_short: string | null; requisites: string | null }
export type Bank = { bin: string | null; iik: string | null; kbe: string | null; bank: string | null; bik: string | null }

// What a contract cannot be saved or printed without, in words for the accountant. The buyer's «в лице» is optional: sole traders have none.
export function contractMissing(c: ContractData, buyer: Party, seller: Party, bank: Bank): string[] {
  const checks: [unknown, string][] = [
    [c.no.trim(), 'номер договора'], [c.date, 'дата'], [c.city, 'город'],
    [c.items.length && c.items.every(i => i.name.trim() && i.qty > 0), 'товар и количество'], [contractTotal(c) > 0 && c.items.every(i => i.price >= 0), 'сумма'],
    [c.inv_no.trim(), 'номер счёта'], [c.payment_days > 0, 'срок оплаты'], [c.delivery_days.trim(), 'срок поставки'], [c.address.trim(), 'пункт назначения'],
    [buyer.legal_name?.trim(), 'название покупателя'], [buyer.signer_short?.trim(), 'подпись покупателя (ФИО)'], [buyer.requisites?.trim(), 'реквизиты покупателя'],
    [seller.legal_name?.trim(), 'название поставщика'], [seller.signer?.trim(), 'поставщик «в лице»'], [seller.signer_short?.trim(), 'подпись поставщика (ФИО)'], [seller.requisites?.trim(), 'реквизиты поставщика'],
    [bank.bin?.trim(), 'БИН поставщика'], [bank.iik?.trim(), 'ИИК'], [bank.kbe?.trim(), 'Кбе'], [bank.bank?.trim(), 'банк'], [bank.bik?.trim(), 'БИК'],
  ]
  return checks.filter(([ok]) => !ok).map(([, name]) => name)
}

const ONES = [['', 'один', 'два'], ['', 'одна', 'две']]
const UNITS = ['', '', '', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять']
const TEENS = ['десять', 'одиннадцать', 'двенадцать', 'тринадцать', 'четырнадцать', 'пятнадцать', 'шестнадцать', 'семнадцать', 'восемнадцать', 'девятнадцать']
const TENS = ['', '', 'двадцать', 'тридцать', 'сорок', 'пятьдесят', 'шестьдесят', 'семьдесят', 'восемьдесят', 'девяносто']
const HUNDREDS = ['', 'сто', 'двести', 'триста', 'четыреста', 'пятьсот', 'шестьсот', 'семьсот', 'восемьсот', 'девятьсот']

// 1 рубль / 2 рубля / 5 рублей
export function plural(n: number, forms: [string, string, string]) {
  const m10 = n % 10, m100 = n % 100
  return forms[m10 === 1 && m100 !== 11 ? 0 : m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20) ? 1 : 2]
}

function triad(n: number, fem: boolean) {
  const h = Math.floor(n / 100), t = Math.floor((n % 100) / 10), u = n % 10
  const out = [HUNDREDS[h]]
  if (t === 1) out.push(TEENS[u])
  else { out.push(TENS[t]); out.push(u < 3 ? ONES[fem ? 1 : 0][u] : UNITS[u]) }
  return out.filter(Boolean).join(' ')
}

const SCALES: { fem: boolean; forms: [string, string, string] }[] = [
  { fem: true, forms: ['тысяча', 'тысячи', 'тысяч'] },
  { fem: false, forms: ['миллион', 'миллиона', 'миллионов'] },
  { fem: false, forms: ['миллиард', 'миллиарда', 'миллиардов'] },
]

// 747000 → «Семьсот сорок семь тысяч»
export function numberToWords(n: number) {
  n = Math.floor(n)
  if (n === 0) return 'Ноль'
  const parts: string[] = []
  parts.push(triad(n % 1000, false))
  n = Math.floor(n / 1000)
  for (let i = 0; n > 0; i++, n = Math.floor(n / 1000)) {
    const t = n % 1000
    if (t) parts.unshift(`${triad(t, SCALES[i].fem)} ${plural(t, SCALES[i].forms)}`)
  }
  const s = parts.filter(Boolean).join(' ')
  return s[0].toUpperCase() + s.slice(1)
}

const MAJOR: Record<ContractData['currency'], [string, string, string]> = {
  RUB: ['рубль', 'рубля', 'рублей'], KZT: ['тенге', 'тенге', 'тенге'], USD: ['доллар США', 'доллара США', 'долларов США'],
}
const MINOR: Record<ContractData['currency'], [string, string, string]> = {
  RUB: ['копейка', 'копейки', 'копеек'], KZT: ['тиын', 'тиына', 'тиынов'], USD: ['цент', 'цента', 'центов'],
}

// 747000 RUB → «Семьсот сорок семь тысяч рублей 00 копеек»
export function amountInWords(amount: number, cur: ContractData['currency']) {
  const whole = Math.floor(amount), cents = Math.round((amount - whole) * 100)
  return `${numberToWords(whole)} ${plural(whole, MAJOR[cur])} ${String(cents).padStart(2, '0')} ${plural(cents, MINOR[cur])}`
}

export const fmtMoney = (n: number) => n.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

if (process.env.NODE_ENV === 'test') {
  console.assert(numberToWords(747000) === 'Семьсот сорок семь тысяч')
  console.assert(numberToWords(1021) === 'Одна тысяча двадцать один')
  console.assert(amountInWords(747000, 'RUB') === 'Семьсот сорок семь тысяч рублей 00 копеек')
}
