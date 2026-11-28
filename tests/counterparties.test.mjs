import { test } from 'node:test'
import assert from 'node:assert/strict'
import { groupCounterparties } from '../src/lib/counterparties.ts'

const tx = (o) => ({ type: 'income', amount: 0, currency: 'AED', account_amount: null, date: '2026-11-01', counterparty: null, client: null, account: null, ...o })

test('groups by name case-insensitively, sums per account currency, expenses negative', () => {
  const r = groupCounterparties([
    tx({ counterparty: 'Ленар', amount: 10000, currency: 'USD', account_amount: '36700', account: { currency: 'AED' }, date: '2026-11-28' }),
    tx({ counterparty: 'ленар ', amount: 700, account: { currency: 'AED' } }),
    tx({ counterparty: 'Ленар', type: 'expense', amount: 50, currency: 'USD' }),
    tx({ client: { name: 'Туран' }, amount: 5 }),
    tx({}),
  ])
  assert.equal(r.length, 2)
  assert.deepEqual(r[0], { name: 'Ленар', count: 3, last: '2026-11-28', client: false, totals: [['AED', 37400], ['USD', -50]] })
  assert.equal(r[1].client, true)
})
