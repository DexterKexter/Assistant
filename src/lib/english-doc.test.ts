// Run: OPENROUTER_API_KEY=x npx tsx src/lib/english-doc.test.ts
import assert from 'node:assert/strict'
import { tableXlsx, translateXlsx } from './english-doc'
import { xlsxText } from './telegram-carrier'

async function main() {
  const ru = tableXlsx([['Наименование', 'Кол-во'], ['Бампер & капот', '12'], ['engine', '0012']])
  assert.equal(xlsxText(ru), 'Наименование\tКол-во\nБампер & капот\t12\nengine\t0012')
  const en = await translateXlsx(ru, async t => t.map(x => ({ 'Наименование': 'Name', 'Кол-во': 'Qty', 'Бампер & капот': 'Bumper & hood' })[x] ?? ''))
  assert.equal(xlsxText(en!), 'Name\tQty\nBumper & hood\t12\nengine\t0012')
  assert.equal(await translateXlsx(en!, async t => t), null) // already English: the original goes out
  await assert.rejects(translateXlsx(ru, async t => t)) // left in Russian
  console.log('ok')
}
main()
