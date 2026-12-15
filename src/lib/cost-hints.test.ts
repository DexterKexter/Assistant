// npx tsx src/lib/cost-hints.test.ts
import assert from 'node:assert/strict'
import { costHints, type CostShip } from './cost-hints'

const ship = (id: string, delivery_cost: number | null, departure_date: string, over: Partial<CostShip> = {}): CostShip =>
  ({ id, delivery_cost, departure_date, origin: 'Дубай', destination_city: 'Алматы', container_size: 40, container_type: 'Выкупной', ...over })
const me = ship('me', null, '2026-06-10')
const prices = (own: CostShip[], others: CostShip[] = []) => costHints(me, own, others).map(h => h.price)

// Nearest by date wins, not the latest; itself, zero costs and another size are ignored.
assert.deepEqual(prices([me, ship('a', 6100, '2026-06-01'), ship('b', 9500, '2026-11-26'), ship('c', 0, '2026-06-10'), ship('d', 4700, '2026-06-10', { container_size: 20 })]), [6100])
// The closer kind of match comes first; the same figure is shown once.
assert.deepEqual(prices([ship('a', 8900, '2026-06-10', { container_type: 'Возвратный' }), ship('b', 6100, '2026-01-01'), ship('c', 7000, '2026-06-10', { destination_city: 'Астана' })], [ship('x', 6100, '2026-06-10')]), [6100, 8900, 7000])
// A same-route figure from years ago does not outrank a recent one.
assert.deepEqual(prices([ship('a', 6400, '2023-10-07'), ship('b', 9900, '2026-06-01', { destination_city: 'Астана' })]), [9900, 6400])
assert.deepEqual(prices([], [ship('x', 6400, '2026-06-10')]), [6400])
console.log('cost-hints: ok')
