// Run: npx tsx src/lib/profit.test.ts
import assert from 'node:assert/strict'
import { priceEstimator, truckEstimator, monthFlows, flowBalance, profitCost, profitGap, profitState, profitTotals } from './profit'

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

const dubai = { origin: 'Дубай', destination_station: 'Актау Порт', container_size: 40, departure_date: '2026-12-10' }
const est = priceEstimator([
  { ...dubai, departure_date: '2026-10-01', price: 16000, delivery_cost: 7000 }, { ...dubai, departure_date: '2026-11-01', price: 17000, delivery_cost: 7400 },
  { ...dubai, departure_date: '2026-12-01', price: 30000, delivery_cost: null },
  { ...dubai, departure_date: '2026-11-20', destination_station: 'Сары-агаш', price: null, delivery_cost: 9000 },
  { ...dubai, departure_date: '2023-02-01', price: 5000, delivery_cost: 2000 }, { ...dubai, departure_date: '2026-12-20', price: 99000, delivery_cost: 99000 },
])
assert.deepEqual(est(dubai), { price: 17000, delivery_cost: 7400 }) // medians of the three months behind: 2023 and later loads stay out
assert.deepEqual(est({ ...dubai, destination_station: 'Сары-агаш' }), { price: 17000, delivery_cost: 7400 }) // under 3 on the route → same origin and size
assert.deepEqual(est({ ...dubai, container_size: 20 }), { price: null, delivery_cost: null })
assert.deepEqual(est({ ...dubai, departure_date: '2025-06-01' }), { price: null, delivery_cost: null }) // nothing in its three months

const moscow = { destination_station: 'Актау Порт', destination_city: 'Москва' }
const truck = truckEstimator([
  { ...moscow, truck_cost: 3640, truck_date: '2026-12-10' }, { ...moscow, truck_cost: 3970, truck_date: '2026-12-10' }, { ...moscow, truck_cost: 3856, truck_date: '2026-12-08' },
  { ...moscow, truck_cost: 9000, truck_date: '2026-05-01' }, { ...moscow, truck_cost: null, truck_date: null },
], '2026-12-18')
assert.equal(truck({ ...moscow, destination_city: 'москва' }), 3856) // the last three months only; the city's letter case does not matter
assert.equal(truck({ ...moscow, destination_city: 'Астана' }), null)

const op = { type: 'expense', currency: 'USD', account_amount: null, shipment_usd: null, category: 'Прочее', supplier: false }
const dec = monthFlows([
  { ...op, date: '2026-12-02', type: 'income', amount: 10000, category: 'Оплата от клиента' },
  { ...op, date: '2026-12-05', type: 'income', amount: 36725, currency: 'AED', category: 'Оплата от клиента' }, // dirhams → $10 000
  { ...op, date: '2026-12-06', amount: 7000, category: 'Доставка', supplier: true }, { ...op, date: '2026-12-07', amount: 3000, category: 'Доставка' },
  { ...op, date: '2026-12-08', amount: 6000, category: 'Растаможка', supplier: true }, { ...op, date: '2026-12-09', amount: 500 },
  { ...op, date: '2026-12-03', type: 'income', amount: 5000 }, // an income that is not a client's payment stays out
  { ...op, date: '2026-12-10', amount: 900000, currency: 'KZT' }, { ...op, date: '2026-11-30', amount: 100 },
]).get('2026-12')!
assert.deepEqual(dec, { clients: 20000, suppliers: 7000, customs: 6000, truck: 3000, other: 500, skipped: 1 })
assert.equal(flowBalance(dec), 3500)
console.log('profit ok')
