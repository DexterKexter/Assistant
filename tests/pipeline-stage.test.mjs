import test from 'node:test'
import assert from 'node:assert/strict'
const { stageOf, movePatch, loadingDue, loadingProgress } = await import('../src/lib/pipeline-stage.ts')

test('furthest filled date decides the column', () => {
  assert.equal(stageOf({}), 'loading')
  assert.equal(stageOf({ export_date: '2026-11-01' }), 'export')
  assert.equal(stageOf({ departure_date: '2026-11-02' }), 'export') // left the origin, heading to the port
  assert.equal(stageOf({ export_date: '2026-11-01', via_date: '2026-11-05' }), 'transit')
  assert.equal(stageOf({ departure_date: '2026-11-02', arrival_date: '2026-11-20', customs_date: '2026-11-21' }), 'customs')
  assert.equal(stageOf({ is_completed: true }), 'delivered')
})

test('moving forward stamps only the target, moving back clears everything after it', () => {
  assert.deepEqual(movePatch('loading', 'transit', '2026-11-26'), { via_date: '2026-11-26' })
  assert.deepEqual(movePatch('customs', 'transit', '2026-11-26'), { is_completed: false, arrival_date: null, customs_date: null, delivery_date: null })
  assert.equal(stageOf({ departure_date: '2026-11-02', ...movePatch('export', 'loading', '2026-11-26') }), 'loading')
  assert.deepEqual(movePatch('border', 'border', '2026-11-26'), {})
  const s = { departure_date: '2026-11-02', arrival_date: '2026-11-20', delivery_date: '2026-11-25' }
  assert.equal(stageOf({ ...s, ...movePatch('delivered', 'border', '2026-11-26') }), 'border')
})

test('loading date urgency', () => {
  assert.deepEqual(loadingDue('2026-11-23', '2026-11-26'), { days: -3, text: '3 дн.', tone: 'late' })
  assert.deepEqual(loadingDue('2026-11-26', '2026-11-26'), { days: 0, text: 'сегодня', tone: 'soon' })
  assert.deepEqual(loadingDue('2026-11-27', '2026-11-26'), { days: 1, text: 'завтра', tone: 'soon' })
  assert.deepEqual(loadingDue('2026-12-03', '2026-11-26'), { days: 7, text: 'через 7 дн.', tone: 'ok' })
})

test('loading turns red after 5 days', () => {
  assert.deepEqual(loadingProgress('2026-11-25', '2026-11-26'), { days: 4, text: '1 из 5 дн.', tone: 'ok' })
  assert.equal(loadingProgress('2026-11-21', '2026-11-26').tone, 'soon') // day 5, the last one
  assert.deepEqual(loadingProgress('2026-11-18', '2026-11-26'), { days: -3, text: '8 из 5 дн.', tone: 'late' })
})
