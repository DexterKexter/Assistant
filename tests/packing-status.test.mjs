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
