import test from 'node:test'
import assert from 'node:assert/strict'
const { shipmentMargin } = await import('../src/lib/shipment-margin.ts')

test('revenue = price minus (перевозка + растаможка + авто + доп.); no price, no revenue', () => {
  assert.deepEqual(shipmentMargin({ delivery_cost: 3000, customs_cost: 800, truck_cost: 400, additional_cost: null, price: 5000 }), { cost: 4200, revenue: 800 })
  assert.deepEqual(shipmentMargin({ delivery_cost: 3000, customs_cost: null, truck_cost: null, additional_cost: null, price: null }), { cost: 3000, revenue: null })
  assert.equal(shipmentMargin({ delivery_cost: 5000, customs_cost: 500, truck_cost: 0, additional_cost: 0, price: 5000 }).revenue, -500)
})
