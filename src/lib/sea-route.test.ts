// Run: npx tsx src/lib/sea-route.test.ts
import assert from 'node:assert'
import { impliedStops, seaPath } from './sea-route'

assert.deepEqual(impliedStops('США', 'Алтынколь'), ['Циндао'], 'overseas → China border: by sea to China')
assert.ok(seaPath('США', 'Циндао'), 'and that leg is a sea leg')
assert.deepEqual(impliedStops('Япония', 'Нурлы Жолы'), ['Циндао'])
assert.deepEqual(impliedStops('Гуаньчжоу', 'Алтынколь'), [], 'China mainland: by land')
assert.deepEqual(impliedStops('Дубай', 'Актау Порт'), ['Бандар-Аббас', 'Амирабад'])
assert.ok(seaPath('Дубай', 'Бандар-Аббас') && seaPath('Амирабад', 'Актау Порт') && !seaPath('Бандар-Аббас', 'Амирабад'))
assert.deepEqual(impliedStops('США', 'Актау Порт'), ['Поти'])
assert.deepEqual(impliedStops('Дубай', 'Сары-агаш'), ['Бандар-Аббас'])
assert.deepEqual(impliedStops(null, 'Алтынколь'), [])
console.log('ok')
