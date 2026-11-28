import test from 'node:test'
import assert from 'node:assert/strict'
const { resolveIncome, findAccount, incomeCard, bookedAmount } = await import('../src/lib/income.ts')

const accounts = [
  { id: 'a1', name: 'Касса Шарджа', currency: 'AED' },
  { id: 'a2', name: 'Банк Freedom', currency: 'KZT' },
  { id: 'a3', name: 'Freedom USD', currency: 'USD' },
]
const base = { counterparty: 'Василий Москва', account: 'Шарджа', amount: 7000, currency: 'usd', rate: 3.66, accountAmount: null }

test('foreign currency converts by the rate onto the account', () => {
  const r = resolveIncome(base, accounts)
  assert.ok('draft' in r)
  assert.deepEqual([r.draft.accountId, r.draft.currency, r.draft.accountAmount, r.draft.rate], ['a1', 'USD', 25620, 3.66])
  assert.match(incomeCard(r.draft, true), /7\s000 USD × 3.66 = <b>25\s620 AED<\/b>/u) // ru-RU groups with a no-break space
})

test('an explicit account amount wins over amount × rate', () => {
  const r = resolveIncome({ ...base, accountAmount: 26000 }, accounts)
  assert.equal(r.draft.accountAmount, 26000)
  assert.match(incomeCard(r.draft, true), /→ <b>26\s000 AED<\/b>\n⚠️ По курсу выходит 25\s620 AED/u)
})

test('same currency needs no rate', () => {
  const r = resolveIncome({ ...base, account: 'Freedom USD', rate: null }, accounts)
  assert.deepEqual([r.draft.accountAmount, r.draft.rate], [7000, null])
})

test('missing pieces come back as questions, not guesses', () => {
  assert.match(resolveIncome({ ...base, rate: null }, accounts).error, /Укажите курс/)
  assert.match(resolveIncome({ ...base, account: 'Дубай' }, accounts).error, /не найден.*Касса Шарджа/)
  assert.match(resolveIncome({ ...base, amount: null }, accounts).error, /сумму/)
  assert.equal(findAccount('freedom', accounts), null, 'two accounts match — ambiguous')
})

test('bookedAmount: same currency, rate, explicit account amount, missing rate', () => {
  assert.deepEqual(bookedAmount(500, 'AED', 'AED', 3.6, null), { accountAmount: 500, rate: null })
  assert.deepEqual(bookedAmount(10000, 'USD', 'AED', 3.67, null), { accountAmount: 36700, rate: 3.67 })
  assert.deepEqual(bookedAmount(7000, 'USD', 'AED', null, 26000), { accountAmount: 26000, rate: 3.7143 })
  assert.ok('error' in bookedAmount(7000, 'USD', 'AED', null, null))
  assert.ok('error' in bookedAmount(0, 'AED', 'AED', null, null))
})
