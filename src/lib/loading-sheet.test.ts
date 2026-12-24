// Run: npx tsx src/lib/loading-sheet.test.ts
import assert from 'node:assert/strict'
import { cleanItems, clientName, listText, parseListText } from './loading-sheet'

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
// Thousands, units, brackets: what suppliers actually type.
const q = (line: string) => { const r = parseListText(line).rows[0]; return r ? `${r.name}|${r.qty}|${r.weight_kg}` : 'note' }
assert.equal(q('Коробки 1,200'), 'Коробки|1200|')
assert.equal(q('Шины 1.200'), 'Шины|1200|')
assert.equal(q('Cartons 1 000'), 'Cartons|1000|')
assert.equal(q('Запчасти 2,500 pcs, 12,400 kg'), 'Запчасти|2500|12400')
assert.equal(q('Тормозные колодки 1200 шт 3 500 кг'), 'Тормозные колодки|1200|3500')
assert.equal(q('Engine 120 ctns'), 'Engine|120|')
assert.equal(q('Двигатели 120 коробок'), 'Двигатели|120|')
assert.equal(q('Бампер 10 (б/у)'), 'Бампер (б/у)|10|')
assert.equal(q('Бампер 10 шт (б/у), 35 кг'), 'Бампер (б/у)|10|35')
assert.equal(q('Масло 1,5 л — 12'), 'Масло 1,5 л|12|')
assert.equal(q('Капот 2, 12,5 кг'), 'Капот|2|12.5')
assert.equal(q('Шины 205/55 R16 100'), 'Шины 205/55 R16|100|')
assert.equal(q('BMW 320 5'), 'BMW 320|5|')
assert.equal(q('2 коробки передач'), 'коробки передач|2|') // a unit word is never cut off the front of a name
assert.equal(q('двигатели, двери, капоты'), 'note')
const big = cleanItems([{ name: 'Коробки', qty: '1,200', weight_kg: '12 400' }, { name: 'Плёнка', qty: 3, weight_kg: 1.234 }])
assert.deepEqual(big, { items: [{ name: 'Коробки', qty: 1200, weight_kg: 12400 }, { name: 'Плёнка', qty: 3, weight_kg: 1.234 }] })
assert.equal(q(listText('items' in big ? big.items : []).split('\n')[1]), 'Плёнка|3|1.23')
assert.equal(clientName('Packing list & Invoice MSKU.xlsx'), 'Packing-list---Invoice-MSKU.xlsx')
console.log('loading-sheet ok')
