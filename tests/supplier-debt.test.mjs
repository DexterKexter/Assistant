import test from 'node:test'
import assert from 'node:assert/strict'
const { supplierDebt, paidUsd, reachedBorder } = await import('../src/lib/supplier-debt.ts')

const ships = [
  { delivery_cost: 6000, reachedBorder: true },
  { delivery_cost: 5000, reachedBorder: true },
  { delivery_cost: 7000, reachedBorder: false }, // still before the border: not owed yet
  { delivery_cost: null, reachedBorder: true },
]

test('current = shipments at or past the KZ border minus payments; total = all minus payments', () => {
  assert.deepEqual(supplierDebt(ships, 0), { total: 18000, current: 11000 })
  assert.deepEqual(supplierDebt(ships, 4000), { total: 14000, current: 7000 })
  assert.deepEqual(supplierDebt(ships, 11000), { total: 7000, current: 0 })
  assert.deepEqual(supplierDebt(ships, 20000), { total: 0, current: 0 })
})

test('border reached: arrival or any later stage', () => {
  assert.equal(reachedBorder({ arrival_date: '2026-11-04' }), true)
  assert.equal(reachedBorder({ delivery_date: '2026-11-04' }), true)
  assert.equal(reachedBorder({ is_completed: true }), true)
  assert.equal(reachedBorder({ arrival_date: null }), false)
})

test('payments count in USD only', () => {
  assert.equal(paidUsd({ amount: 500, currency: 'USD', account_amount: 1835, account: { currency: 'AED' } }), 500)
  assert.equal(paidUsd({ amount: 1835, currency: 'AED', account_amount: 500, account: { currency: 'USD' } }), 500)
  assert.equal(paidUsd({ amount: 230000, currency: 'KZT', account_amount: null, account: { currency: 'KZT' } }), 0)
})
