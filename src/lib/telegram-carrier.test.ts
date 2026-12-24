// Run: OPENROUTER_API_KEY=x npx tsx src/lib/telegram-carrier.test.ts
import assert from 'node:assert/strict'
import { trackPatch, requestListText, cargoWeight, containerValid, containersIn, isProvided, parseProvided, trackingText, trackRu, trackStatus, xlsxText, bareRequest, trackingParts } from './telegram-carrier'

assert.deepEqual(parseProvided('request 0022 container provided'), { number: 22, container: null, said: true })
assert.deepEqual(parseProvided('Request #0022 container provided msku 123456 5'), { number: 22, container: 'MSKU1234565', said: true })
assert.deepEqual(parseProvided('0022 MSKU1234565'), { number: 22, container: 'MSKU1234565', said: false })

assert.equal(isProvided('0022 MSKU1234565', false), true)
assert.equal(isProvided('request 22 CSQU3054383', false), true)
assert.equal(isProvided('0022', true), true) // photo with the request number as caption
assert.equal(isProvided('#22 provided', false), true) // bot then asks for the number/photo
assert.equal(isProvided('request 0022 when is loading?', false), false) // plain chat
assert.equal(isProvided('MSKU 123456 5 ready', false), false) // no request number
assert.equal(isProvided('hello', true), false)
// What FOB actually sent: a photo captioned "#022", then text "Provided #0022".
assert.equal(isProvided('#022', true), true)
assert.deepEqual(parseProvided('Provided #0022'), { number: 22, container: null, said: true })

// A number at the start is a request number only with 3–4 digits and nothing glued to it.
assert.equal(parseProvided('1. TCNU8758409 - in Bandar Abbas port'), null) // the daily tracking list, answered as it came
assert.equal(parseProvided('19.12 TCNU6005387 loaded on vessel'), null)
assert.equal(parseProvided('40 HC TCNU8758409 ready'), null)
assert.equal(parseProvided('2.containers shipping order'), null)
assert.equal(parseProvided('2026-12-19 TCNU6005387'), null)
assert.equal(parseProvided('#61 TCNU8758409')?.number, 61) // short numbers need "#" or "request"
assert.equal(isProvided('0022 CSQU3054383, WHLU0707294 in port', false), false) // two containers = a tracking list
// The number alone: the webhook then looks for its photo.
assert.equal(bareRequest('0040'), true)
assert.equal(bareRequest(' #44 '), true)
assert.equal(bareRequest('request 0061'), true)
assert.equal(bareRequest('44'), false)
assert.equal(bareRequest('0040 when?'), false)
assert.equal(bareRequest('25600'), false) // a weight

assert.equal(containerValid('CSQU3054383'), true) // ISO 6346 reference example
assert.equal(containerValid('CSQU3054384'), false)
// Weighbridge ticket from the group: NET 31450 on a 40ft → 27650 cargo.
assert.equal(cargoWeight(31450, 40), 27650)
assert.equal(cargoWeight(31450, null), 27650)
console.log('ok')

// WhatsApp "weighed" message gets the cargo weight in kg.
import('./shipment-notify').then(({ buildNotification }) => {
  const n = buildNotification('weighed', { container_number: 'TCNU7647099', weight_tons: 27.65, origin: null, destination_city: null, destination_station: null, departure_date: null, arrival_date: null, delivery_date: null, is_completed: false }, 'Димаш', false, 0)
  assert.ok('template' in n && n.template?.params[1] === (27650).toLocaleString('ru-RU') + ' кг')
  console.log('ok notify')
})

// Tracking list
assert.deepEqual(containersIn('csqu 305438 3 in Amirabad\nCSQU3054383 again, WHLU0707294 in Dubai'), ['CSQU3054383', 'WHLU0707294'])
const rows = [{ container: 'CSQU3054383', status: 'In Amirabad' }, { container: 'WHLU0707294', status: 'In Dubai' }, { container: 'MSKU1234567', status: 'In Dubai' }, { container: 'TCNU7647099', status: 'In Dubai' }]
assert.equal(trackingText(rows, new Map([['CSQU3054383', 'ours'], ['TCNU7647099', 'other']]), true),
  '✅ Tracking updated — 1 of 4 containers\n\nCSQU3054383 — In Amirabad\n\n⛔ Another carrier’s shipment — not updated (1):\nTCNU7647099 — In Dubai\n\n⚠️ Check the number — not updated (1):\nMSKU1234567 — In Dubai\n\n❓ Not in our system — not updated (1):\nWHLU0707294 — In Dubai')
assert.equal(trackStatus({ place: 'Qingdao', to: 'Khorgos', event: 'departed', date: '2026-12-02', note: 'train 187' }), 'Qingdao → Khorgos · departed · 02.12.2026 · train 187')
assert.equal(trackStatus({ place: 'Amirabad', to: '', event: 'in port', date: '', note: '' }), 'Amirabad · in port')
const ru = { place_ru: '', to_ru: '', by: '', by_name: '', date: '' } as const
assert.equal(trackRu({ ...ru, place_ru: 'Амирабад', to_ru: 'Актау', event: 'loading', by: 'vessel', by_name: 'Sania' }), 'Амирабад → Актау · Грузится на судно Sania')
assert.equal(trackRu({ ...ru, place_ru: 'Циндао', event: 'waiting', by: 'train' }), 'Циндао · Ждёт поезд')
assert.equal(trackRu({ ...ru, to_ru: 'Актау', event: 'waiting' }), '→ Актау · Ждёт отправки')
assert.equal(trackRu({ ...ru, place_ru: 'Циндао', to_ru: 'Хоргос', event: 'departed', by: 'train', by_name: '187', date: '2026-12-02' }), 'Циндао → Хоргос · Выехал поездом 187 · 02.12.2026')
assert.match(trackingText(rows, new Map(), false), /^📍 Tracking — 4 containers \(not saved/)
// Numbers typed in the message that did not come back from the reading are counted and listed.
const short = trackingText(rows.slice(0, 1), new Map([['CSQU3054383', 'ours']]), true, new Map(), false, ['CSQU3054383', 'TCNU8758409', 'MEDU8847648'])
assert.match(short, /^✅ Tracking updated — 1 of 3 containers\n/)
assert.match(short, /⚠️ 3 container numbers in the message, 1 read\. Not read — not updated \(2\):\nTCNU8758409, MEDU8847648$/)
assert.doesNotMatch(trackingText(rows, new Map(), true, new Map(), false, ['CSQU3054383']), /Not read/)

// A long list is read whole, in parts: every container in exactly one part, each part under the list's opening
// lines and its section heading, a container's own lines kept with it.
const box = (i: number) => `ABCU${100000 + i}0`
const long = ['iLogistic Tracking 21.12.2026', '', '✅ Arrived (5)', ...[0, 1, 2, 3, 4].map(i => `${box(i)} · arrived 04.12`), '',
  '🚢 On the way (7)', ...[5, 6, 7, 8, 9, 10, 11].flatMap(i => [`${box(i)} · vessel SANIA`, `Seal ${i}`])].join('\n')
const parts = trackingParts(long, 4)
assert.equal(parts.length, 3)
assert.deepEqual(parts.flatMap(containersIn), Array.from({ length: 12 }, (_, i) => box(i)))
assert.ok(parts.every(p => containersIn(p).length <= 4 && p.startsWith('iLogistic Tracking 21.12.2026')))
assert.match(parts[1], /✅ Arrived \(5\)\nABCU1000040 · arrived 04\.12\n\n🚢 On the way \(7\)\nABCU1000050/)
assert.match(parts[2], /^iLogistic Tracking 21\.12\.2026\n\n✅ Arrived \(5\)\n\n🚢 On the way \(7\)\nABCU1000080 · vessel SANIA\nSeal 8\n/)
assert.ok(parts[1].endsWith('ABCU1000070 · vessel SANIA\nSeal 7'))
assert.deepEqual(trackingParts('CSQU3054383 in port\nWHLU0707294 at sea'), ['CSQU3054383 in port\nWHLU0707294 at sea'])


// .xlsx built by scripts: shared strings + inline strings + numbers
import { readFileSync, existsSync } from 'node:fs'
if (existsSync(process.env.XLSX_SAMPLE ?? '')) assert.equal(xlsxText(readFileSync(process.env.XLSX_SAMPLE!)), 'Container\tStatus\nCSQU3054383\tIn Amirabad & port\nWHLU0707294\t42')

// Tracking fills the shipment's date (and port / transit name) for that point of the route — only what is empty, never a future or broken date.
assert.deepEqual(trackPatch({ milestone: 'at_port', date: '2026-12-01', stop: 'Бандар-Аббас' }, {}, '2026-12-04'), { patch: { export_date: '2026-12-01', port: 'Бандар-Аббас' }, label: 'Port Бандар-Аббас 01.12.2026' })
assert.deepEqual(trackPatch({ milestone: 'at_port', date: '2026-12-01', stop: 'Поти' }, { export_date: '2026-11-30', port: 'Бандар-Аббас' }, '2026-12-04'), null) // typed by a person: kept
assert.deepEqual(trackPatch({ milestone: 'at_transit', date: '2026-12-09', stop: 'Амирабад' }, {}, '2026-12-04')?.patch, { via: 'Амирабад' }) // an ETA: the place, not the date
assert.equal(trackPatch({ milestone: 'at_kz_border', date: '2026-12-09' }, {}, '2026-12-04'), null)
assert.deepEqual(trackPatch({ milestone: 'at_kz_border', date: '', stop: 'Баку' }, {}, '2026-12-04')?.patch, { arrival_date: '2026-12-04' }) // no date in the row = the day it was sent; no place field for the border
assert.equal(trackPatch({ milestone: 'none', date: '2026-12-01' }, {}, '2026-12-04'), null)
assert.deepEqual(trackPatch({ milestone: 'kz_customs', date: '2026-12-03' }, {}, '2026-12-04')?.patch, { customs_date: '2026-12-03' })

const req = { request_number: 31, container_size: 40, loading_date: '2026-12-12', container_number: null, carrier_accepted_at: null, carrier_provided_at: null, shipments: null }
const ship = { container_number: 'MSKU1234567', weight_tons: 24.5, bl_at: null, departure_date: null, arrival_date: null, delivery_date: null, is_completed: false }
assert.equal(requestListText([{ ...req, sender_name: 'Ali', station: 'Актау Порт' }, { ...req, request_number: 30, carrier_accepted_at: 'x', carrier_provided_at: 'x', shipments: ship }]),
  '📋 Last 2 requests\n\n#0031 · 40HQ · 📅 12.12\n👤 Ali · 🛃 Актау Порт\n⏳ Waiting for “Accepted”\n\n#0030 · 40HQ · 📅 12.12 · MSKU1234567\n⚖️ Loaded · 24,500 kg')
assert.equal(requestListText([]), '📋 No requests in this group yet.')
console.log('ok list')
