// Run: npx tsx src/lib/fleet-position.test.ts
import assert from 'node:assert'
import { fleetPosition, type FleetShipment } from './fleet-position'

const d = '2026-11-01'
const base: FleetShipment = {
  origin: 'Дубай', port: 'Бандар-Аббас', via: null, destination_station: 'Актау Порт', destination_city: 'Алматы',
  departure_date: null, export_date: null, via_date: null, arrival_date: null, customs_date: null, truck_date: null,
}
const at = (p: Partial<FleetShipment>) => { const r = fleetPosition({ ...base, ...p }); return [r.status, r.stop, r.moving] }

assert.deepEqual(fleetPosition(base).route, ['Дубай', 'Бандар-Аббас', 'Актау Порт', 'Алматы'])
assert.deepEqual(at({}), ['loading', 0, false], 'not left yet: at the origin')
assert.deepEqual(at({ departure_date: d }), ['transit', 0, true], 'on the way to the port')
assert.deepEqual(at({ departure_date: d, export_date: d }), ['transit', 1, true], 'past the port, heading to the border')
assert.deepEqual(at({ departure_date: d, arrival_date: d }), ['border', 2, false], 'at the border (port date skipped)')
assert.deepEqual(at({ departure_date: d, customs_date: d }), ['border', 2, false], 'at customs = at the border point')
assert.deepEqual(at({ departure_date: d, arrival_date: d, truck_date: d }), ['truck', 2, true], 'truck to the client')
assert.deepEqual(at({ kind: 'customs', origin: null, port: null, customs_date: d }), ['border', 0, false], 'customs job: at the post')
assert.deepEqual(at({ kind: 'customs', origin: null, port: null, customs_date: d, truck_date: d }), ['truck', 0, true])
assert.deepEqual(fleetPosition({ ...base, port: null }).route, ['Дубай', 'Бандар-Аббас', 'Амирабад', 'Актау Порт', 'Алматы'], 'no port typed in: the usual way')
assert.deepEqual(at({ port: null, departure_date: d, arrival_date: d }), ['border', 3, false])
console.log('ok')
