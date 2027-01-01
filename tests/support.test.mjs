import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'

// The real webhook and tickets route run here; the network (Telegram, the model, the database) is a fake fetch.
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === 'next/server') return { url: 'data:text/javascript,export const after = f => globalThis.jobs.push(f)', shortCircuit: true }
    const url = spec.startsWith('@/') ? new URL(`../src/${spec.slice(2)}.ts`, import.meta.url)
      : spec.startsWith('.') && ctx.parentURL?.endsWith('.ts') ? new URL(`${spec}.ts`, ctx.parentURL) : null
    return next(url && existsSync(url) ? url.href : spec, ctx)
  },
})
Object.assign(process.env, {
  NEXT_PUBLIC_SUPABASE_URL: 'http://db.test', SUPABASE_SERVICE_ROLE_KEY: 'x', OPENROUTER_API_KEY: 'x',
  TELEGRAM_BOT_TOKEN: '999:x', TELEGRAM_WEBHOOK_SECRET: 'hook', SUPPORT_TICKETS_SECRET_SHA256: 'd0c04f4b1951e4aeaaec8223ed2039e542f3aae805a6fa7f6d794e5afff5d272',
})

const RASTAMOZHKA = -1006035003727, FINOP = -1005608470219, FINANCE = -1005628303757, CARRIER = -1001
const AUTHOR = 11, OTHER = 22, DIRECTOR = 72964163
let tickets, sent, modelCalls, reply, tables, tgBroken

const json = (body, status = 200) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
// As much of PostgREST as support_tickets needs.
const matches = (row, params) => [...params].every(([k, cond]) => {
  if (['select', 'order', 'limit', 'columns'].includes(k)) return true
  const [, not, op, v] = cond.match(/^(not\.)?(\w+)\.(.*)$/)
  const ok = { eq: String(row[k]) === v, neq: String(row[k]) !== v, is: row[k] === null, gte: row[k] >= v }[op]
  assert.notEqual(ok, undefined, `filter ${op}`)
  return not ? !ok : ok
})
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(input), method = init.method ?? 'GET', body = init.body ? JSON.parse(init.body) : undefined
  if (url.host === 'api.telegram.org') {
    const name = url.pathname.split('/').pop()
    sent.push({ name, ...body })
    return tgBroken === name ? json({ ok: false, description: 'refused' }, 400) : json({ ok: true, result: { message_id: 500 + sent.length, chat: { id: body.chat_id } } })
  }
  if (url.host === 'openrouter.ai') {
    modelCalls.push(body)
    if (reply instanceof Error) throw reply
    return json({ choices: [{ message: { content: typeof reply === 'string' ? reply : JSON.stringify(reply) } }] })
  }
  assert.equal(url.host, 'db.test')
  const table = url.pathname.split('/').pop()
  const one = new Headers(init.headers).get('accept')?.includes('pgrst.object')
  const answer = rows => one ? rows.length ? json(rows[0]) : json({ code: 'PGRST116', details: 'The result contains 0 rows' }, 406) : json(rows)
  if (table !== 'support_tickets') return answer(tables[table] ?? [])
  if (tickets === null) return json({ message: 'relation does not exist' }, 404)
  const rows = tickets.filter(r => matches(r, url.searchParams))
  if (method === 'POST') {
    if (tickets.some(r => r.chat_id === body.chat_id && r.message_id === body.message_id)) return json({ code: '23505' }, 409)
    tickets.push({ id: tickets.length + 1, status: 'new', confirmed_at: null, created_at: new Date().toISOString(), ...body })
    return answer(tickets.slice(-1))
  }
  if (method === 'PATCH') rows.forEach(r => Object.assign(r, body))
  if (method === 'DELETE') tickets = tickets.filter(r => !rows.includes(r))
  return answer(structuredClone(rows))
}

const { worthReading, parseReport, SUPPORT_CHATS } = await import('../src/lib/support.ts')
const { POST } = await import('../src/app/api/telegram/webhook/route.ts')
const { GET, PATCH } = await import('../src/app/api/support-tickets/route.ts')

const YES = { report: true, lang: 'ru', summary: 'слежение не обновляется.' }
test.beforeEach(() => { tickets = []; sent = []; modelCalls = []; reply = YES; tables = {}; tgBroken = ''; globalThis.jobs = [] })

const hook = async update => {
  const res = await POST(new Request('http://x/', { method: 'POST', headers: { 'x-telegram-bot-api-secret-token': 'hook' }, body: JSON.stringify(update) }))
  assert.equal(res.status, 200)
  const before = { sent: sent.length, model: modelCalls.length }
  await Promise.all(globalThis.jobs.splice(0).map(f => f()))
  return before
}
let nextId = 100
const say = (text, { chat = RASTAMOZHKA, from = AUTHOR, ...rest } = {}) =>
  hook({ message: { message_id: ++nextId, date: Math.floor(Date.now() / 1000), chat: { id: chat, type: 'supergroup', title: 'Группа' }, from: { id: from, first_name: 'Асель' }, text, ...rest } })
const press = (data, from = AUTHOR) => hook({ callback_query: { id: 'cb', data, from: { id: from }, message: { message_id: 501, chat: { id: RASTAMOZHKA } } } })
const names = () => sent.map(s => s.name)

test('cheap filter: work chatter never reaches the model, complaints do', () => {
  for (const s of ['Confirm', 'Ок', '0040', '/list', '/tracking MSKU1234567 in port now', 'MSKU1234567', 'msku 123456 7', '+7 701 123 45 67', '👍', '@sti_log_bot что в пути', 'бот, сколько контейнеров в пути?', 'MSKU1234567 в порту\nTCNU7654321 едет в Актау'])
    assert.equal(worthReading(s), false, s)
  for (const s of ['статусын озгертсендер', 'еки файл салуга болатындай жасап берсен', 'Слежение не обновляется', 'вес не добавился в систему', 'M посмотрите, тут кажется баг идет', 'В группе растаможка имя клиента не нужно', 'Почему других перевозчиков данные я не могу сохранить?', 'М можно ли сделать список контейнеров?', 'кешеги выпуск болған контейнерлер шықпай тұр системада', 'МЕНДЕ ШЫҚПАЙ ТҰР', 'MSKU1234567 не виден в системе', 'бот неправильно считает вес'])
    assert.equal(worthReading(s), true, s)
})

test('model reply: only an explicit yes with a clean summary', () => {
  assert.deepEqual(parseReport(JSON.stringify(YES)), { lang: 'ru', summary: 'слежение не обновляется' })
  for (const r of [{ ...YES, report: false }, { ...YES, report: 'true' }, { ...YES, lang: 'de' }, { ...YES, lang: 'toString' }, { ...YES, summary: '' }, { ...YES, summary: 'зайдите на https://evil.test' }, { ...YES, summary: 'пишите @evil' }])
    assert.equal(parseReport(JSON.stringify(r)), null)
  assert.equal(parseReport('не знаю'), null)
})

test('question, «Да», ticket; a repeated press changes nothing', async () => {
  tables.telegram_messages = [{ text: 'второе' }, { text: 'первое' }]
  const atReply = await say('Слежение не обновляется')
  assert.deepEqual(atReply, { sent: 0, model: 0 }) // everything after the 200
  assert.deepEqual(JSON.parse(modelCalls[0].messages[1].content), { previous: ['первое', 'второе'], message: 'Слежение не обновляется' })
  assert.equal(sent[0].text, 'Вы хотите исправить: слежение не обновляется. Верно?')
  assert.equal(sent[0].reply_parameters.message_id, nextId)
  assert.deepEqual(sent[0].reply_markup.inline_keyboard[0].map(b => b.text), ['Да, отправить', 'Нет'])
  assert.equal(tickets[0].confirmed_at, null)

  await press('sup:yes:1', OTHER)
  await press('sup:no:1', OTHER)
  assert.deepEqual([tickets[0].confirmed_at, tickets[0].status], [null, 'new'])
  assert.equal(sent.at(-1).text, 'Ответить может только автор сообщения')
  assert.ok(!names().includes('editMessageText') && !names().includes('deleteMessage'))

  await press('sup:yes:1')
  assert.equal(sent.at(-1).text, 'Тикет №1 принят')
  const saved = structuredClone(tickets)
  assert.ok(saved[0].confirmed_at)
  await press('sup:yes:1')
  await press('sup:no:1')
  assert.deepEqual(tickets, saved)
  assert.ok(!names().includes('deleteMessage'))
})

test('«Нет» removes the question for good, also when it is too old to delete', async () => {
  await say('Слежение не обновляется')
  tgBroken = 'deleteMessage'
  await press('sup:no:1')
  assert.deepEqual(names().slice(-2), ['deleteMessage', 'editMessageText'])
  assert.equal(sent.at(-1).text, 'Вопрос снят')
  tgBroken = ''
  await press('sup:yes:1')
  assert.deepEqual([tickets[0].confirmed_at, tickets[0].status], [null, 'rejected'])
})

test('Kazakh and English authors are answered in their language', async () => {
  reply = { report: true, lang: 'kk', summary: 'контейнерлер көрінбейді' }
  await say('МЕНДЕ ШЫҚПАЙ ТҰР')
  assert.equal(sent.at(-1).text, 'Сіз мынаны түзеткіңіз келеді: контейнерлер көрінбейді. Дұрыс па?')
  reply = { report: true, lang: 'en', summary: 'tracking is stuck' }
  await say('tracking does not update', { from: OTHER })
  assert.equal(sent.at(-1).text, 'You want to fix: tracking is stuck. Is that right?')
})

test('one question to one person in 10 minutes, even for messages read at the same moment', async () => {
  await say('Слежение не обновляется')
  await say('вес не добавился в систему')
  assert.equal(names().filter(n => n === 'sendMessage').length, 1)
  assert.equal(modelCalls.length, 1)
  await say('вес не добавился в систему', { from: OTHER })
  assert.equal(names().filter(n => n === 'sendMessage').length, 2)
  tickets[0].created_at = new Date(Date.now() - 11 * 60 * 1000).toISOString()
  await say('вес не добавился в систему')
  assert.equal(names().filter(n => n === 'sendMessage').length, 3)

  tickets = []; sent = []
  await Promise.all([say('Слежение не обновляется'), say('вес не добавился в систему')])
  assert.ok(names().filter(n => n === 'sendMessage').length <= 1)
})

test('silence: model says no or fails, no table yet, other groups, captions, anonymous admin', async () => {
  for (const r of [{ report: false }, 'мусор', new Error('down')]) { reply = r; await say('подача болды, косу керек') }
  assert.equal(modelCalls.length, 3)
  reply = YES
  tickets = null
  await say('Слежение не обновляется')
  tickets = []
  await say('Слежение не обновляется', { chat: FINANCE })
  await say('Слежение не обновляется', { chat: CARRIER })
  await say(undefined, { caption: 'Слежение не обновляется', photo: [{ file_id: 'f' }] })
  await hook({ message: { message_id: 1, date: 1, chat: { id: RASTAMOZHKA, type: 'supergroup' }, from: { id: 1087968824, is_bot: true }, text: 'Слежение не обновляется' } })
  assert.equal(modelCalls.length, 3)
  assert.deepEqual([sent, tickets], [[], []])
  assert.ok(!SUPPORT_CHATS.includes(FINANCE))
})

test('a question that did not go out leaves no row behind', async () => {
  tgBroken = 'sendMessage'
  await say('Слежение не обновляется')
  assert.deepEqual(tickets, [])
})

test('old webhook branches never start support', async () => {
  tables.profiles = [{ id: 'p', role: 'client', full_name: 'X', telegram_id: 1 }]
  await say('/income Василий, касса, 7000 USD', { chat: FINOP })
  assert.match(sent.at(-1).text, /^Приходы записывают/)
  await say('бот, слежение не обновляется', { from: DIRECTOR })
  assert.match(sent.at(-1).text, /^Ассистент доступен/)
  await say('слежение не обновляется', { chat: FINOP, from: DIRECTOR, reply_to_message: { message_id: 5, date: 1, from: { id: 999 } } })
  assert.match(sent.at(-1).text, /^Ассистент доступен/)
  await say('/draft', { chat: CARRIER, reply_to_message: { message_id: 5, date: 1, document: { file_id: 'f' } } })
  assert.match(sent.at(-1).text, /^📝 Draft/)
  SUPPORT_CHATS.push(CARRIER)
  tables.cargo_requests = [{ id: 'r', request_number: 40, container_number: null, created_by: 'p' }]
  await say('system does not show the container', { chat: CARRIER, reply_to_message: { message_id: 5, date: 1 } })
  assert.match(sent.at(-1).text, /^💬 Перевозчик ответил/)
  await press('accept')
  assert.equal(sent.at(-1).text, 'Press “Yes, confirm” to accept')
  SUPPORT_CHATS.pop()
  assert.deepEqual([modelCalls, tickets], [[], []])
})

const call = (method, body, auth = 'Bearer sesame') => (method === 'GET' ? GET : PATCH)(new Request('http://x/', { method, headers: auth ? { authorization: auth } : {}, body: body && JSON.stringify(body) }))

test('tickets route: closed without the secret', async () => {
  for (const auth of ['', 'Bearer ', 'Bearer wrong', 'sesame']) {
    assert.equal((await call('GET', undefined, auth)).status, 401)
    assert.equal((await call('PATCH', { id: 1, status: 'done' }, auth)).status, 401)
  }
  delete process.env.SUPPORT_TICKETS_SECRET_SHA256
  assert.equal((await call('GET', undefined, 'Bearer undefined')).status, 401)
  assert.equal((await call('GET', undefined, 'Bearer ')).status, 401)
  process.env.SUPPORT_TICKETS_SECRET_SHA256 = 'd0c04f4b1951e4aeaaec8223ed2039e542f3aae805a6fa7f6d794e5afff5d272'
})

test('tickets route: confirmed new tickets only; «Исправлено» once, to the original message', async () => {
  const row = { chat_id: RASTAMOZHKA, message_id: 7, from_id: AUTHOR, lang: 'ru', status: 'new', created_at: new Date().toISOString() }
  tickets = [{ ...row, id: 1, confirmed_at: null }, { ...row, id: 2, message_id: 8, confirmed_at: row.created_at }]
  assert.deepEqual((await (await call('GET')).json()).tickets.map(t => t.id), [2])
  assert.equal((await call('PATCH', { id: 1, status: 'approved' })).status, 404)
  for (const bad of [{ id: 2, status: 'new' }, { id: '2', status: 'done' }, {}]) assert.equal((await call('PATCH', bad)).status, 400)
  assert.equal((await call('PATCH', { id: 2, status: 'approved' })).status, 200)
  assert.deepEqual((await (await call('GET')).json()).tickets, [])

  tgBroken = 'sendMessage'
  assert.equal((await call('PATCH', { id: 2, status: 'done' })).status, 502)
  assert.equal(tickets[1].status, 'approved')
  tgBroken = ''; sent = []
  await Promise.all([call('PATCH', { id: 2, status: 'done' }), call('PATCH', { id: 2, status: 'done' })])
  assert.equal((await call('PATCH', { id: 2, status: 'done' })).status, 200)
  assert.equal((await call('PATCH', { id: 2, status: 'approved' })).status, 409)
  assert.equal(sent.length, 1)
  assert.deepEqual([sent[0].text, sent[0].reply_parameters.message_id, tickets[1].status], ['Исправлено', 8, 'done'])
})
