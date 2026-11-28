// "/income" in the Telegram bot: a free-text receipt ("Василий Москва Шарджа принял 7000$ по курсу 3.66")
// is parsed by the model into ParsedIncome, then checked here against the real accounts before anything is saved.

export type ParsedIncome = {
  counterparty: string | null
  account: string | null // account name as written
  amount: number | null
  currency: string | null // ISO code the money came in
  rate: number | null // account currency per 1 unit of `currency`
  accountAmount: number | null // amount that reached the account, if written explicitly
}
export type AccountRef = { id: string; name: string; currency: string }
export type IncomeDraft = {
  counterparty: string; accountId: string; accountName: string; accountCurrency: string
  amount: number; currency: string; rate: number | null; accountAmount: number
}

const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim()

// Account by name: exact first, then one that contains the words (or is contained by them). Ambiguity counts as not found.
export function findAccount(name: string | null, accounts: AccountRef[]): AccountRef | null {
  if (!name) return null
  const n = norm(name)
  const exact = accounts.filter(a => norm(a.name) === n)
  if (exact.length === 1) return exact[0]
  const loose = accounts.filter(a => norm(a.name).includes(n) || n.includes(norm(a.name)))
  return loose.length === 1 ? loose[0] : null
}

const round2 = (n: number) => Math.round(n * 100) / 100

export function resolveIncome(p: ParsedIncome, accounts: AccountRef[]): { draft: IncomeDraft } | { error: string } {
  if (!p.amount || p.amount <= 0 || !p.currency) return { error: 'Не понял сумму и валюту. Пример: /income Василий Москва, касса Шарджа, 7000 USD по курсу 3.66' }
  if (!p.counterparty?.trim()) return { error: 'Не понял, от кого деньги. Укажите контрагента.' }
  const account = findAccount(p.account, accounts)
  if (!account) {
    const list = accounts.map(a => `${a.name} (${a.currency})`).join(', ') || 'счетов пока нет'
    return { error: `${p.account ? `Счёт «${p.account}» не найден.` : 'Не указан счёт.'} Есть: ${list}.` }
  }
  const currency = p.currency.toUpperCase()
  let accountAmount: number
  if (currency === account.currency) accountAmount = p.amount
  else if (p.accountAmount && p.accountAmount > 0) accountAmount = p.accountAmount
  else if (p.rate && p.rate > 0) accountAmount = round2(p.amount * p.rate)
  else return { error: `Счёт «${account.name}» в ${account.currency}, а сумма в ${currency}. Укажите курс или сумму в ${account.currency}.` }
  return {
    draft: {
      counterparty: p.counterparty.trim(), accountId: account.id, accountName: account.name, accountCurrency: account.currency,
      amount: p.amount, currency, rate: currency === account.currency ? null : (p.rate ?? Math.round(accountAmount / p.amount * 10000) / 10000), accountAmount,
    },
  }
}

const money = (n: number, cur: string) => `${n.toLocaleString('ru-RU', { maximumFractionDigits: 2 })} ${cur}`

// Confirmation card (Telegram HTML). Shows the conversion so a wrong rate is visible before saving.
export function incomeCard(d: IncomeDraft, clientFound: boolean): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const byRate = d.rate ? round2(d.amount * d.rate) : d.accountAmount
  const sum = d.currency === d.accountCurrency
    ? `<b>${money(d.amount, d.currency)}</b>`
    : byRate === d.accountAmount
      ? `${money(d.amount, d.currency)} × ${d.rate} = <b>${money(d.accountAmount, d.accountCurrency)}</b>`
      // The written account amount wins, but a mismatch with the rate is shown so a typo gets caught.
      : `${money(d.amount, d.currency)} по курсу ${d.rate} → <b>${money(d.accountAmount, d.accountCurrency)}</b>\n⚠️ По курсу выходит ${money(byRate, d.accountCurrency)}`
  return [
    '💰 <b>Приход</b> — проверьте и запишите',
    '',
    `👤 ${esc(d.counterparty)}${clientFound ? '' : ' <i>(нет в клиентах)</i>'}`,
    `🏦 ${esc(d.accountName)}`,
    `💵 ${sum}`,
  ].join('\n')
}

// Edit form: what reaches the account. Same currency → the amount itself; otherwise the typed account amount wins, else amount × rate.
export function bookedAmount(amount: number, currency: string, accountCurrency: string, rate: number | null, accountAmount: number | null):
  { accountAmount: number; rate: number | null } | { error: string } {
  if (!(amount > 0)) return { error: 'Укажите сумму' }
  if (currency === accountCurrency) return { accountAmount: amount, rate: null }
  if (accountAmount && accountAmount > 0) return { accountAmount, rate: rate && rate > 0 ? rate : Math.round(accountAmount / amount * 10000) / 10000 }
  if (rate && rate > 0) return { accountAmount: round2(amount * rate), rate }
  return { error: `Счёт в ${accountCurrency}, сумма в ${currency}: укажите курс или сумму на счёт` }
}
