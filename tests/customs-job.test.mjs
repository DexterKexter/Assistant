import test from 'node:test'
import assert from 'node:assert/strict'
const { customsStage, stageDate } = await import('../src/lib/customs-job.ts')

test('latest filled date decides the customs stage', () => {
  assert.equal(customsStage({}), 'customs')
  assert.equal(customsStage({ release_date: '2026-11-02' }), 'released')
  assert.equal(customsStage({ release_date: '2026-11-02', truck_date: '2026-11-03' }), 'truck')
  assert.equal(customsStage({ truck_date: '2026-11-03', delivery_date: '2026-11-06' }), 'delivered')
  assert.equal(customsStage({ is_completed: true }), 'delivered')
  assert.equal(stageDate({ customs_date: '2026-11-01', truck_date: '2026-11-03' }, 'truck'), '2026-11-03')
})
