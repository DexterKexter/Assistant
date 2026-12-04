import test from 'node:test'
import assert from 'node:assert/strict'
import { packingNeeds } from '../src/lib/packing-status.ts'

const now = Date.parse('2026-12-04T12:00:00Z')
const live = { submitted_at: null, expires_at: '2026-12-10T00:00:00Z' }
const dead = { submitted_at: null, expires_at: '2026-12-01T00:00:00Z' }
test('a weighed container needs the packing list and the invoice', () => {
  assert.deepEqual(packingNeeds({}, [], now), { list: 'none', invoice: false, done: false })
  // A live link = asked; an expired unanswered one = nothing again.
  assert.equal(packingNeeds({}, [live], now).list, 'asked')
  assert.equal(packingNeeds({}, [dead], now).list, 'none')
  // The list is in: rows on the shipment, a hand mark, or an answered link (even an old one).
  assert.equal(packingNeeds({ packing_list: [{}] }, [], now).list, 'have')
  assert.equal(packingNeeds({ packing_at: '2026-12-01' }, [], now).list, 'have')
  assert.equal(packingNeeds({}, [{ ...dead, submitted_at: '2026-11-30T00:00:00Z' }], now).list, 'have')
  // Invoice: a hand mark or an amount. Both papers = done.
  assert.equal(packingNeeds({ invoice_amount: 0 }, [], now).invoice, false)
  assert.deepEqual(packingNeeds({ packing_at: '2026-12-01', invoice_amount: 1200 }, [], now), { list: 'have', invoice: true, done: true })
})

test('late from the day after departure while a paper is missing', async () => {
  const { lateDays } = await import('../src/lib/packing-status.ts')
  assert.equal(lateDays('2026-12-04', false, '2026-12-04'), 0) // the departure day itself is on time
  assert.equal(lateDays('2026-12-04', false, '2026-12-05'), 1)
  assert.equal(lateDays('2026-12-01', false, '2026-12-05'), 4)
  assert.equal(lateDays('2026-12-01', true, '2026-12-05'), 0) // both papers in
  assert.equal(lateDays(null, false, '2026-12-05'), 0)
  assert.equal(lateDays('2026-12-06', false, '2026-12-05'), 0) // a future date is not late
})

test('shipment file names: the type stored in the file name, else «Документ N»', async () => {
  const { docLabel } = await import('../src/lib/doc-label.ts')
  const base = 'https://x.supabase.co/storage/v1/object/public/shipment-docs/abc/files/'
  assert.equal(docLabel(base + '1733300000000_invoice_Invoice_INV-2612-01.pdf', 0), 'Инвойс')
  assert.equal(docLabel(base + '1733300000000_list_packing.png', 1), 'Упаковочный лист')
  assert.equal(docLabel(base + '1733300000000_0_invoice_1_scan.pdf', 2), 'Инвойс') // from the client's link
  assert.equal(docLabel(base + '1733300000000_waybill_12.pdf', 3), 'Накладная из порта')
  assert.equal(docLabel(base + '1733300000000_scan.pdf', 4), 'Документ 5')
})
