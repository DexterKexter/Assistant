// Run: npx tsx src/lib/auto-delivery.test.ts
import assert from 'node:assert'
import { autoStage } from './auto-delivery'

const d = '2026-12-01'
assert.equal(autoStage({ departure_date: d } as never), null, 'still on the way')
assert.equal(autoStage({ arrival_date: d }), 'waiting', 'container at the border')
assert.equal(autoStage({ customs_date: d }), 'waiting', 'container at customs')
assert.equal(autoStage({ kind: 'customs', customs_date: d }), null, 'customs job not released yet')
assert.equal(autoStage({ kind: 'customs', customs_date: d, release_date: d }), 'waiting')
assert.equal(autoStage({ arrival_date: d, truck_date: d }), 'truck')
assert.equal(autoStage({ arrival_date: d, truck_date: d, delivery_date: d }), 'delivered')
assert.equal(autoStage({ truck_date: d, is_completed: true }), 'delivered')
assert.equal(autoStage({ arrival_date: d, delivery_date: d }), null, 'delivered without a truck')
assert.equal(autoStage({ bl_at: d }), 'soon', 'BL came, on the ferry')
assert.equal(autoStage({ bl_at: d, arrival_date: d }), 'waiting', 'arrived beats BL')
assert.equal(autoStage({ bl_at: d, truck_date: d }), 'truck')
assert.equal(autoStage({ kind: 'customs', bl_at: d }), null, 'customs job ignores BL')
console.log('ok')
