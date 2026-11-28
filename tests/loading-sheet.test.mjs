import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sheetPatch } from '../src/lib/loading-sheet.ts'

test('sheetPatch keeps filled fields, parses gross, rejects bad weight', () => {
  assert.deepEqual(sheetPatch({ seal_number: ' 622242 ', weighbridge_ticket: '', gross_kg: '31 450,5', other: 'x' }),
    { patch: { seal_number: '622242', gross_kg: 31450.5 } })
  assert.ok('error' in sheetPatch({ gross_kg: 'abc' }))
  assert.deepEqual(sheetPatch({}), { patch: {} })
})
