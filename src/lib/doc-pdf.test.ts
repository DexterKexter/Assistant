// Run: npx tsx src/lib/doc-pdf.test.ts
import assert from 'node:assert'
import { paginate, jpegsToPdf } from './doc-pdf'

assert.deepEqual(paginate([{ top: 0, bottom: 60 }, { top: 60, bottom: 90, heading: true }, { top: 90, bottom: 150 }], 100),
  [{ top: 0, bottom: 60 }, { top: 60, bottom: 150 }]) // the heading moves with its text
assert.deepEqual(paginate([{ top: 0, bottom: 10 }, { top: 10, bottom: 20, newPage: true }], 100), [{ top: 0, bottom: 10 }, { top: 10, bottom: 20 }])
const t = new TextDecoder('latin1').decode(await jpegsToPdf([new Uint8Array([1, 2]), new Uint8Array([3])], 10, 20).arrayBuffer())
const start = +t.match(/startxref\n(\d+)/)![1]
assert.equal(t.slice(start, start + 4), 'xref')
const second = +t.slice(start).match(/(\d{10}) 00000 n/g)![1].slice(0, 10)
assert.ok(t.slice(second).startsWith('2 0 obj'))
console.log('ok')
