// Counterparties are not a table of their own: they are the names on transactions (or the linked client),
// grouped case-insensitively. Sums stay per currency — what reached the account, in the account's currency.
export type CpTx = {
  type: string; amount: number; currency: string; account_amount: number | string | null; date: string
  counterparty: string | null; client: { name: string } | null; account: { currency: string } | null
}
export type Counterparty = { name: string; count: number; last: string; client: boolean; totals: [string, number][] }

// Grouping key: the written name, or the linked client's; case and spacing do not matter.
export const cpKey = (t: Pick<CpTx, 'counterparty' | 'client'>) =>
  (t.counterparty || t.client?.name || '').trim().toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ')

export function groupCounterparties(txs: CpTx[]): Counterparty[] {
  const by = new Map<string, Counterparty & { sums: Map<string, number> }>()
  for (const t of txs) {
    const name = (t.counterparty || t.client?.name || '').trim()
    if (!name) continue
    const key = cpKey(t)
    const g = by.get(key) ?? { name, count: 0, last: '', client: false, totals: [], sums: new Map() }
    const cur = t.account?.currency ?? t.currency
    const v = Number(t.account_amount ?? t.amount) * (t.type === 'expense' ? -1 : 1)
    g.sums.set(cur, (g.sums.get(cur) ?? 0) + v)
    g.count++
    if (t.date > g.last) g.last = t.date
    g.client ||= !!t.client
    by.set(key, g)
  }
  return [...by.values()]
    .map(({ sums, ...g }) => ({ ...g, totals: [...sums] }))
    .sort((a, b) => b.last.localeCompare(a.last) || a.name.localeCompare(b.name))
}
