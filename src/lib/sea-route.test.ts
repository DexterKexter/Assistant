// Run: npx tsx src/lib/sea-route.test.ts
import assert from 'node:assert'
import { impliedStops, seaPath, splitAtDateline } from './sea-route'

assert.deepEqual(impliedStops('США', 'Алтынколь'), ['Циндао'], 'overseas → China border: by sea to China')
assert.ok(seaPath('США', 'Циндао'), 'and that leg is a sea leg')
assert.deepEqual(impliedStops('Япония', 'Нурлы Жолы'), ['Циндао'])
assert.deepEqual(impliedStops('Гуаньчжоу', 'Алтынколь'), [], 'China mainland: by land')
assert.deepEqual(impliedStops('Дубай', 'Актау Порт'), ['Бандар-Аббас', 'Амирабад'])
assert.ok(seaPath('Дубай', 'Бандар-Аббас') && seaPath('Амирабад', 'Актау Порт') && !seaPath('Бандар-Аббас', 'Амирабад'))
assert.deepEqual(impliedStops('США', 'Актау Порт'), ['Поти'])
assert.deepEqual(impliedStops('Дубай', 'Сары-агаш'), ['Бандар-Аббас'])
assert.deepEqual(impliedStops(null, 'Алтынколь'), [])
const usChina = seaPath('США', 'Циндао')!
assert.ok(usChina.path.some(p => p[0] === 9.1 && p[1] === -79.7), 'USA → China goes through the Panama Canal')
assert.equal(splitAtDateline(usChina.path).length, 2, 'and is cut at the date line')
assert.ok(seaPath('США', 'Поти')!.path.every(p => p[1] > -75 && p[1] < 45), 'USA → Poti stays in the Atlantic and the Med')
assert.ok(seaPath('Германия', 'Циндао')!.path.some(p => p[0] === 29.9), 'Europe → China still through Suez')
assert.equal(splitAtDateline(seaPath('Дубай', 'Циндао')!.path).length, 1)
console.log('ok', usChina.km, 'km')
