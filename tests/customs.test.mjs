import test from 'node:test'
import assert from 'node:assert/strict'
const { parseParts, partsSum, partsText } = await import('../src/lib/customs.ts')

test('«4300 + 500 + 600» → parts and total, bad input → null', () => {
  assert.deepEqual(parseParts('4300 + 500 + 600'), [4300, 500, 600])
  assert.deepEqual(parseParts('6150'), [6150])
  assert.deepEqual(parseParts('5 500 + 250,5'), [5500, 250.5])
  assert.equal(partsSum([4300, 500, 600]), 5400)
  assert.equal(partsText([4300, 500, 600]), '4300 + 500 + 600')
  assert.equal(parseParts('abc'), null)
  assert.equal(parseParts(''), null)
  assert.equal(parseParts('100 + -5'), null)
})
