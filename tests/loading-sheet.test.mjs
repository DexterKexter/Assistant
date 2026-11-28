import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanItems, itemsTotal } from '../src/lib/loading-sheet.ts'

test('cleanItems: drops blank rows, name+qty required, weight optional', () => {
  const r = cleanItems([{ name: ' Шины ', qty: '120', weight_kg: '1 250,5' }, { name: '', qty: '', weight_kg: '' }, { name: 'Диски', qty: 4 }])
  assert.deepEqual(r, { items: [{ name: 'Шины', qty: 120, weight_kg: 1250.5 }, { name: 'Диски', qty: 4, weight_kg: null }] })
  assert.match(cleanItems([{ name: 'X', qty: '' }]).error, /Строка 1/)
  assert.match(cleanItems([{ qty: 3 }]).error, /наименование/)
  assert.deepEqual(itemsTotal(r.items), { rows: 2, qty: 124, weight: 1250.5 })
})
