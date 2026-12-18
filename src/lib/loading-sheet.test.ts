// Run: npx tsx src/lib/loading-sheet.test.ts
import assert from 'node:assert/strict'
import { cleanItems, listText, parseListText } from './loading-sheet'

const p = parseListText('Ноускаты 2\r\nТелевизор(суппорт радиатора) 3\n- Двигатель 2.0 TSI — 120 шт\n2 двери\nКапот 1, 35 кг\n\nПозвоните перед выгрузкой\n+7 701 000 00 00')
assert.deepEqual(p.rows, [
  { name: 'Ноускаты', qty: '2', weight_kg: '' },
  { name: 'Телевизор(суппорт радиатора)', qty: '3', weight_kg: '' },
  { name: 'Двигатель 2.0 TSI', qty: '120', weight_kg: '' },
  { name: 'двери', qty: '2', weight_kg: '' },
  { name: 'Капот', qty: '1', weight_kg: '35' },
])
assert.equal(p.notes, 'Позвоните перед выгрузкой\n+7 701 000 00 00') // no quantity, or no words → a note, not a row
const clean = cleanItems(p.rows)
assert.ok('items' in clean && clean.items.length === 5)
// A saved list comes back as the same text, weights included.
assert.deepEqual(parseListText(listText('items' in clean ? clean.items : [])).rows, p.rows)
console.log('loading-sheet ok')
