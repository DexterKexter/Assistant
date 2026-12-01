import { generateText, Output } from 'ai'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { openrouter } from '@/lib/agent-tools'
import { createServiceClient } from '@/lib/crm'
import { tg } from '@/lib/telegram'

// Carrier group, two steps per request, each confirmed by the same person before anything is saved:
// 1. "#0022 container provided [MSKU1234567]" (number typed or on a photo) → request gets the container,
//    a shipment is created from the request (pipeline: «Загрузка»).
// 2. Port waybill / weighbridge ticket (photo or PDF) captioned "#0022" → container, net weight, seal and
//    ticket number are read off it, the file goes to the shipment, export_date = today (pipeline: «Экспорт»).

// Reading a few fields off a photo: the small model is enough; the check digit and the confirm button catch misreads.
const MODEL = 'anthropic/claude-haiku-5.5'
// "request 0022" or "#0022" anywhere, or the bare number at the very start ("0022 MSKU1234567"),
// so digits of a container number are never taken for the request number.
const REQUEST = /(?:request\s*#?\s*|#\s*|^\s*)(\d{1,6})(?!\d)/i
const CONTAINER = /\b([A-Z]{4})\s?(\d{6})\s?(\d)\b/

export type TgFile = { file_id: string; mime_type?: string }

export function parseProvided(text: string) {
  const m = text.match(REQUEST)
  if (!m) return null
  const c = text.toUpperCase().match(CONTAINER)
  return { number: Number(m[1]), container: c ? c[1] + c[2] + c[3] : null, said: /provided/i.test(text) }
}

// "provided" is optional: a request number plus a container number or a file is enough.
// A bare "request 0022 …" question without either is ordinary chat, not a command.
export const isProvided = (text: string, file: boolean) => {
  const p = parseProvided(text)
  return !!p && (!!p.container || p.said || file)
}

// ISO 6346 check digit: catches a misread letter or digit on a photo.
export function containerValid(c: string) {
  if (!/^[A-Z]{4}\d{7}$/.test(c)) return false
  const letters: Record<string, number> = {}
  for (let i = 0, v = 10; i < 26; i++, v++) {
    if (v % 11 === 0) v++
    letters[String.fromCharCode(65 + i)] = v
  }
  const sum = [...c.slice(0, 10)].reduce((s, ch, i) => s + (letters[ch] ?? Number(ch)) * 2 ** i, 0)
  return (sum % 11) % 10 === Number(c[10])
}

const normContainer = (c: string | null | undefined) => (c ? parseProvided(`#0 ${c}`)?.container ?? null : null)

export async function download(file: TgFile) {
  const info = await (await tg('getFile', { file_id: file.file_id })).json()
  if (!info.result?.file_path) throw new Error('getFile failed')
  const path: string = info.result.file_path
  const bytes = new Uint8Array(await (await fetch(`https://api.telegram.org/file/bot${process.env.TELEGRAM_BOT_TOKEN}/${path}`)).arrayBuffer())
  const mime = file.mime_type ?? (path.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg')
  return { bytes, mime, ext: path.split('.').pop() ?? 'jpg' }
}

async function read<T extends z.ZodType>(file: TgFile, schema: T, prompt: string): Promise<z.infer<T>> {
  const { bytes, mime } = await download(file)
  const { output } = await generateText({
    model: openrouter.chat(MODEL),
    output: Output.object({ schema }),
    messages: [{ role: 'user', content: [
      mime === 'application/pdf' ? { type: 'file', data: bytes, mediaType: mime } : { type: 'image', image: bytes },
      { type: 'text', text: prompt },
    ] }],
  })
  return output as z.infer<T>
}

const CONTAINER_FIELD = z.string().nullable().describe('container number, 4 letters + 7 digits, e.g. MSKU1234567; null if not readable')
const TICKET = z.object({
  container: CONTAINER_FIELD,
  netWeightKg: z.number().nullable().describe('NET weight in kg (gross minus tare), not the 1st/2nd weighing'),
  seal: z.string().nullable().describe('seal number (on the document or on a seal in the photo)'),
  ticket: z.string().nullable().describe('ticket / waybill / document number'),
})

// Ticket NET (2nd − 1st weighing) is cargo + empty container, so cargo = NET − tare.
// ponytail: typical tares, not the one painted on the door; read that off the photo if precision matters.
const TARE: Record<number, number> = { 20: 2200, 40: 3800 }
export const cargoWeight = (net: number, size: number | null) => Math.max(0, net - (TARE[size ?? 40] ?? TARE[40]))

const pad = (n: number) => n.toString().padStart(4, '0')
const kg = (n: number) => `${n.toLocaleString('ru-RU')} kg`

type Request = {
  id: string; request_number: number; shipment_id: string | null; carrier_provided_at: string | null; container_number: string | null
  client_id: string | null; container_size: number; container_type: string | null; origin: string | null; destination: string | null
  carrier_id: string | null; sender_id: string | null; sender_name: string | null; loading_date: string | null
  created_by: string | null; sender: { name: string } | null
  port: string | null; transit: string | null; station: string | null; delivery_cost: number | null; price: number | null
}

// The request's shipment, created on first need. An open shipment with the same container is reused instead of duplicated.
async function ensureShipment(db: SupabaseClient, r: Request, container: string) {
  if (r.shipment_id) return r.shipment_id
  const { data: open } = await db.from('shipments').select('id').eq('container_number', container)
    .is('delivery_date', null).eq('is_completed', false).limit(1).maybeSingle()
  let id = open?.id as string | undefined
  if (!id) {
    const { data, error } = await db.from('shipments').insert({
      client_id: r.client_id, container_number: container, container_size: r.container_size, container_type: r.container_type,
      origin: r.origin, port: r.port, via: r.transit, destination_station: r.station, destination_city: r.destination, delivery_cost: r.delivery_cost, price: r.price, carrier_id: r.carrier_id, sender_id: r.sender_id,
      sender_name: r.sender_name ?? r.sender?.name ?? null, loading_date: r.loading_date, manager_id: r.created_by,
      notes: `Из заявки #${pad(r.request_number)}`,
    }).select('id').single()
    if (error || !data) throw new Error(`shipment insert: ${error?.message}`)
    id = data.id as string
  }
  await db.from('cargo_requests').update({ shipment_id: id }).eq('id', r.id)
  return id
}

export async function provided(chatId: number, messageId: number, fromId: number, text: string, file?: TgFile) {
  const say = (t: string, extra: object = {}) => tg('sendMessage', { chat_id: chatId, text: t, reply_parameters: { message_id: messageId }, ...extra })
  const cmd = parseProvided(text)!
  const db = createServiceClient()
  // Only requests the bot posted to this group: a carrier can't touch another carrier's request.
  const { data: request } = await db.from('cargo_requests').select('id, carrier_provided_at, container_number, container_size')
    .eq('request_number', cmd.number).eq('carrier_chat_id', chatId).maybeSingle()
  if (!request) return say(`Request #${pad(cmd.number)} not found in this group.`)
  // Container already provided: a file now is the port waybill.
  if (request.carrier_provided_at && file) return waybill(chatId, messageId, fromId, cmd.number, request.container_number, request.container_size, file)

  let container = cmd.container
  // Photo first, "provided #0022" after: take this person's photo from the last 15 minutes (the group archive).
  if (!container && !file) {
    const { data: recent } = await db.from('telegram_messages').select('file_id')
      .eq('chat_id', chatId).eq('from_id', fromId).not('file_id', 'is', null)
      .gte('sent_at', new Date(Date.now() - 15 * 60 * 1000).toISOString()).order('sent_at', { ascending: false }).limit(1).maybeSingle()
    if (recent?.file_id) file = { file_id: recent.file_id }
  }
  if (!container && file) {
    await tg('sendChatAction', { chat_id: chatId, action: 'typing' })
    try {
      container = normContainer((await read(file, z.object({ container: CONTAINER_FIELD }),
        'Read the shipping container number (ISO 6346: owner code 4 letters, 6 digits, check digit) on this photo. Do not guess.')).container)
    } catch (e) {
      console.error('container photo', e)
    }
    if (!container) return say(`Couldn't read the container number on the photo. Please type it: #${pad(cmd.number)} MSKU1234567`)
  }
  if (!container) return say(`📷 Send a photo of the container number as a reply to your message, or type it: #${pad(cmd.number)} MSKU1234567`)

  return say([
    `📦 Request #${pad(cmd.number)} — container provided`,
    `🔢 Container: ${container}${file ? ' (read from photo)' : ''}`,
    ...(containerValid(container) ? [] : ['⚠️ Check digit does not match — please verify the number.']),
    '',
    'Confirm?',
  ].join('\n'), { reply_markup: { inline_keyboard: [[
    { text: '✅ Yes, confirm', callback_data: `prov:ok:${fromId}:${cmd.number}:${container}` },
    { text: '✖ Cancel', callback_data: `prov:no:${fromId}` },
  ]] } })
}

async function waybill(chatId: number, messageId: number, fromId: number, number: number, provided: string | null, size: number | null, file: TgFile) {
  const say = (t: string, extra: object = {}) => tg('sendMessage', { chat_id: chatId, text: t, reply_parameters: { message_id: messageId }, ...extra })
  await tg('sendChatAction', { chat_id: chatId, action: 'typing' })
  let t: z.infer<typeof TICKET>
  try {
    t = await read(file, TICKET, 'This is a port waybill or weighbridge ticket for a shipping container. Read the fields. Do not guess: null if not on the document.')
  } catch (e) {
    console.error('waybill read', e)
    return say('⚠️ Could not read the document. Please send it again (photo or PDF).')
  }
  const container = normContainer(t.container) ?? provided
  const net = t.netWeightKg && t.netWeightKg > 0 ? Math.round(t.netWeightKg) : null
  const cargo = net ? cargoWeight(net, size) : null
  if (!container) return say(`Couldn't read the container number. Please resend with caption: #${pad(number)} MSKU1234567`)
  const { data: draft } = await createServiceClient().from('telegram_carrier_drafts')
    .insert({ from_id: fromId, data: { number, container, grossKg: net, netWeightKg: cargo, seal: t.seal, ticket: t.ticket, file } }).select('id').single()
  if (!draft) return say('⚠️ Could not save the draft. Please try again.')
  return say([
    `📄 Request #${pad(number)} — loaded, at port`,
    `🔢 Container: ${container}`,
    ...(provided && provided !== container ? [`⚠️ Differs from the provided container ${provided}`] : []),
    ...(containerValid(container) ? [] : ['⚠️ Check digit does not match — please verify the number.']),
    net && cargo !== null ? `⚖️ Gross (with container): ${kg(net)}\n📦 Cargo: ${kg(cargo)} (minus empty container ~${kg(net - cargo)})` : '⚖️ Weight: — (not found)',
    ...(t.seal ? [`🔒 Seal: ${t.seal}`] : []),
    ...(t.ticket ? [`🧾 Ticket: ${t.ticket}`] : []),
    '',
    'Confirm?',
  ].join('\n'), { reply_markup: { inline_keyboard: [[
    { text: '✅ Yes, confirm', callback_data: `wb:ok:${draft.id}` },
    { text: '✖ Cancel', callback_data: `wb:no:${draft.id}` },
  ]] } })
}

type Cb = { id: string; data: string; from: { id: number; first_name?: string; last_name?: string }; message: { message_id: number; chat: { id: number }; text?: string } }

// Drop the buttons and stamp the outcome so a card can't be pressed twice.
const stamp = (cb: Cb, footer: string) =>
  tg('editMessageText', { chat_id: cb.message.chat.id, message_id: cb.message.message_id, text: `${(cb.message.text ?? '').replace(/\n\nConfirm\?$/, '')}\n\n${footer}` })

const REQUEST_COLS = 'id, request_number, shipment_id, carrier_provided_at, container_number, client_id, container_size, container_type, origin, destination, carrier_id, sender_id, sender_name, loading_date, created_by, port, transit, station, delivery_cost, price, sender:senders(name)'

export async function providedButton(cb: Cb) {
  const [, action, author, number, container] = cb.data.split(':')
  const notice = (text: string) => tg('answerCallbackQuery', { callback_query_id: cb.id, text })
  if (Number(author) !== cb.from.id) return notice('Only the person who sent the command can confirm')
  if (action !== 'ok') return Promise.all([stamp(cb, '✖ Cancelled'), notice('Cancelled')])
  const by = [cb.from.first_name, cb.from.last_name].filter(Boolean).join(' ')
  const db = createServiceClient()
  const { data } = await db.from('cargo_requests')
    .update({ container_number: container, carrier_provided_at: new Date().toISOString(), carrier_provided_by: by })
    .eq('request_number', Number(number)).eq('carrier_chat_id', cb.message.chat.id).select(REQUEST_COLS).maybeSingle()
  if (!data) return notice('Request not found')
  try {
    await ensureShipment(db, data as unknown as Request, container)
  } catch (e) {
    console.error('provided shipment', e)
  }
  return Promise.all([stamp(cb, `✅ Confirmed by ${by}`), notice('Saved, thank you!')])
}

export async function waybillButton(cb: Cb) {
  const [, action, draftId] = cb.data.split(':')
  const notice = (text: string) => tg('answerCallbackQuery', { callback_query_id: cb.id, text })
  const db = createServiceClient()
  // Taking the draft deletes it: a second press finds nothing.
  const { data: draft } = await db.from('telegram_carrier_drafts').select('from_id, data').eq('id', draftId).maybeSingle()
  if (!draft) return notice('Already handled')
  if (Number(draft.from_id) !== cb.from.id) return notice('Only the person who sent the document can confirm')
  await db.from('telegram_carrier_drafts').delete().eq('id', draftId)
  if (action !== 'ok') return Promise.all([stamp(cb, '✖ Cancelled'), notice('Cancelled')])

  const d = draft.data as { number: number; container: string; grossKg?: number | null; netWeightKg: number | null; seal: string | null; ticket: string | null; file: TgFile }
  const by = [cb.from.first_name, cb.from.last_name].filter(Boolean).join(' ')
  try {
    const { data: request } = await db.from('cargo_requests').select(REQUEST_COLS)
      .eq('request_number', d.number).eq('carrier_chat_id', cb.message.chat.id).single()
    const r = request as unknown as Request
    const shipmentId = await ensureShipment(db, r, d.container)
    const { bytes, mime, ext } = await download(d.file)
    const path = `${shipmentId}/${mime === 'application/pdf' ? 'files' : 'photos'}/${Date.now()}_waybill_${d.number}.${ext}`
    const up = await db.storage.from('shipment-docs').upload(path, bytes, { contentType: mime })
    if (up.error) throw up.error
    const url = db.storage.from('shipment-docs').getPublicUrl(path).data.publicUrl
    const { data: s } = await db.from('shipments').select('photos, excel_files, notes').eq('id', shipmentId).single()
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Almaty' }).format(new Date())
    const line = [`Накладная из порта (${by}, ${today.split('-').reverse().join('.')})`, d.ticket && `№${d.ticket}`, d.grossKg && `брутто с контейнером ${kg(d.grossKg)}`, d.netWeightKg && `груз ≈ ${kg(d.netWeightKg)}`, d.seal && `пломба ${d.seal}`].filter(Boolean).join(', ')
    const { error } = await db.from('shipments').update({
      container_number: d.container, export_date: today,
      ...(d.seal ? { seal_number: d.seal } : {}),
      ...(d.ticket ? { weighbridge_ticket: d.ticket } : {}),
      ...(d.grossKg ? { gross_kg: d.grossKg } : {}),
      ...(d.netWeightKg ? { weight_tons: d.netWeightKg / 1000 } : {}),
      ...(mime === 'application/pdf' ? { excel_files: [...(s?.excel_files ?? []), url] } : { photos: [...(s?.photos ?? []), url] }),
      notes: [s?.notes, line].filter(Boolean).join('\n'),
    }).eq('id', shipmentId)
    if (error) throw error
    await db.from('cargo_requests').update({ container_number: d.container }).eq('id', r.id)
  } catch (e) {
    console.error('waybill save', e)
    return Promise.all([stamp(cb, '⚠️ Not saved — please send the document again'), notice('Error, not saved')])
  }
  return Promise.all([stamp(cb, `✅ Confirmed by ${by}`), notice('Saved, thank you!')])
}

// «Бот, разбери этот снимок» from the director / owner: read a weighbridge ticket and report it, nothing is saved.
// context = text around the photo (its caption, the replied message, the sender's text just before it): seal and size
// are often typed there rather than printed on the ticket.
const PARSE = z.object({
  date: z.string().nullable().describe('weighing date as dd.mm.yyyy'),
  time: z.string().nullable().describe('weighing time hh:mm'),
  vehicle: z.string().nullable().describe('vehicle / truck number'),
  container: CONTAINER_FIELD,
  ticket: z.string().nullable().describe('ticket number (No.)'),
  seal: z.string().nullable().describe('seal number: on the ticket, on a seal in the photo, or in the context text'),
  grossKg: z.number().nullable().describe('the ticket NET weight in kg (2nd minus 1st weighing) — this is cargo + container'),
  size: z.number().nullable().describe('container size 20 or 40 if stated in the context text, else null'),
})

export async function parseTicket(chatId: number, replyTo: number, file: TgFile, context: string, lang: 'ru' | 'en') {
  const en = lang === 'en'
  const say = (t: string) => tg('sendMessage', { chat_id: chatId, text: t, reply_parameters: { message_id: replyTo } })
  await tg('sendChatAction', { chat_id: chatId, action: 'typing' })
  let t: z.infer<typeof PARSE>
  try {
    t = await read(file, PARSE, `This should be a weighbridge ticket or waybill for a shipping container. Read the fields. Do not guess: null if not found.\nText sent with the photo:\n${context.slice(0, 2000) || '—'}`)
  } catch (e) {
    console.error('ticket parse', e)
    return say(en ? '⚠️ Could not read the photo. Please send it again.' : '⚠️ Не получилось прочитать снимок. Пришлите ещё раз.')
  }
  const container = normContainer(t.container)
  const db = createServiceClient()
  // Size and presence in the system from our own records first.
  const [{ data: req }, { data: ship }] = container
    ? await Promise.all([
        db.from('cargo_requests').select('request_number, container_size').eq('container_number', container).order('created_at', { ascending: false }).limit(1).maybeSingle(),
        db.from('shipments').select('container_size').eq('container_number', container).order('created_at', { ascending: false }).limit(1).maybeSingle(),
      ])
    : [{ data: null }, { data: null }]
  const size = (ship?.container_size ?? req?.container_size ?? (t.size === 20 || t.size === 40 ? t.size : null)) as number | null
  const n = (v: number) => `${v.toLocaleString(en ? 'en-US' : 'ru-RU')} ${en ? 'kg' : 'кг'}`
  const gross = t.grossKg && t.grossKg > 0 ? Math.round(t.grossKg) : null
  const weight = (s: number) => [
    `➖ ${en ? `Container tare ${s} ft` : `Тара контейнера ${s} ft`}: ${n(TARE[s])}`,
    `📦 ${en ? 'Net (cargo)' : 'Нетто (груз)'}: ${n(cargoWeight(gross!, s))}`,
  ]
  return say([
    en ? '📄 Weighbridge ticket — parsed' : '📄 Весовая накладная — разбор',
    '',
    `📅 ${en ? 'Date' : 'Дата'}: ${[t.date, t.time].filter(Boolean).join(', ') || '—'}`,
    `🚛 ${en ? 'Truck' : 'Машина'}: ${t.vehicle || '—'}`,
    `📦 ${en ? 'Container' : 'Контейнер'}: ${container ?? '—'}${size ? ` (${size} ft)` : ''}`,
    ...(container && !containerValid(container) ? [en ? '⚠️ Check digit does not match — verify the number.' : '⚠️ Контрольная цифра не сходится — проверьте номер.'] : []),
    `🧾 ${en ? 'Ticket' : 'Тикет'}: ${t.ticket ? `${en ? '#' : '№'}${t.ticket}` : '—'}`,
    `🔒 ${en ? 'Seal' : 'Пломба'}: ${t.seal || '—'}`,
    '',
    ...(gross
      ? [`⚖️ ${en ? 'Gross (with container)' : 'Брутто (с контейнером)'}: ${n(gross)}`,
         ...(size ? weight(size) : [en ? 'Size unknown — both options:' : 'Размер не указан — оба варианта:', ...weight(20), ...weight(40)])]
      : [en ? '⚖️ Weight: — (not found)' : '⚖️ Вес: — (не найден)']),
    ...(container && !req && !ship ? ['', en ? `⚠️ Container ${container} is not in the system — no request or shipment.` : `⚠️ Контейнера ${container} нет в базе — ни заявки, ни перевозки.`] : []),
    ...(req ? ['', en ? `🔗 Request #${pad(req.request_number)}` : `🔗 Заявка #${pad(req.request_number)}`] : []),
  ].join('\n'))
}

// Tracking list from a carrier (a photo of a status table, or text with several containers): read automatically,
// answered in the group, nothing is saved.
const TRACK = z.object({
  rows: z.array(z.object({
    container: z.string().describe('container number, 4 letters + 7 digits'),
    status: z.string().describe('status / current location exactly as written, e.g. "In Amirabad"; same wording for the same status'),
  })).describe('one row per container; empty if this is not a container tracking / status list'),
})
export type TrackRow = { container: string; status: string }

export const containersIn = (text: string) =>
  [...new Set([...text.toUpperCase().matchAll(new RegExp(CONTAINER, 'g'))].map(c => c[1] + c[2] + c[3]))]

export async function readTracking(text: string, file?: TgFile): Promise<TrackRow[]> {
  const media = file ? await download(file) : null
  const { output } = await generateText({
    model: openrouter.chat(MODEL),
    output: Output.object({ schema: TRACK }),
    messages: [{ role: 'user', content: [
      ...(media ? [media.mime === 'application/pdf' ? { type: 'file' as const, data: media.bytes, mediaType: media.mime } : { type: 'image' as const, image: media.bytes }] : []),
      { type: 'text', text: `Is this a tracking / status list of shipping containers (container number → where it is now)? If yes, list every row. If it is anything else (a cargo photo, a ticket, a document, chat), return no rows. Do not guess.\n${text.slice(0, 4000)}` },
    ] }],
  })
  const seen = new Set<string>()
  return (output as z.infer<typeof TRACK>).rows
    .map(r => ({ container: normContainer(r.container) ?? r.container.toUpperCase().replace(/\s/g, ''), status: r.status.trim() || '—' }))
    .filter(r => !seen.has(r.container) && seen.add(r.container))
}

// Grouped by status; flags misread numbers and containers we have no shipment for.
export function trackingText(rows: TrackRow[], known: Set<string>) {
  const groups = new Map<string, string[]>()
  for (const r of rows) groups.set(r.status, [...(groups.get(r.status) ?? []), r.container])
  const bad = rows.filter(r => !containerValid(r.container)).map(r => r.container)
  const missing = rows.filter(r => containerValid(r.container) && !known.has(r.container)).map(r => r.container)
  return [
    `📍 Tracking — ${rows.length} containers`,
    ...[...groups].flatMap(([status, list]) => ['', `${status} (${list.length}):`, ...list]),
    ...(bad.length ? ['', `⚠️ Check the number (${bad.length}):`, ...bad] : []),
    ...(missing.length ? ['', `❓ Not in our system (${missing.length}):`, ...missing] : []),
  ].join('\n')
}

export async function tracking(chatId: number, replyTo: number, text: string, file?: TgFile) {
  let rows: TrackRow[]
  try { rows = await readTracking(text, file) } catch (e) { return console.error('tracking read', e) }
  // ponytail: one container is ordinary chat, not a tracking list.
  if (rows.length < 2) return
  const { data } = await createServiceClient().from('shipments').select('container_number').in('container_number', rows.map(r => r.container))
  return tg('sendMessage', { chat_id: chatId, text: trackingText(rows, new Set((data ?? []).map(s => s.container_number as string))), reply_parameters: { message_id: replyTo } })
}
