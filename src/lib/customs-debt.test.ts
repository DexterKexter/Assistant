// Run: npx tsx src/lib/customs-debt.test.ts
import assert from 'node:assert/strict'
import { customsAmount, customsDebt, noAmountReason } from './customs-debt'

const typed = { customs_cost: 5000, weight_tons: 20, estimate: 5400 }
const grid = { customs_cost: null, weight_tons: 22, estimate: 5400 }
const noWeight = { customs_cost: null, weight_tons: null }
const noRow = { customs_cost: null, weight_tons: 30, estimate: null }

assert.equal(customsAmount(typed), 5000) // typed in the card wins over the grid
assert.equal(customsAmount(grid), 5400)
assert.equal(customsAmount({ customs_cost: 0, weight_tons: 20, estimate: 5400 }), 0) // a typed zero is a real amount
assert.equal(customsAmount(noWeight), null)
assert.equal(noAmountReason(noWeight), 'нет веса')
assert.equal(noAmountReason(noRow), 'нет в сетке')

assert.deepEqual(customsDebt([typed, grid, noWeight, noRow], 3000), { accrued: 10400, debt: 7400, noAmount: 2 })
assert.equal(customsDebt([grid], 9000).debt, 0) // overpaid never goes negative
assert.deepEqual(customsDebt([], 0), { accrued: 0, debt: 0, noAmount: 0 })
console.log('customs-debt: ok')
