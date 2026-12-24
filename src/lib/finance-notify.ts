// Text for the «Финансы» group when an operation is edited or deleted on the site: who did it and what changed.
export const FINOP_CHAT = -1005608470219 // STI | FinOp: /income and the assistant
export const FINANCE_CHAT = -1005628303757 // «Финансы»: notifications only

export type OpSnapshot = {
  type: string; date: string; counterparty: string | null; client: string | null; account: string | null
  amount: number; currency: string; rate: number | string | null; account_amount: number | string | null
  account_currency: string | null; category: string | null; description: string | null
  shipment: string | null; shipment_usd: number | string | null // the container the payment is counted against, and how many dollars
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const num = (n: number | string) => Number(n).toLocaleString('ru-RU', { maximumFractionDigits: 4 })
const dmy = (d: string) => d.split('-').reverse().join('.')

// Each field as people read it; a change is any field whose text differs.
function fields(o: OpSnapshot): [string, string][] {
  return [
    ['Тип', o.type === 'expense' ? 'Расход' : 'Приход'],
    ['Дата', dmy(o.date)],
    ['Контрагент', o.counterparty || '—'],
    ['Клиент', o.client || '—'],
    ['Счёт', o.account || '—'],
    ['Сумма', `${num(o.amount)} ${o.currency}`],
    ['Курс', o.rate == null ? '—' : num(o.rate)],
    ['На счёт', o.account_amount == null ? '—' : `${num(o.account_amount)} ${o.account_currency ?? ''}`.trim()],
    ['Категория', o.category || '—'],
    ['Описание', o.description || '—'],
    ['Контейнер', o.shipment || '—'],
    ['Засчитано по перевозке', o.shipment_usd == null ? '—' : `${num(o.shipment_usd)} $`],
  ]
}

const title = (o: OpSnapshot) => `${o.type === 'expense' ? 'Расход' : 'Приход'} ${dmy(o.date)} · ${o.counterparty || o.client || '—'} · ${num(o.account_amount ?? o.amount)} ${o.account_currency ?? o.currency}`

export function editedText(before: OpSnapshot, after: OpSnapshot, who: string): string | null {
  const a = new Map(fields(after))
  const diff = fields(before).filter(([k, v]) => a.get(k) !== v).map(([k, v]) => `${k}: ${esc(v)} → <b>${esc(a.get(k)!)}</b>`)
  if (!diff.length) return null
  return [`✏️ <b>Операция изменена</b> — ${esc(who)}`, esc(title(before)), '', ...diff].join('\n')
}

export function deletedText(before: OpSnapshot, who: string): string {
  return [`🗑 <b>Операция удалена</b> — ${esc(who)}`, esc(title(before)), ...(before.account ? [`Счёт: ${esc(before.account)}`] : [])].join('\n')
}
