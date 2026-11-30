import test from 'node:test'
import assert from 'node:assert/strict'
const { customsCost } = await import('../src/lib/customs.ts')

const grid = [{ id: 'b', weight_t: 22, amount: 220, currency: 'KZT' }, { id: 'a', weight_t: 20, amount: 200, currency: 'KZT' }]

test('weight rounds up to the next row of the grid', () => {
  assert.equal(customsCost(grid, 15).id, 'a')
  assert.equal(customsCost(grid, 20).id, 'a')
  assert.equal(customsCost(grid, 20.1).id, 'b')
  assert.equal(customsCost(grid, 23), null) // above the grid
  assert.equal(customsCost(grid, 0), null)
})
