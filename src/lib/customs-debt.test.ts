// Run: npx tsx src/lib/customs-debt.test.ts
import assert from 'node:assert/strict'
import { customsAmount, customsDebt, netTons, noAmountReason } from './customs-debt'

const a = { weight_tons: 20, estimate: 5000 }
const b = { weight_tons: 22, estimate: 5400 }
const noWeight = { weight_tons: null }
const noRow = { weight_tons: 30, estimate: null }
const typedOnly = { weight_tons: null, customs_cost: 3500 } // typed in the card, no grid price: not counted

assert.equal(customsAmount(b), 5400)
assert.equal(customsAmount(noWeight), null)
assert.equal(customsAmount(typedOnly), null)
assert.equal(noAmountReason(noWeight), 'нет веса')
assert.equal(noAmountReason(noRow), 'нет в сетке')

assert.deepEqual(customsDebt([a, b, noWeight, noRow, typedOnly], 3000), { accrued: 10400, debt: 7400, noAmount: 3 })
assert.equal(customsDebt([b], 9000).debt, 0) // overpaid never goes negative
assert.deepEqual(customsDebt([], 0), { accrued: 0, debt: 0, noAmount: 0 })
assert.equal(netTons('24 860'), 24.86)
assert.equal(netTons('24860,5'), 24.8605)
for (const bad of ['', 'abc', '0', '-5', '24,86', '248600']) assert.equal(netTons(bad), null)
console.log('customs-debt: ok')
