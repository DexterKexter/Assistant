// Run: npx tsx src/lib/hidden-costs.test.ts
import assert from 'node:assert/strict'
import { asksCosts, dropCosts, hidesCosts } from './hidden-costs'

assert.equal(hidesCosts('manager'), true)
for (const r of ['admin', 'accountant', 'auto', 'declarant', null]) assert.equal(hidesCosts(r), false)
assert.equal(asksCosts('select sum(CUSTOMS_COST) from shipments'), true)
assert.equal(asksCosts('select * from customs_grid'), true)
assert.equal(asksCosts('select customs_date, price from shipments'), false)
assert.deepEqual(dropCosts([{ id: 1, customs_cost: 5, s: { truck_cost: 2, price: 3 } }]), [{ id: 1, s: { price: 3 } }])
console.log('ok')
