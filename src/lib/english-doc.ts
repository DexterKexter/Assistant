import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib'
import { generateText, Output } from 'ai'
import { z } from 'zod'
import { openrouter, QUICK, VISION_MODEL } from '@/lib/agent-tools'

// Papers for the foreign carriers go out in English. An .xlsx is translated in place (only the Cyrillic texts change:
// layout, numbers, formulas and stamps stay); a PDF or a photo becomes a new .xlsx table in English.
// null = nothing to translate, or a format we cannot read (.xls, .doc): the caller sends the original.
export type EnglishDoc = { ext: string; bytes: Uint8Array } | null

const CYR = /[а-яёәғқңөұүһі]/i
const RULES = 'Translate to English for a foreign freight carrier. The goods are mostly used car parts: use the trade terms ' +
  '(ноускат = nose cut, халфкат = half cut, ДВС = engine, АКПП = automatic transmission, МКПП = manual transmission, б/у = used, шт = pcs, мест = packages). ' +
  'Keep numbers, quantities, part numbers, model codes and car brands exactly as written. Text given in two languages stays only in English. ' +
  'Names of people, companies and places are transliterated. No Cyrillic letters may remain. Invent nothing.'

export async function toEnglish(bytes: Uint8Array, ext: string): Promise<EnglishDoc> {
  if (ext === '.xlsx') {
    const out = await translateXlsx(bytes, translate)
    return out && { ext, bytes: out }
  }
  const mediaType = ext === '.pdf' ? 'application/pdf' : /^\.(jpe?g|png|webp)$/.test(ext) ? `image/${ext === '.jpg' ? 'jpeg' : ext.slice(1)}` : null
  if (!mediaType) return null
  const { output } = await generateText({
    model: openrouter.chat(VISION_MODEL, QUICK),
    output: Output.object({ schema: z.object({
      already_english: z.boolean().describe('true if the document has no Cyrillic text at all'),
      rows: z.array(z.array(z.string())).describe('the whole document top to bottom, one array of cells per line; table lines keep all their columns, empty cells are ""'),
    }) }),
    system: `This is a packing list or an invoice. Copy all of it as lines of cells. ${RULES} Numbers: digits only with a dot for decimals, copied exactly. If already_english is true, return no rows.`,
    messages: [{ role: 'user', content: [
      mediaType === 'application/pdf' ? { type: 'file', data: bytes, mediaType } : { type: 'image', image: bytes, mediaType },
      { type: 'text', text: 'Copy the document in English.' },
    ] }],
  })
  if (output.already_english) return null
  if (!output.rows.length || CYR.test(JSON.stringify(output.rows))) throw new Error('not translated')
  return { ext: '.xlsx', bytes: tableXlsx(output.rows) }
}

async function translate(texts: string[]): Promise<string[]> {
  const { output } = await generateText({
    model: openrouter.chat(VISION_MODEL, QUICK),
    output: Output.object({ schema: z.object({ items: z.array(z.object({ n: z.number(), en: z.string() })) }) }),
    system: `These are the cells of a packing list or an invoice. ${RULES} Return every cell under its own number n.`,
    prompt: JSON.stringify(texts.map((text, n) => ({ n, text }))),
  })
  const byN = new Map(output.items.map(i => [i.n, i.en.trim()]))
  return texts.map((_, n) => byN.get(n) ?? '')
}

const un = (x: string) => x.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
const esc = (x: string) => x.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// The texts of an .xlsx live in <si> (shared strings) and <is> (inline) blocks, possibly cut into styled runs.
export async function translateXlsx(bytes: Uint8Array, tr: (texts: string[]) => Promise<string[]>): Promise<Uint8Array | null> {
  const files = readZip(bytes)
  const BLOCK = /<(si|is)>([\s\S]*?)<\/\1>/g
  const textOf = (xml: string) => [...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => un(m[1])).join('')
  const xml = files.filter(f => /sharedStrings\.xml$|worksheets\/[^/]+\.xml$/.test(f.name)).map(f => ({ f, x: unpack(f).toString('utf8') }))
  const texts = [...new Set(xml.flatMap(({ x }) => [...x.matchAll(BLOCK)].map(m => textOf(m[2]))).filter(t => CYR.test(t)))]
  if (!texts.length) return null
  const en = new Map<string, string>()
  // ponytail: 150 cells a call, one after another; parallel calls if long lists get slow.
  for (let i = 0; i < texts.length; i += 150) {
    const part = texts.slice(i, i + 150), got = await tr(part)
    part.forEach((t, n) => en.set(t, got[n]))
  }
  if (texts.some(t => !en.get(t) || CYR.test(en.get(t)!))) throw new Error('not translated')
  for (const { f, x } of xml) pack(f, x.replace(BLOCK, (all, tag, body) => {
    const t = en.get(textOf(body))
    return t ? `<${tag}><t xml:space="preserve">${esc(t)}</t></${tag}>` : all
  }).replace(/Лист(\d+)/g, 'Sheet$1'))
  for (const f of files) if (f.name === 'xl/workbook.xml') pack(f, unpack(f).toString('utf8').replace(/Лист(\d+)/g, 'Sheet$1')) // the tab's name
  return writeZip(files)
}

export function tableXlsx(rows: string[][]): Uint8Array {
  const cell = (v: string) => /^-?(0|[1-9]\d{0,10})(\.\d{1,6})?$/.test(v) ? `<c><v>${v}</v></c>` : `<c t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', NS = 'http://schemas.openxmlformats.org', PKG = `${NS}/package/2006`, DOC = `${NS}/officeDocument/2006/relationships`, MAIN = `${NS}/spreadsheetml/2006/main`
  const T = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
  const files = {
    '[Content_Types].xml': `<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="${T}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${T}.worksheet+xml"/></Types>`,
    '_rels/.rels': `<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${DOC}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="${MAIN}" xmlns:r="${DOC}"><sheets><sheet name="Packing list" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${DOC}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${MAIN}"><cols><col min="1" max="20" width="22" customWidth="1"/></cols><sheetData>${rows.map(r => `<row>${r.map(cell).join('')}</row>`).join('')}</sheetData></worksheet>`,
  }
  return writeZip(Object.entries(files).map(([name, body]) => { const f = { name, method: 0, crc: 0, size: 0, raw: Buffer.alloc(0) }; pack(f, X + body); return f }))
}

// Just enough of the zip format for an .xlsx; entries nobody touched are copied as they are.
type Entry = { name: string; method: number; crc: number; size: number; raw: Buffer }
const unpack = (f: Entry) => (f.method ? inflateRawSync(f.raw) : f.raw)
function pack(f: Entry, text: string) {
  const b = Buffer.from(text)
  Object.assign(f, { method: 8, crc: crc32(b), size: b.length, raw: deflateRawSync(b) })
}

export function readZip(bytes: Uint8Array): Entry[] {
  const b = Buffer.from(bytes)
  const end = b.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]))
  if (end < 0) throw new Error('not a zip')
  const out: Entry[] = []
  for (let i = 0, p = b.readUInt32LE(end + 16); i < b.readUInt16LE(end + 10); i++) {
    const nameLen = b.readUInt16LE(p + 28), off = b.readUInt32LE(p + 42)
    const start = off + 30 + b.readUInt16LE(off + 26) + b.readUInt16LE(off + 28)
    out.push({ name: b.toString('utf8', p + 46, p + 46 + nameLen), method: b.readUInt16LE(p + 10), crc: b.readUInt32LE(p + 16), size: b.readUInt32LE(p + 24), raw: b.subarray(start, start + b.readUInt32LE(p + 20)) })
    p += 46 + nameLen + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32)
  }
  return out
}

export function writeZip(files: Entry[]): Uint8Array {
  const body: Buffer[] = [], dir: Buffer[] = []
  let off = 0
  for (const f of files) {
    const name = Buffer.from(f.name)
    const h = Buffer.alloc(26) // the fields both headers share: version … extra length (0x800 = UTF-8 name)
    h.writeUInt16LE(20, 0); h.writeUInt16LE(0x800, 2); h.writeUInt16LE(f.method, 4); h.writeUInt16LE(0x21, 8)
    h.writeUInt32LE(f.crc >>> 0, 10); h.writeUInt32LE(f.raw.length, 14); h.writeUInt32LE(f.size, 18); h.writeUInt16LE(name.length, 22)
    const tail = Buffer.alloc(14); tail.writeUInt32LE(off, 10)
    body.push(Buffer.from([0x50, 0x4b, 3, 4]), h, name, f.raw)
    dir.push(Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), h, tail, name)
    off += 30 + name.length + f.raw.length
  }
  const cd = Buffer.concat(dir), eocd = Buffer.alloc(22)
  eocd.set([0x50, 0x4b, 5, 6]); eocd.writeUInt16LE(files.length, 8); eocd.writeUInt16LE(files.length, 10); eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(off, 16)
  return new Uint8Array(Buffer.concat([...body, cd, eocd]))
}
