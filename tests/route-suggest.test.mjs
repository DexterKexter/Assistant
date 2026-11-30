import test from 'node:test'
import assert from 'node:assert/strict'
const { routeHints, nextHints } = await import('../src/lib/route-suggest.ts')

const rows = [
  ...Array(9).fill({ origin: 'Дубай', station: 'Актау Порт', destination: 'Алматы' }),
  { origin: 'Дубай', station: 'Сары-агаш', destination: 'Шымкент' },
  { origin: 'Дубай', port: 'Бандар-Аббас', transit: 'Амирабад', station: 'Актау Порт', destination: 'Москва' },
]

test('most common next point after the nearest filled one, with percent', () => {
  assert.deepEqual(routeHints(rows, { origin: 'Дубай' }, 'station'), [{ value: 'Актау Порт', pct: 90 }, { value: 'Сары-агаш', pct: 10 }])
  assert.deepEqual(routeHints(rows, { origin: 'Дубай' }, 'port'), [{ value: 'Бандар-Аббас', pct: null }]) // 1 past route: no percent
  assert.deepEqual(routeHints(rows, { origin: 'Дубай', port: 'Бандар-Аббас' }, 'transit'), [{ value: 'Амирабад', pct: null }])
})

test('no history: the default route, no percent; nothing before the field: no hints', () => {
  assert.deepEqual(routeHints([], { origin: 'Дубай' }, 'port'), [{ value: 'Бандар-Аббас', pct: null }])
  assert.deepEqual(routeHints([], { origin: 'Дубай', port: 'Бандар-Аббас', transit: 'Амирабад' }, 'station'), [{ value: 'Актау Порт', pct: null }])
  assert.deepEqual(routeHints(rows, {}, 'port'), [])
  assert.deepEqual(routeHints(rows, { origin: 'Дубай', station: 'Актау Порт' }, 'station'), [])
})

test('one step at a time: the next point after the last filled one', () => {
  assert.equal(nextHints(rows, { origin: 'Дубай' }).key, 'port')
  assert.equal(nextHints(rows, { origin: 'Дубай', port: 'Бандар-Аббас', transit: 'Амирабад' }).key, 'station')
  assert.equal(nextHints(rows, {}), null)
})
