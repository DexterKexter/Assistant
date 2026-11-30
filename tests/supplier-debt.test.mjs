import test from 'node:test'
import assert from 'node:assert/strict'
const { supplierDebt, paidUsd } = await import('../src/lib/supplier-debt.ts')

const ships = [
  { delivery_cost: 6000, delivered: true },
  { delivery_cost: 5000, delivered: true },
  { delivery_cost: 7000, delivered: false },
  { delivery_cost: null, delivered: false },
]

test('total = all delivery costs minus payments; current = the part for shipments on the way', () => {
  assert.deepEqual(supplierDebt(ships, 0), { total: 18000, current: 7000 })
  assert.deepEqual(supplierDebt(ships, 12000), { total: 6000, current: 6000 }) // old ones paid, part of the open one too
  assert.deepEqual(supplierDebt(ships, 20000), { total: 0, current: 0 }) // overpaid: no debt
})

test('payments count in USD only', () => {
  assert.equal(paidUsd({ amount: 500, currency: 'USD', account_amount: 1835, account: { currency: 'AED' } }), 500)
  assert.equal(paidUsd({ amount: 1835, currency: 'AED', account_amount: 500, account: { currency: 'USD' } }), 500)
  assert.equal(paidUsd({ amount: 230000, currency: 'KZT', account_amount: null, account: { currency: 'KZT' } }), 0)
})
