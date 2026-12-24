// Run: npx tsx src/lib/next-step.test.ts
import assert from 'node:assert/strict'
import { reqStepOf, shipState, stepOf, type Ship } from './next-step'

const now = Date.parse('2026-12-03')
const base: Ship = { departure_date: null, export_date: null, via_date: null, arrival_date: null, customs_date: null, release_date: null, truck_date: null, weight_tons: null, pre_border_at: null, tracking_status: null, tracking_at: null, has_photos: false, has_packing: false, has_invoice: false, has_bl: false, has_docs: false, to_russia: false }
const at = (p: Partial<Ship>) => stepOf({ ...base, ...p }, now)

assert.equal(at({}), 'loading')
assert.equal(at({ has_photos: true }), 'loading')
assert.equal(at({ weight_tons: 20 }), 'no_packing')
assert.equal(at({ weight_tons: 20, has_packing: true }), 'no_invoice')
assert.equal(at({ weight_tons: 20, has_packing: true, has_invoice: true }), 'ready')
assert.equal(at({ departure_date: '2026-11-20' }), 'to_port')
// Weighed and left together: the papers come first, then the trip to the port.
assert.equal(at({ departure_date: '2026-12-02', weight_tons: 24 }), 'no_packing')
assert.equal(at({ departure_date: '2026-12-02', weight_tons: 24, has_packing: true }), 'no_invoice')
assert.equal(at({ departure_date: '2026-12-02', weight_tons: 24, has_packing: true, has_invoice: true }), 'to_port')
assert.equal(at({ departure_date: '2026-12-02', export_date: '2026-12-03', weight_tons: 24 }), 'in_port') // at the port: the step is the port
assert.equal(at({ departure_date: '2026-11-20', export_date: '2026-11-25' }), 'in_port')
assert.equal(at({ departure_date: '2026-11-20', export_date: '2026-11-25', tracking_status: 'Bandar Abbas → Amirabad · departed · 30.11.2026', tracking_at: '2026-11-30T10:00:00Z' }), 'no_bl')
assert.equal(at({ departure_date: '2026-11-20', export_date: '2026-11-25', has_bl: true, tracking_status: 'Bandar Abbas → Amirabad · departed · 30.11.2026', tracking_at: '2026-11-30T10:00:00Z' }), 'on_vessel')
assert.equal(at({ departure_date: '2026-11-20', export_date: '2026-11-25', has_bl: true, tracking_status: 'Бандар-Аббас → Амирабад · Выехал на судне Sania', tracking_at: '2026-11-30T10:00:00Z' }), 'on_vessel')
assert.equal(at({ departure_date: '2026-11-20', via_date: '2026-12-01' }), 'transit')
assert.equal(at({ departure_date: '2026-11-20', via_date: '2026-11-30', has_bl: true }), 'on_vessel')
assert.equal(at({ departure_date: '2026-06-01' }), 'stale')
assert.equal(at({ departure_date: '2026-06-01', tracking_at: '2026-12-01T10:00:00Z' }), 'to_port') // old but tracked
assert.equal(at({ departure_date: '2026-11-01', pre_border_at: '2026-12-02T10:00:00Z' }), 'pre_border')
assert.equal(at({ departure_date: '2026-11-01', arrival_date: '2026-12-01' }), 'border_no_docs')
assert.equal(at({ departure_date: '2026-11-01', arrival_date: '2026-12-01', has_docs: true }), 'border')
assert.equal(at({ arrival_date: '2026-12-01', to_russia: true }), 'ru_transit')
assert.equal(at({ arrival_date: '2026-12-01', customs_date: '2026-12-02', has_docs: true }), 'customs')
assert.equal(at({ customs_date: '2026-12-02', release_date: '2026-12-03' }), 'released_no_docs')
assert.equal(at({ customs_date: '2026-12-02', release_date: '2026-12-03', has_docs: true }), 'need_truck')
assert.equal(at({ release_date: '2026-12-03', truck_date: '2026-12-03' }), 'truck')
assert.equal(reqStepOf({ carrier_message_id: null, carrier_accepted_at: null }), 'req_new')
assert.equal(reqStepOf({ carrier_message_id: 5, carrier_accepted_at: null }), 'req_sent')
assert.equal(reqStepOf({ carrier_message_id: 5, carrier_accepted_at: '2026-12-01' }), 'req_accepted')

// Checklist: the carrier's weighbridge ticket and bill of lading are neither «Документы» nor «Фото»; a sum in «Счёт» is not an invoice.
const row = { ...base, arrival_date: '2026-12-01' }
const st = (p: object) => shipState({ ...row, ...p }, { packingSent: false, toRussia: false }, now)
const f = 'https://x/storage/v1/object/public/shipment-docs/'
assert.equal(st({ excel_files: [f + 'bl/1796559961872_bl_90313.pdf', f + 'id/files/1796559961872_waybill_MSKU1.pdf'] }).step, 'border_no_docs')
assert.equal(st({ excel_files: [f + 'id/files/1796559961872_excel_list.xlsx'] }).step, 'border')
assert.equal(st({ photos: [f + 'id/photos/1796559961872_waybill_MSKU1.jpg'] }).checks.photos, false)
assert.equal(st({ photos: [f + 'id/photos/1.jpg'] }).checks.photos, true)
assert.equal(st({ invoice_amount: 5000 }).checks.invoice, false)
assert.equal(st({ invoice_at: '2026-12-01' }).checks.invoice, true)
assert.equal(st({ invoice_at: '2026-12-01' }).manual('invoice'), true)
console.log('ok')
