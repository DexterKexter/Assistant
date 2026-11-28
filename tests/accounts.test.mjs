import test from 'node:test'
import assert from 'node:assert/strict'
const { totalsByCurrency, maskNumber } = await import('../src/lib/accounts.ts')

test('totals are per currency, skip archived accounts, accept numeric strings', () => {
  const totals = totalsByCurrency([
    { currency: 'USD', balance: '100.50', archived_at: null },
    { currency: 'KZT', balance: 5000, archived_at: null },
    { currency: 'USD', balance: 20, archived_at: null },
    { currency: 'USD', balance: 999, archived_at: '2026-11-01' },
  ])
  assert.deepEqual(totals, [['KZT', 5000], ['USD', 120.5]])
})

test('account number shows only its last four digits', () => {
  assert.equal(maskNumber('KZ12 3456 7890 1234'), '•• 1234')
  assert.equal(maskNumber('123'), '123')
  assert.equal(maskNumber(null), '')
})

test('current balance = opening + incomes − expenses booked onto the account', async () => {
  const { withMovements } = await import('../src/lib/accounts.ts')
  const [a, b] = withMovements([{ id: 'a', balance: '100' }, { id: 'b', balance: 0 }], [
    { account_id: 'a', type: 'income', amount: 7000, account_amount: '25620' },
    { account_id: 'a', type: 'expense', amount: 20, account_amount: null },
    { account_id: null, type: 'income', amount: 999, account_amount: null },
  ])
  assert.equal(a.balance, 25700)
  assert.equal(b.balance, 0)
})
