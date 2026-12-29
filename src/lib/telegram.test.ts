// Run: TELEGRAM_WEBHOOK_SECRET=x npx tsx src/lib/telegram.test.ts
import assert from 'node:assert'
import { linkToken, tgKind, tgParts, userIdFromLinkToken } from './telegram'

const id = '0e5d5c1b-1b52-4b6f-9288-dc01297ca472'
const token = linkToken(id)
assert.match(token, /^[\w-]{49}$/)
assert.equal(userIdFromLinkToken(token), id)
assert.equal(userIdFromLinkToken(linkToken(id, -1)), null, 'expired')
assert.equal(userIdFromLinkToken(token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A')), null, 'tampered signature')
assert.equal(userIdFromLinkToken('garbage'), null)

// Long digests: cut between containers, never inside a line, nothing lost.
const blocks = Array.from({ length: 40 }, (_, i) => `📦 TCNU${String(i).padStart(7, '0')} · Клиент\n❌ Загрузочный лист\n🔗 https://sti-cargo.com/load/${'a'.repeat(32)}`)
const long = ['📋 Нет документов — 40', ...blocks].join('\n\n')
const parts = tgParts(long, 1000)
assert.ok(parts.length > 1 && parts.every(p => p.length <= 1000))
assert.equal(parts.join('\n\n'), long, 'every block survives whole')
assert.deepEqual(tgParts('short'), ['short'])
assert.deepEqual(tgParts('intro\n\n' + 'x'.repeat(8) + '\n' + 'y'.repeat(8), 12), ['intro', 'x'.repeat(8), 'y'.repeat(8)], 'no blank line near the end: cut at a line break')
assert.deepEqual(tgParts('z'.repeat(25), 10).map(p => p.length), [10, 10, 5])

// Journal category: the first line without emoji, counts and container numbers.
assert.equal(tgKind('📋 Нет документов — 18\nЖдём лист'), 'Нет документов')
assert.equal(tgKind('✅ Выпущен с таможни — ждём добро\n\n📦 TCNU1234567'), 'Выпущен с таможни')
assert.equal(tgKind('🛃 На таможне'), 'На таможне')
assert.equal(tgKind('📦 TCNU1234567 40\''), 'Без заголовка')
console.log('ok')
