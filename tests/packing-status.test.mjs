import test from 'node:test'
import assert from 'node:assert/strict'
import { packingStatus } from '../src/lib/packing-status.ts'

const now = Date.parse('2026-12-04T12:00:00Z')
test('packing list: link → received → declared; an unanswered link expires', () => {
  assert.equal(packingStatus({ submitted_at: null, expires_at: '2026-12-10T00:00:00Z' }, now), 'wait')
  assert.equal(packingStatus({ submitted_at: null, expires_at: '2026-12-01T00:00:00Z' }, now), 'expired')
  // A sent list stays received even after the link's date passes.
  assert.equal(packingStatus({ submitted_at: '2026-11-30T00:00:00Z', expires_at: '2026-12-01T00:00:00Z' }, now), 'received')
  assert.equal(packingStatus({ submitted_at: '2026-11-30T00:00:00Z', expires_at: '2026-12-10T00:00:00Z', declaration_at: '2026-12-02' }, now), 'declared')
})
