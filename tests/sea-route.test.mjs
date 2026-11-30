import test from 'node:test'
import assert from 'node:assert/strict'
const { seaPath } = await import('../src/lib/sea-route.ts')

test('sea only between ports of the same water', () => {
  assert.ok(seaPath('Дубай', 'Бандар-Аббас'))
  assert.ok(seaPath('Амирабад', 'Актау Порт')) // Caspian ferry
  assert.equal(seaPath('Бандар-Аббас', 'Амирабад'), null) // Gulf ↔ Caspian: by land
  assert.equal(seaPath('Актау Порт', 'Москва'), null) // not a port
})

test('Qingdao → Bandar Abbas goes round through Malacca, not over land', () => {
  const r = seaPath('Циндао', 'Бандар-Аббас')
  assert.ok(r.path.some(([lat, lng]) => lat === 2.8 && lng === 100.8))
  assert.ok(r.km > 9000 && r.km < 13000, String(r.km))
})
