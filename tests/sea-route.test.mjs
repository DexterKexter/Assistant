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

test('USA → Poti crosses the Atlantic and goes through Gibraltar and the Bosphorus', () => {
  const r = seaPath('США', 'Поти')
  const has = (lat, lng) => r.path.some(p => p[0] === lat && p[1] === lng)
  assert.ok(has(35.95, -5.6) && has(41.2, 29.1))
})

test('every overseas origin we ship from reaches Bandar Abbas by sea', () => {
  for (const o of ['США', 'Англия', 'Германия', 'Тайвань', 'Шри Ланка', 'Австралия', 'Тяньцзинь', 'Корея', 'Япония', 'Гонконг', 'Шанхай'])
    assert.ok(seaPath(o, 'Бандар-Аббас'), o)
})

test('Poti → Aktau: rail to Baku, then the Caspian ferry', async () => {
  const { bridge } = await import('../src/lib/sea-route.ts')
  assert.equal(seaPath('Поти', 'Актау Порт'), null)
  assert.equal(bridge('Поти', 'Актау Порт')?.name, 'Баку')
  assert.ok(seaPath('Баку', 'Актау Порт'))
  assert.equal(bridge('Дубай', 'Бандар-Аббас'), null)
})
