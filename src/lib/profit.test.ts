// Run: npx tsx src/lib/profit.test.ts
import assert from 'node:assert/strict'
import { priceEstimator, profitCost, profitGap, profitState, profitTotals } from './profit'

const base = { price: 10000, delivery_cost: 7000, customs: 1500, truck_cost: null, additional_cost: null }
const paid = { ...base, paid: 10000 }
const part = { ...base, paid: 4000 }
const noPrice = { ...base, price: null, paid: 0 }
const noSupplier = { ...base, delivery_cost: 0, paid: 10000 }

assert.equal(profitCost(paid), 8500)
assert.equal(profitState(paid), 'received')
assert.equal(profitState(part), 'expected') // a part payment: the whole margin is still expected
assert.equal(profitGap(noPrice), 'нет цены клиенту')
assert.equal(profitGap(noSupplier), 'нет цены поставщика')
assert.deepEqual(profitTotals([paid, part, noPrice, noSupplier], 500), { received: 1500, expected: 1500, overheads: 500, net: 1000, unknown: 2 })

const dubai = { origin: 'Дубай', destination_station: 'Актау Порт', container_size: 40 }
const est = priceEstimator([
  { ...dubai, price: 16000, delivery_cost: 7000 }, { ...dubai, price: 17000, delivery_cost: 7400 }, { ...dubai, price: 30000, delivery_cost: null },
  { ...dubai, destination_station: 'Сары-агаш', price: null, delivery_cost: 9000 },
])
assert.deepEqual(est(dubai), { price: 17000, delivery_cost: 7400 }) // medians; the outlier 30000 does not pull the price up
assert.deepEqual(est({ ...dubai, destination_station: 'Сары-агаш' }), { price: 17000, delivery_cost: 7400 }) // under 3 on the route → same origin and size
assert.deepEqual(est({ ...dubai, container_size: 20 }), { price: null, delivery_cost: null })
console.log('profit ok')
