// Run: npx tsx src/lib/customs-debt.test.ts
import assert from 'node:assert/strict'
import { customsAmount, customsDebt, customsLeft, netTons, noAmountReason, paidByShipment } from './customs-debt'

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

const common = (usd: number) => ({ shipment_id: null, usd })
assert.deepEqual(customsDebt([a, b, noWeight, noRow, typedOnly], [common(3000)]), { accrued: 10400, paid: 3000, debt: 7400, credit: 0, noAmount: 3 })
assert.deepEqual([customsDebt([b], [common(9000)]).debt, customsDebt([b], [common(9000)]).credit], [0, 3600]) // overpaid: zero debt, the rest is credit
assert.deepEqual(customsDebt([], []), { accrued: 0, paid: 0, debt: 0, credit: 0, noAmount: 0 })
// Paid for a container without a price: the priced one is still owed in full (the real case: TGBU paid $6 150, WHLU unpaid).
const whlu = { id: 'w', weight_tons: 24.86, estimate: 5500 }, tgbu = { id: 't', weight_tons: null }
assert.equal(customsDebt([whlu, tgbu], [{ shipment_id: 't', usd: 6150 }]).debt, 5500)
assert.equal(customsDebt([whlu, tgbu], [{ shipment_id: 'w', usd: 2000 }, common(500)]).debt, 3000)
assert.equal(customsDebt([whlu], [{ shipment_id: 'w', usd: 6000 }]).debt, 0) // overpaying one container does not lower another
const by = paidByShipment([{ shipment_id: 'x', usd: 2000 }, { shipment_id: 'x', usd: 500.1 }, { shipment_id: null, usd: 9000 }])
assert.deepEqual([...by], [['x', 2500.1]]) // a common payment closes no container
assert.equal(customsLeft(5500, by.get('x') ?? 0), 2999.9)
assert.equal(customsLeft(5500, 6000), 0)
assert.equal(customsLeft(null, 100), null)
assert.equal(netTons('24 860'), 24.86)
assert.equal(netTons('24860,5'), 24.8605)
for (const bad of ['', 'abc', '0', '-5', '24,86', '248600']) assert.equal(netTons(bad), null)
console.log('customs-debt: ok')
