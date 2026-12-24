import { AUTO_CHAT } from '@/lib/auto-notify'
import { generateText, NoObjectGeneratedError, NoOutputGeneratedError, Output } from 'ai'
import { inflateRawSync } from 'node:zlib'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { openrouter, QUICK, VISION_MODEL } from '@/lib/agent-tools'
import { createServiceClient } from '@/lib/crm'
import { loadingLink } from '@/lib/crm-notify'
import { tg, tgCall, tgText } from '@/lib/telegram'
import { owned } from '@/lib/cargo-requests'
import { soonDue } from '@/lib/border-lead'

// Carrier group, two steps per request, each confirmed by the same person before anything is saved:
// 1. "#0022 container provided [MSKU1234567]" (number typed or on a photo) → request gets the container,
//    a shipment is created from the request (pipeline: «Загрузка»).
// 2. Port waybill / weighbridge ticket (photo or PDF) captioned "#0022" → container, net weight, seal and
//    ticket number are read off it, the file goes to the shipment, departure_date = today if empty (pipeline: «Экспорт»).

// Reading a few fields off a photo: the small model is enough; the check digit and the confirm button catch misreads.
// "request 0022" or "#0022" anywhere. A bare number counts only at the very start, with 3–4 digits and nothing
// glued to it ("0022 MSKU1234567"): "1. TCNU…" (the daily tracking list), "19.12 …", "40 HC …" and the digits of a
// container number are never a request number. ponytail: past request #9999 a bare number needs "#".
const REQUEST = /(?:request\s*#?\s*|#\s*)(\d{1,6})(?!\d)|^\s*(\d{3,4})(?![\d.,)/:-])/i
const CONTAINER = /\b([A-Z]{4})\s?(\d{6})\s?(\d)\b/

export type TgFile = { file_id: string; mime_type?: string; file_name?: string }

export function parseProvided(text: string) {
  const m = text.match(REQUEST)
  if (!m) return null
  const c = text.toUpperCase().match(CONTAINER)
  return { number: Number(m[1] ?? m[2]), container: c ? c[1] + c[2] + c[3] : null, said: /provided/i.test(text) }
}

// "provided" is optional: a request number plus a container number or a file is enough.
// A bare "request 0022 …" question without either is ordinary chat, not a command.
// Two or more containers is a tracking list, whatever number it starts with.
export const isProvided = (text: string, file: boolean) => {
  const p = parseProvided(text)
  return !!p && (!!p.container || p.said || file) && containersIn(text).length < 2
}
// Just the request number ("0040", "#44"): its photo comes as a separate message, before or after (see the webhook).
export const bareRequest = (text: string) => /^\s*(?:request\s*)?#?\s*\d{1,6}\s*$/i.test(text) && !!parseProvided(text)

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

// Telegram drops a connection now and then: one more try before giving up.
export async function download(file: TgFile, again = true): Promise<{ bytes: Uint8Array; mime: string; ext: string }> {
  try {
    const info = await (await tg('getFile', { file_id: file.file_id })).json()
    if (!info.result?.file_path) throw new Error('getFile failed')
    const path: string = info.result.file_path
    const res = await fetch(`https://api.telegram.org/file/bot${process.env.TELEGRAM_BOT_TOKEN}/${path}`)
    if (!res.ok) throw new Error(`file download ${res.status}`)
    const mime = file.mime_type ?? (path.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg')
    return { bytes: new Uint8Array(await res.arrayBuffer()), mime, ext: path.split('.').pop() ?? 'jpg' }
  } catch (e) {
    if (!again) throw e
    await new Promise(r => setTimeout(r, 1500))
    return download(file, false)
  }
}

// A dropped connection or a model outage is not «could not read the document»: then the sender is asked to send the
// file again, never to retype what is on it. Only an answer the model could not shape into the fields means unreadable.
const unreadable = (e: unknown) => NoObjectGeneratedError.isInstance(e) || NoOutputGeneratedError.isInstance(e)
const TEMP = '⚠️ Temporary failure on our side — the file was not read. Please send it again in a minute.'
const TEMP_RU = '⚠️ Временный сбой — файл не прочитан. Пришлите его ещё раз через минуту.'

// Replies never throw and leave a trace when Telegram refuses them (tgText → tg_failures); a long one goes in parts.
const sayTo = (chatId: number, messageId: number) => (t: string, extra: object = {}) =>
  tgText(chatId, t, { reply_parameters: { message_id: messageId }, ...extra })
const call = (method: string, body: object) => tgCall(method, body as { chat_id?: unknown; text?: string })

// Several files (an album) are read as one document.
async function read<T extends z.ZodType>(files: TgFile[], schema: T, prompt: string): Promise<z.infer<T>> {
  const got = await Promise.all(files.map(f => download(f)))
  const { output } = await generateText({
    model: openrouter.chat(VISION_MODEL, QUICK),
    output: Output.object({ schema }),
    messages: [{ role: 'user', content: [
      ...got.map(({ bytes, mime }) => mime === 'application/pdf' ? { type: 'file' as const, data: bytes, mediaType: mime } : { type: 'image' as const, image: bytes }),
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
  tareKg: z.number().nullable().describe('only for a photo of the container door: the TARE weight in kg painted on it ("3.830 KGS" = 3830); null on a ticket or waybill'),
})

// Ticket NET (2nd − 1st weighing) is cargo + empty container, so cargo = NET − tare.
// The tare painted on the door (shipments.tare_kg, read when the container is provided); typical tares when unknown.
const TARE: Record<number, number> = { 20: 2200, 40: 3800 }
export const cargoWeight = (net: number, size: number | null, tare?: number | null) => Math.max(0, net - (tare || TARE[size ?? 40] || TARE[40]))
// An empty 20'/40' weighs ~1.8–4.8 t: anything else is a misread (lb, max gross, payload).
// «3.830 KGS» is written with a dot for thousands: 3.83 read as a decimal means 3 830 kg.
export const tareOk = (t: number | null | undefined) => { const v = t && t < 10 ? t * 1000 : t; return v && v >= 1500 && v <= 5500 ? Math.round(v) : null }
const TARE_FIELD = z.number().nullable().describe('TARE weight in kg painted on the container door (the TARE line, not MAX GROSS / PAYLOAD / CUBE; kg, not lb; a dot there separates thousands: "3.830 KGS" = 3830); null if not readable')

const pad = (n: number) => n.toString().padStart(4, '0')
const kg = (n: number) => `${n.toLocaleString('ru-RU')} kg`

type Request = {
  id: string; request_number: number; shipment_id: string | null; carrier_provided_at: string | null; container_number: string | null
  client_id: string | null; container_size: number; container_type: string | null; for_sale: boolean; origin: string | null; destination: string | null
  carrier_id: string | null; sender_id: string | null; sender_name: string | null; loading_date: string | null
  created_by: string | null; sender: { name: string } | null
  port: string | null; transit: string | null; station: string | null; delivery_cost: number | null; price: number | null
}

// The request's shipment, created on first need. An open shipment with the same container is reused instead of duplicated.
async function ensureShipment(db: SupabaseClient, r: Request, container: string) {
  if (r.shipment_id) return r.shipment_id
  const { data: opens } = await db.from('shipments').select('id, cargo_requests(id)').eq('container_number', container)
    .is('delivery_date', null).eq('is_completed', false)
  // Never borrow another request's shipment (that is how #0040 got glued onto #0036's).
  let id = (opens ?? []).find(o => !(o.cargo_requests as unknown[] | null)?.length)?.id as string | undefined
  if (!id) {
    const { data, error } = await db.from('shipments').insert({
      client_id: r.client_id, container_number: container, container_size: r.container_size, container_type: r.container_type, for_sale: r.for_sale,
      origin: r.origin, port: r.port, via: r.transit, destination_station: r.station, destination_city: r.destination, delivery_cost: r.delivery_cost, price: r.price, carrier_id: r.carrier_id, sender_id: r.sender_id,
      sender_name: r.sender_name ?? r.sender?.name ?? null, manager_id: r.created_by,
      loading_date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Almaty' }).format(new Date()), // the fact: the day the carrier reported it, not the request's planned date
      notes: `Из заявки #${pad(r.request_number)}`,
    }).select('id').single()
    if (error || !data) throw new Error(`shipment insert: ${error?.message}`)
    id = data.id as string
  }
  await db.from('cargo_requests').update({ shipment_id: id }).eq('id', r.id)
  return id
}

// more = the other photos of the same album: read together with the first as one document.
export async function provided(chatId: number, messageId: number, fromId: number, text: string, file?: TgFile, more: TgFile[] = []) {
  const say = sayTo(chatId, messageId)
  const cmd = parseProvided(text)!
  const db = createServiceClient()
  // Only requests the bot posted to this group: a carrier can't touch another carrier's request.
  const { data: request } = await db.from('cargo_requests').select('id, carrier_provided_at, container_number, container_size, shipment_id')
    .eq('request_number', cmd.number).eq('carrier_chat_id', chatId).maybeSingle()
  if (!request) return say(`Request #${pad(cmd.number)} not found in this group.`)
  // Container already provided: a file now is the port waybill.
  if (request.carrier_provided_at && request.container_number && !file)
    return say(cmd.container && cmd.container !== request.container_number
      ? `Request #${pad(cmd.number)} already has container ${request.container_number}. It can't be changed from the chat — ask the manager.`
      : `📷 Request #${pad(cmd.number)} has container ${request.container_number}. Send the weighbridge ticket (photo or PDF) with caption #${pad(cmd.number)}.`)
  if (request.carrier_provided_at && file) return waybill(chatId, messageId, fromId, cmd.number, request.container_number, request.container_size, request.shipment_id, [file, ...more])

  let container = cmd.container
  // Photo first, "provided #0022" after: take this person's photo from the last 15 minutes (the group archive).
  if (!container && !file) {
    const { data: recent } = await db.from('telegram_messages').select('file_id')
      .eq('chat_id', chatId).eq('from_id', fromId).not('file_id', 'is', null)
      .gte('sent_at', new Date(Date.now() - 15 * 60 * 1000).toISOString()).order('sent_at', { ascending: false }).limit(1).maybeSingle()
    if (recent?.file_id) file = { file_id: recent.file_id }
  }
  // The door photo: container number (unless typed) and the TARE painted on it — for the cargo net later.
  let tare: number | null = null
  if (file) {
    await call('sendChatAction', { chat_id: chatId, action: 'typing' })
    try {
      const r = await read([file, ...more], z.object({ container: CONTAINER_FIELD, tareKg: TARE_FIELD }),
        'Read the shipping container number (ISO 6346: owner code 4 letters, 6 digits, check digit) and the TARE weight in kg painted on the door, on this photo. Do not guess.')
      container ??= normContainer(r.container)
      tare = tareOk(r.tareKg)
    } catch (e) {
      console.error('container photo', e)
      // The photo is fine, it just did not come through: asking to type the number would be wrong. A typed number goes on without the tare.
      if (!unreadable(e) && !container) return say(TEMP)
    }
    if (!container) return say(`Couldn't read the container number on the photo. Please type it: #${pad(cmd.number)} MSKU1234567`)
  }
  if (!container) return say(`📷 Send a photo of the container number as a reply to your message, or type it: #${pad(cmd.number)} MSKU1234567`)

  return say([
    `📦 Request #${pad(cmd.number)} — container provided`,
    `🔢 Container: ${container}${file && !cmd.container ? ' (read from photo)' : ''}`,
    ...(containerValid(container) ? [] : ['⚠️ Check digit does not match — please verify the number.']),
    tare ? `⚖️ Tare (empty container): ${kg(tare)}` : '⚖️ Tare: — send a photo of the door with the TARE line',
    '',
    'Confirm?',
  ].join('\n'), { reply_markup: { inline_keyboard: [[
    { text: '✅ Yes, confirm', callback_data: `prov:ok:${fromId}:${cmd.number}:${container}:${tare ?? ''}` },
    { text: '✖ Cancel', callback_data: `prov:no:${fromId}` },
  ]] } })
}

async function waybill(chatId: number, messageId: number, fromId: number, number: number, provided: string | null, size: number | null, shipmentId: string | null, files: TgFile[]) {
  const say = sayTo(chatId, messageId)
  await call('sendChatAction', { chat_id: chatId, action: 'typing' })
  let t: z.infer<typeof TICKET>
  try {
    t = await read(files, TICKET, 'This should be a port waybill or weighbridge ticket for a shipping container; it may instead be a photo of the container door, a seal or the cargo. Read the fields. Do not guess: null if not on the document.')
  } catch (e) {
    console.error('waybill read', e)
    return say(unreadable(e) ? '⚠️ Could not read the document. Please send it again (photo or PDF).' : TEMP)
  }
  const container = normContainer(t.container) ?? provided
  const net = t.netWeightKg && t.netWeightKg > 0 ? Math.round(t.netWeightKg) : null
  const { data: sh } = shipmentId ? await createServiceClient().from('shipments').select('tare_kg').eq('id', shipmentId).maybeSingle() : { data: null }
  const tare = (sh?.tare_kg as number | null) ?? null
  // No weight and no ticket number = not a ticket (a door, a seal, the cargo): no card, nothing to confirm. The one
  // thing kept is the TARE off the door of this very container — the "container provided" card asks for that photo.
  if (!net && !t.ticket) {
    const door = tareOk(t.tareKg)
    if (door && shipmentId && !tare && provided && normContainer(t.container) === provided) {
      await createServiceClient().from('shipments').update({ tare_kg: door }).eq('id', shipmentId)
      return say(`⚖️ Request #${pad(number)} — tare saved: ${kg(door)}. Now send the weighbridge ticket with caption #${pad(number)}.`)
    }
    return say(`⚠️ No weight or ticket number on this photo — it is not a weighbridge ticket, nothing saved. Send the ticket (photo or PDF) with caption #${pad(number)}.`)
  }
  const cargo = net ? cargoWeight(net, size, tare) : null
  if (!container) return say(`Couldn't read the container number. Please resend with caption: #${pad(number)} MSKU1234567`)
  // The container number of a provided request is fixed: a different one on the document means a wrong request number.
  if (provided && container !== provided)
    return say(`⚠️ Container on the document is ${container}, but request #${pad(number)} has ${provided}. Check the request number and send again. Nothing saved.`)
  const { data: draft } = await createServiceClient().from('telegram_carrier_drafts')
    .insert({ from_id: fromId, data: { number, container, grossKg: net, netWeightKg: cargo, seal: t.seal, ticket: t.ticket, file: files[0], more: files.slice(1) } }).select('id').single()
  if (!draft) return say('⚠️ Could not save the draft. Please try again.')
  return say([
    `📄 Request #${pad(number)} — loaded, at port`,
    `🔢 Container: ${container}`,
    ...(containerValid(container) ? [] : ['⚠️ Check digit does not match — please verify the number.']),
    net && cargo !== null ? `⚖️ Gross (with container): ${kg(net)}\n📦 Cargo: ${kg(cargo)} (minus empty container ${tare ? '' : '~'}${kg(net - cargo)})` : '⚖️ Weight: — (not found)',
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
  call('editMessageText', { chat_id: cb.message.chat.id, message_id: cb.message.message_id, text: `${(cb.message.text ?? '').replace(/\n\n(Confirm|Подтвердить)\?$/, '')}\n\n${footer}` })

const REQUEST_COLS = 'id, request_number, shipment_id, carrier_provided_at, container_number, client_id, container_size, container_type, for_sale, origin, destination, carrier_id, sender_id, sender_name, loading_date, created_by, port, transit, station, delivery_cost, price, sender:senders(name)'

export async function providedButton(cb: Cb) {
  const [, action, author, number, container, tare] = cb.data.split(':')
  const notice = (text: string) => call('answerCallbackQuery', { callback_query_id: cb.id, text })
  if (Number(author) !== cb.from.id) return notice('Only the person who sent the command can confirm')
  if (action !== 'ok') return Promise.all([stamp(cb, '✖ Cancelled'), notice('Cancelled')])
  const by = [cb.from.first_name, cb.from.last_name].filter(Boolean).join(' ')
  const db = createServiceClient()
  const { data } = await db.from('cargo_requests')
    .update({ container_number: container, carrier_provided_at: new Date().toISOString(), carrier_provided_by: by })
    .eq('request_number', Number(number)).eq('carrier_chat_id', cb.message.chat.id)
    .or(`container_number.is.null,container_number.eq.${container}`) // a set number is never overwritten
    .is('carrier_provided_at', null) // of two quick presses only the first gets the row and makes the shipment
    .select(REQUEST_COLS).maybeSingle()
  if (!data) {
    const { data: now } = await db.from('cargo_requests').select('container_number').eq('request_number', Number(number)).eq('carrier_chat_id', cb.message.chat.id).maybeSingle()
    return now?.container_number === container ? notice('Already saved') : Promise.all([stamp(cb, '⚠️ Not saved — this request already has another container'), notice('Not saved')])
  }
  try {
    const id = await ensureShipment(db, data as unknown as Request, container)
    if (tareOk(Number(tare))) await db.from('shipments').update({ tare_kg: Number(tare) }).eq('id', id)
  } catch (e) {
    console.error('provided shipment', e)
  }
  return Promise.all([stamp(cb, `✅ Confirmed by ${by}`), notice('Saved, thank you!')])
}

// Taking a draft deletes it in the same query, so of two quick presses only one gets the row.
async function takeDraft(db: SupabaseClient, id: string, fromId: number): Promise<{ data: unknown } | 'gone' | 'other'> {
  const { data } = await db.from('telegram_carrier_drafts').delete().eq('id', id).eq('from_id', fromId).select('data').maybeSingle()
  if (data) return data
  return (await db.from('telegram_carrier_drafts').select('id').eq('id', id).maybeSingle()).data ? 'other' : 'gone'
}

export async function waybillButton(cb: Cb) {
  const [, action, draftId] = cb.data.split(':')
  const notice = (text: string) => call('answerCallbackQuery', { callback_query_id: cb.id, text })
  const db = createServiceClient()
  const draft = await takeDraft(db, draftId, cb.from.id)
  if (typeof draft === 'string') return notice(draft === 'gone' ? 'Already handled' : 'Only the person who sent the document can confirm')
  if (action !== 'ok') return Promise.all([stamp(cb, '✖ Cancelled'), notice('Cancelled')])

  const d = draft.data as { number: number; container: string; grossKg?: number | null; netWeightKg: number | null; seal: string | null; ticket: string | null; file: TgFile; more?: TgFile[] }
  const by = [cb.from.first_name, cb.from.last_name].filter(Boolean).join(' ')
  try {
    const { data: request } = await db.from('cargo_requests').select(REQUEST_COLS)
      .eq('request_number', d.number).eq('carrier_chat_id', cb.message.chat.id).single()
    const r = request as unknown as Request
    const shipmentId = await ensureShipment(db, r, d.container)
    // Every photo of the album is kept: PDFs with the documents, images with the photos.
    const pdfs: string[] = [], photos: string[] = []
    for (const [i, f] of [d.file, ...(d.more ?? [])].entries()) {
      const { bytes, mime, ext } = await download(f)
      const pdf = mime === 'application/pdf'
      const path = `${shipmentId}/${pdf ? 'files' : 'photos'}/${Date.now()}_waybill_${d.number}${i ? `_${i + 1}` : ''}.${ext}`
      const up = await db.storage.from('shipment-docs').upload(path, bytes, { contentType: mime })
      if (up.error) throw up.error
      ;(pdf ? pdfs : photos).push(db.storage.from('shipment-docs').getPublicUrl(path).data.publicUrl)
    }
    const { data: s } = await db.from('shipments').select('container_number, photos, excel_files, notes, departure_date, weight_tons').eq('id', shipmentId).single()
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Almaty' }).format(new Date())
    const line = [`Накладная из порта (${by}, ${today.split('-').reverse().join('.')})`, d.ticket && `№${d.ticket}`, d.grossKg && `брутто с контейнером ${kg(d.grossKg)}`, d.netWeightKg && `груз ≈ ${kg(d.netWeightKg)}`, d.seal && `пломба ${d.seal}`].filter(Boolean).join(', ')
    const { error } = await db.from('shipments').update({
      container_number: s?.container_number || d.container, // an existing number is never overwritten
      // The weighing = loading is over and the container left: «Экспорт» is today unless already set. Only the bot does this, not a hand-typed weight.
      // Not without the weight: the client's «weighed» WhatsApp is queued by the DB when the weight lands on a shipment that has no departure date yet.
      ...(s?.departure_date || !d.netWeightKg ? {} : { departure_date: today }),
      ...(d.seal ? { seal_number: d.seal } : {}),
      ...(d.ticket ? { weighbridge_ticket: d.ticket } : {}),
      ...(d.grossKg ? { gross_kg: d.grossKg } : {}),
      ...(d.netWeightKg ? { weight_tons: d.netWeightKg / 1000 } : {}),
      ...(pdfs.length ? { excel_files: [...(s?.excel_files ?? []), ...pdfs] } : {}),
      ...(photos.length ? { photos: [...(s?.photos ?? []), ...photos] } : {}),
      notes: [s?.notes, line].filter(Boolean).join('\n'),
    }).eq('id', shipmentId)
    if (error) throw error
    if (!r.container_number) await db.from('cargo_requests').update({ container_number: d.container }).eq('id', r.id)
    // «Контейнер взвешен» goes out once per shipment, with its first weight: a second ticket, or one without a weight, repeats nothing.
    if (d.netWeightKg && !s?.weight_tons) await loadingDone(db, shipmentId, d.netWeightKg).catch(e => console.error('loading done', e))
  } catch (e) {
    console.error('waybill save', e)
    // Nothing above is saved before the last step, so the draft goes back and the same button works again.
    const back = await db.from('telegram_carrier_drafts').insert({ id: draftId, from_id: cb.from.id, data: draft.data })
    const { data: admins } = await db.from('profiles').select('telegram_id').eq('role', 'admin').not('telegram_id', 'is', null)
    for (const a of admins ?? []) await tgText(a.telegram_id, `⚠️ Накладная перевозчика по заявке #${pad(d.number)} (${d.container}) не сохранилась: ${(e as Error)?.message ?? e}.\n${back.error ? 'Перевозчика попросили прислать документ заново.' : 'Перевозчику предложено нажать «Confirm» ещё раз.'}`)
    return back.error ? Promise.all([stamp(cb, '⚠️ Not saved — please send the document again'), notice('Error, not saved')])
      : call('answerCallbackQuery', { callback_query_id: cb.id, text: '⚠️ Temporary failure — not saved. Press “Yes, confirm” again in a minute.', show_alert: true })
  }
  return Promise.all([stamp(cb, `✅ Confirmed by ${by}`), notice('Saved, thank you!')])
}

// Bills of lading: "/BL" with a PDF or photos (caption, reply, or "/BL" just before). One file may hold many BLs
// (one per page). Each is matched to this carrier's shipment by container; on "Confirm" the shipment gets the file
// («Коносамент»), shipments.bl, bl_at, the tare and the transit point + date (only where still empty).
export const BL_CMD = /^\/bl(@\w+)?(?![\p{L}\p{N}_])/iu
const BL = z.object({
  rows: z.array(z.object({
    number: z.string().nullable().describe('bill of lading number (B/L No.)'),
    shipper: z.string().nullable().describe('Shipper company name, as written'),
    consignee: z.string().nullable().describe('Consignee company name only, without address'),
    vessel: z.string().nullable().describe('ocean vessel name / voyage, as written'),
    from: z.string().nullable().describe('port of loading, as written'),
    destination: z.string().nullable().describe('final destination (or port of discharge if none), as written'),
    type: z.string().nullable().describe('container type as written in marks, e.g. "40HC", "20GP"'),
    container: CONTAINER_FIELD,
    tareKg: z.number().nullable().describe('container TARE weight (TW) in kg; "3.81 Metric Ton" = 3810'),
    cargoKg: z.number().nullable().describe('cargo GROSS weight (GW) in kg, without the container tare; "26.34 Metric Ton" = 26340'),
    date: z.string().nullable().describe('place-and-date-of-issue date (or shipped on board date) as YYYY-MM-DD'),
    stop: z.enum(['', 'Амирабад', 'Бандар-Аббас', 'Поти', 'Баку', 'Циндао']).describe('port of loading if it is one of: Amirabad / Bandar Amirabad = Амирабад, Bandar Abbas = Бандар-Аббас, Poti = Поти, Baku = Баку, Qingdao = Циндао; empty otherwise'),
  })).describe('one row per bill of lading (usually one per page); empty if the file has none'),
})
type BlRow = z.infer<typeof BL>['rows'][number] & { shipmentId: string | null; owner: 'ours' | 'other' | null }

// staff = a manager / admin in the private chat: any carrier's shipment, texts in Russian.
export async function billOfLading(chatId: number, messageId: number, fromId: number, file: TgFile, staff = false) {
  const say = sayTo(chatId, messageId)
  await call('sendChatAction', { chat_id: chatId, action: 'typing' })
  let got: z.infer<typeof BL>
  try {
    got = await read([file], BL, 'These are bills of lading for shipping containers, possibly several (one per page). List every bill of lading with its fields. Do not guess: null if not on the document.')
  } catch (e) {
    console.error('bl read', e)
    if (!unreadable(e)) return say(staff ? TEMP_RU : TEMP)
    return say(staff ? '⚠️ Не получилось прочитать коносамент. Пришлите ещё раз (PDF или фото) с /BL.' : '⚠️ Could not read the bill of lading. Please send it again (PDF or photo) with /BL.')
  }
  if (!got.rows.length) return say(staff ? '⚠️ В файле нет коносамента.' : '⚠️ No bill of lading found in this file.')
  const db = createServiceClient()
  const rows = got.rows.map(r => ({ ...r, container: normContainer(r.container) ?? r.container?.toUpperCase().replace(/\s/g, '') ?? null }))
  const { data: carrier } = staff ? { data: null } : await db.from('carriers').select('id').eq('telegram_chat_id', chatId).maybeSingle()
  const { data: ships } = await db.from('shipments').select('id, container_number, carrier_id, delivery_date, is_completed')
    .in('container_number', rows.map(r => r.container).filter(Boolean) as string[]).order('created_at', { ascending: false })
  // Same as tracking: this carrier's open shipment first; another carrier's shipment is never touched.
  const pick = (c: string | null) => c ? (ships ?? []).filter(s => s.container_number === c)
    .sort((a, b) => Number(b.carrier_id === carrier?.id) - Number(a.carrier_id === carrier?.id) || Number(!b.delivery_date && !b.is_completed) - Number(!a.delivery_date && !a.is_completed))[0] : undefined
  const out: BlRow[] = rows.map(r => {
    const s = pick(r.container)
    const ours = !!s && (staff || (!!carrier && s.carrier_id === carrier.id))
    return { ...r, shipmentId: ours ? s.id : null, owner: s ? (ours ? 'ours' : 'other') : null }
  })
  const ok = out.filter(r => r.shipmentId)
  const date = (d: string | null) => d && /^\d{4}-\d\d-\d\d$/.test(d) ? d.split('-').reverse().join('.') : '—'
  // Just the containers: the details go to the shipment, the group only needs to see what was recognised.
  const text = [
    staff ? `📄 Коносамент — ${out.length} конт.` : `📄 Bill of lading — ${out.length} containers`,
    '',
    ...out.map((r, i) => `${i + 1}. 📦 ${r.container ?? '—'} · ⚖️ ${r.cargoKg ? kg(Math.round(r.cargoKg)) : '—'} · 📅 ${date(r.date)}${r.owner === 'ours' ? '' : r.owner === 'other' ? ' — another carrier, not saved' : staff ? ' — нет в базе, не сохранится' : ' — not in our system, not saved'}${r.container && !containerValid(r.container) ? (staff ? ' ⚠️ проверьте номер' : ' ⚠️ check the number') : ''}`),
  ].join('\n')
  if (!ok.length) return say(text)
  const { data: draft } = await db.from('telegram_carrier_drafts').insert({ from_id: fromId, data: { kind: 'bl', rows: out, file } }).select('id').single()
  if (!draft) return say(staff ? '⚠️ Не получилось сохранить черновик. Попробуйте ещё раз.' : '⚠️ Could not save the draft. Please try again.')
  return say(`${text}\n\n${staff ? 'Подтвердить?' : 'Confirm?'}`, { reply_markup: { inline_keyboard: [[
    { text: staff ? '✅ Да, сохранить' : '✅ Yes, confirm', callback_data: `bl:ok:${draft.id}` },
    { text: staff ? '✖ Отмена' : '✖ Cancel', callback_data: `bl:no:${draft.id}` },
  ]] } })
}

export async function blButton(cb: Cb) {
  const [, action, draftId] = cb.data.split(':')
  const dm = cb.message.chat.id > 0 // a manager in the private chat
  const notice = (text: string) => call('answerCallbackQuery', { callback_query_id: cb.id, text })
  const db = createServiceClient()
  const draft = await takeDraft(db, draftId, cb.from.id)
  if (draft === 'gone') return notice(dm ? 'Уже обработано' : 'Already handled')
  if (draft === 'other') return notice(dm ? 'Подтвердить может только отправивший документ' : 'Only the person who sent the document can confirm')
  if (action !== 'ok') return Promise.all([stamp(cb, (dm ? '✖ Отменено' : '✖ Cancelled')), notice(dm ? 'Отменено' : 'Cancelled')])

  const d = draft.data as { rows: BlRow[]; file: TgFile }
  const by = [cb.from.first_name, cb.from.last_name].filter(Boolean).join(' ')
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Almaty' }).format(new Date())
  const saved: string[] = []
  try {
    // One upload, linked from every shipment in it. ponytail: the whole file, not split per page — pdf-lib if people want single pages.
    const { bytes, mime, ext } = await download(d.file)
    const path = `bl/${Date.now()}_bl_${d.rows.find(r => r.number)?.number ?? 'BL'}.${ext}`
    const up = await db.storage.from('shipment-docs').upload(path, bytes, { contentType: mime })
    if (up.error) throw up.error
    const url = db.storage.from('shipment-docs').getPublicUrl(path).data.publicUrl
    for (const r of d.rows) {
      if (!r.shipmentId) continue
      const { data: s } = await db.from('shipments').select('photos, excel_files, tare_kg, gross_kg, weight_tons, bl_at, via, declarant_request_at').eq('id', r.shipmentId).single()
      if (!s) continue
      const tare = tareOk(r.tareKg)
      const date = r.date && /^\d{4}-\d\d-\d\d$/.test(r.date) && r.date <= today ? r.date : null
      const { error } = await db.from('shipments').update({
        bl: { number: r.number, shipper: r.shipper, consignee: r.consignee, vessel: r.vessel, from: r.from, destination: r.destination, type: r.type, tare_kg: tare, cargo_kg: r.cargoKg ? Math.round(r.cargoKg) : null, date, file: url, by, at: today },
        ...(s.bl_at ? {} : { bl_at: today }),
        ...(!s.tare_kg && tare ? { tare_kg: tare } : {}),
        // BL GW is the cargo without the container — our «Нетто».
        ...(!s.weight_tons && r.cargoKg && r.cargoKg > 0 ? { weight_tons: Math.round(r.cargoKg) / 1000 } : {}),
        // Брутто = cargo + container (the BL «Total»).
        ...(!s.gross_kg && r.cargoKg && r.cargoKg > 0 && tare ? { gross_kg: Math.round(r.cargoKg) + tare } : {}),
        // The BL is issued where the container sails from: our transit point (Amirabad). The BL date is the document,
        // so it replaces a date taken earlier from tracking.
        ...(date ? { via_date: date } : {}),
        ...(!s.via && r.stop ? { via: r.stop } : {}),
        // The card on «Таможня» opens with the BL unless the packing list already opened it (a ready declaration stays ready).
        ...(s.declarant_request_at ? {} : { declarant_request_at: new Date().toISOString() }),
        ...(mime === 'application/pdf' ? { excel_files: [...(s.excel_files ?? []), url] } : { photos: [...(s.photos ?? []), url] }),
      }).eq('id', r.shipmentId)
      if (error) console.error('bl save', r.container, error)
      else saved.push(r.shipmentId)
    }
  } catch (e) {
    console.error('bl save', e)
    // The file did not come through, no shipment was touched yet: the draft goes back and the same button works again.
    if (!(await db.from('telegram_carrier_drafts').insert({ id: draftId, from_id: cb.from.id, data: draft.data })).error)
      return call('answerCallbackQuery', { callback_query_id: cb.id, text: dm ? '⚠️ Временный сбой — не сохранено. Нажмите «Да, сохранить» ещё раз через минуту.' : '⚠️ Temporary failure — not saved. Press “Yes, confirm” again in a minute.', show_alert: true })
    return Promise.all([stamp(cb, (dm ? '⚠️ Не сохранено — пришлите документ ещё раз' : '⚠️ Not saved — please send the document again')), notice(dm ? 'Ошибка, не сохранено' : 'Error, not saved')])
  }
  await blNotify(db, saved).catch(e => console.error('bl notify', e))
  return Promise.all([stamp(cb, (dm ? `✅ Подтвердил ${by} — сохранено ${saved.length}` : `✅ Confirmed by ${by} — saved ${saved.length}`)), notice(dm ? 'Сохранено, спасибо!' : 'Saved, thank you!')])
}

// Sea leg Amirabad → Aktau and the port: about 5 days from loading on the vessel to Kazakhstan.
const BL_ETA_DAYS = 5
const ru = (d: string) => d.split('-').reverse().join('.')
export const blEta = (date: string) => new Date(Date.parse(date) + BL_ETA_DAYS * 86400000).toISOString().slice(0, 10)

// One message per /BL to every declarant and every «Авто» person with Telegram, and to their groups: what sailed, when it reaches KZ.
export function blMessages(rows: { container_number: string | null; container_size: number | null; container_type?: string | null; destination_station: string | null; destination_city: string | null; weight_tons: number | null; client: string | null; bl: { vessel: string | null; consignee: string | null; type: string | null; cargo_kg?: number | null; date: string | null; at: string } }[]) {
  const first = rows[0].bl
  const loaded = first.date ?? first.at
  const eta = blEta(loaded)
  const port = rows[0].destination_station ?? 'Актау'
  // One line: how many containers and where/when they land, e.g. «в Актау Порт ≈ 15.12».
  const arrives = `в ${port} ≈ ${ru(eta).slice(0, 5)}`
  const head = [`🚢 Коносамент на ${rows.length} конт. — ${arrives}`]
  const box = (r: (typeof rows)[number]) => {
    const w = r.bl.cargo_kg ?? (r.weight_tons ? Math.round(r.weight_tons * 1000) : null)
    return ['', `📦 ${[r.container_number ?? '—', r.bl.type ?? (r.container_size ? `${r.container_size}'` : null), r.container_type].filter(Boolean).join(' · ')}`,
      `👤 ${r.client ?? '—'}`, ...(w ? [`⚖️ ${w.toLocaleString('ru-RU')} кг`] : [])].join('\n')
  }
  return {
    declarants: [...head, ...rows.map(box)].join('\n'),
    // Truck people need only: which container, whose, where to, how heavy, when it lands.
    auto: [`🚢 На судне — ${arrives}`, ...rows.map(r => {
      const w = r.bl.cargo_kg ?? (r.weight_tons ? Math.round(r.weight_tons * 1000) : null)
      return `📦 ${[`${r.container_number ?? '—'} ${r.bl.type ?? (r.container_size ? `${r.container_size}'` : '')}${owned(r.container_type)}`.trim(), r.client && `👤 ${r.client}`, r.destination_city && `📍 ${r.destination_city}`, w && `⚖️ ${(w / 1000).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} т`].filter(Boolean).join(' · ')}`
    })].join('\n\n'),
  }
}

async function blNotify(db: SupabaseClient, ids: string[]) {
  if (!ids.length) return
  const { data } = await db.from('shipments').select('container_number, container_size, container_type, destination_station, destination_city, weight_tons, bl, clients(name)').in('id', ids)
  if (!data?.length) return
  const text = blMessages(data.map(s => ({ ...s, client: (s.clients as unknown as { name: string } | null)?.name ?? null })) as Parameters<typeof blMessages>[0])
  const { data: people } = await db.from('profiles').select('role, telegram_id').in('role', ['declarant', 'auto']).not('telegram_id', 'is', null)
  for (const p of people ?? []) await tgText(p.telegram_id, p.role === 'auto' ? text.auto : text.declarants)
  await toGroups(text.declarants, text.auto)
}

// ponytail: group ids hardcoded like the customs routes; move to env if a group changes.
const RASTAMOZHKA_CHAT = -1006035003727 // «Растаможка»
// The «Растаможка» group never sees client names.
const noClient = (t: string) => t.split('\n').filter(l => !l.startsWith('👤 ')).join('\n')
const toGroups = (customs: string, auto: string) => Promise.all([tgText(RASTAMOZHKA_CHAT, noClient(customs)), tgText(AUTO_CHAT, auto)])

// The weighbridge photo is confirmed = loading is over. The shipment's / client's manager (no manager with Telegram →
// every admin) gets the client's packing-list link to forward; every declarant is told the papers are being asked for.
async function loadingDone(db: SupabaseClient, shipmentId: string, cargoKg: number | null) {
  const { data: s } = await db.from('shipments')
    .select('container_number, container_size, container_type, origin, destination_city, gross_kg, manager_id, clients(name, manager_id)').eq('id', shipmentId).single()
  if (!s) return
  const client = s.clients as unknown as { name: string; manager_id: string | null } | null
  const ids = [s.manager_id, client?.manager_id].filter(Boolean) as string[]
  const { data: staff } = await db.from('profiles').select('id, role, telegram_id').not('telegram_id', 'is', null)
  const to = (staff ?? []).filter(p => ids.includes(p.id))
  const managers = to.length ? to : (staff ?? []).filter(p => p.role === 'admin')
  const head = [
    `⚖️ Контейнер взвешен — ${s.container_number}${s.container_size ? ` (${s.container_size}')` : ''}${owned(s.container_type)}`,
    `Клиент: ${client?.name ?? '—'}`,
    ...(s.origin || s.destination_city ? [`Маршрут: ${[s.origin, s.destination_city].filter(Boolean).join(' → ')}`] : []),
    ...(cargoKg ? [`Вес груза: ${cargoKg.toLocaleString('ru-RU')} кг`] : []),
    '',
  ]
  const url = await loadingLink(shipmentId, ids[0]).catch(e => { console.error('loading link', e); return null })
  const toManager = [...head, url
    ? `Перешлите клиенту ссылку — загрузочный лист:\n${url}`
    : 'Нужно: запросить у клиента загрузочный лист (ссылку не удалось создать — кнопка «Загрузочный лист» на сайте)'].join('\n')
  // The loading sheet is the client's paper; the invoice is ours, made from it after this weighing.
  const toDeclarant = [...head, 'Менеджер запрашивает у клиента загрузочный лист — инвойс делаем по нему'].join('\n')
  // tgText never throws and leaves a trace of a refused message (tg_failures), so a lost link is not silent.
  for (const p of managers) await tgText(p.telegram_id, toManager, { link_preview_options: { is_disabled: true } })
  for (const p of (staff ?? []).filter(p => p.role === 'declarant')) await tgText(p.telegram_id, toDeclarant)
  // The group message has no client name and looks like the daily papers digest.
  const gross = Number(s.gross_kg) || 0, n = (v: number) => v.toLocaleString('ru-RU')
  const toGroup = [
    '⚖️ Контейнер взвешен',
    '',
    `📦 ${[s.container_number, s.container_size && `${s.container_size}'`, s.container_type].filter(Boolean).join(' · ')}`,
    ...(gross && cargoKg ? [`⚖️ Брутто: ${n(gross)} кг`, `📥 Нетто: ${n(cargoKg)} кг`, `🛢 Тара: ${n(gross - cargoKg)} кг`] : cargoKg ? [`📥 Нетто: ${n(cargoKg)} кг`] : []),
    ...(s.origin || s.destination_city ? [`🚢 ${[s.origin, s.destination_city].filter(Boolean).join(' → ')}`] : []),
    '❌ Загрузочный лист',
    '❌ Инвойс',
    ...(url ? [`🔗 Для клиента: ${url}`] : []),
  ].join('\n')
  await tgText(RASTAMOZHKA_CHAT, toGroup, { link_preview_options: { is_disabled: true } })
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
  const say = sayTo(chatId, replyTo)
  await call('sendChatAction', { chat_id: chatId, action: 'typing' })
  let t: z.infer<typeof PARSE>
  try {
    t = await read([file], PARSE, `This should be a weighbridge ticket or waybill for a shipping container. Read the fields. Do not guess: null if not found.\nText sent with the photo:\n${context.slice(0, 2000) || '—'}`)
  } catch (e) {
    console.error('ticket parse', e)
    return say(!unreadable(e) ? (en ? TEMP : TEMP_RU) : en ? '⚠️ Could not read the photo. Please send it again.' : '⚠️ Не получилось прочитать снимок. Пришлите ещё раз.')
  }
  const container = normContainer(t.container)
  const db = createServiceClient()
  // Size and presence in the system from our own records first.
  const [{ data: req }, { data: ship }] = container
    ? await Promise.all([
        db.from('cargo_requests').select('request_number, container_size').eq('container_number', container).order('created_at', { ascending: false }).limit(1).maybeSingle(),
        db.from('shipments').select('container_size, tare_kg').eq('container_number', container).order('created_at', { ascending: false }).limit(1).maybeSingle(),
      ])
    : [{ data: null }, { data: null }]
  const size = (ship?.container_size ?? req?.container_size ?? (t.size === 20 || t.size === 40 ? t.size : null)) as number | null
  const n = (v: number) => `${v.toLocaleString(en ? 'en-US' : 'ru-RU')} ${en ? 'kg' : 'кг'}`
  const gross = t.grossKg && t.grossKg > 0 ? Math.round(t.grossKg) : null
  const tare = (ship?.tare_kg as number | null) ?? null
  const weight = (s: number) => [
    `➖ ${tare ? (en ? 'Container tare (on the door)' : 'Тара контейнера (с двери)') : en ? `Container tare ${s} ft` : `Тара контейнера ${s} ft`}: ${n(tare || TARE[s])}`,
    `📦 ${en ? 'Net (cargo)' : 'Нетто (груз)'}: ${n(cargoWeight(gross!, s, tare))}`,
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
         ...(size || tare ? weight(size ?? 40) : [en ? 'Size unknown — both options:' : 'Размер не указан — оба варианта:', ...weight(20), ...weight(40)])]
      : [en ? '⚖️ Weight: — (not found)' : '⚖️ Вес: — (не найден)']),
    ...(container && !req && !ship ? ['', en ? `⚠️ Container ${container} is not in the system — no request or shipment.` : `⚠️ Контейнера ${container} нет в базе — ни заявки, ни перевозки.`] : []),
    ...(req ? ['', en ? `🔗 Request #${pad(req.request_number)}` : `🔗 Заявка #${pad(req.request_number)}`] : []),
  ].join('\n'))
}

// Tracking from a carrier group: a status table as a photo, PDF or Excel, or plain text. Read automatically.
// Strict by chat: a container's status is saved only if its shipment belongs to the carrier this group is linked to
// (container number + carrier + the carrier's Telegram chat must all match). A saved status also fills the shipment's
// date for that point of the route (trackPatch).
// One format for every carrier, whatever language or layout they send: «Place [→ Next] · event · dd.mm.yyyy · note», in English
// in the bot's reply; the site gets the same in Russian from a fixed template, without the free note (trackRu).
const EVENTS = ['waiting', 'loading', 'unloaded', 'departed', 'in transit', 'arrived', 'in port', 'at border', 'customs', 'delivered'] as const
// Tracking milestone → the shipment's date it fills.
const MILESTONES = ['none', 'departed_origin', 'at_port', 'at_transit', 'at_kz_border', 'kz_customs'] as const
const FIELD = { departed_origin: ['departure_date', 'Departure'], at_port: ['export_date', 'Port'], at_transit: ['via_date', 'Transit'], at_kz_border: ['arrival_date', 'KZ border'], kz_customs: ['customs_date', 'Customs'] } as const
type DateField = (typeof FIELD)[keyof typeof FIELD][0]
// Places a shipment can name as its port / transit point, as they are written in shipments (lib/places).
const STOPS = ['', 'Бандар-Аббас', 'Поти', 'Циндао', 'Амирабад', 'Баку', 'Сарахс', 'Хоргос'] as const
// The shipment follows its tracking: the milestone's date — and for a port / transit point its name — is filled if still
// empty. Never overwrites what someone typed, never a future or malformed date, never «delivered» (people close shipments).
// The client gets no WhatsApp for these dates: the DB trigger skips an update that moves tracking_at.
export function trackPatch(r: Pick<TrackRow, 'milestone' | 'date' | 'stop'>, s: Partial<Record<DateField | 'port' | 'via', string | null>>, today: string): { patch: Record<string, string>; label: string } | null {
  const f = r.milestone && r.milestone !== 'none' ? FIELD[r.milestone] : null
  if (!f) return null
  // No date in the row: the day the carrier sent the tracking is the day it happened. A future date is an ETA — skipped.
  const day = r.date && /^\d{4}-\d\d-\d\d$/.test(r.date) ? r.date : today
  const date = day <= today && !s[f[0]] ? day : null
  const pf = r.milestone === 'at_port' ? 'port' : r.milestone === 'at_transit' ? 'via' : null
  const place = pf && r.stop && !s[pf] ? r.stop : null
  if (!date && !place) return null
  return { patch: { ...(date ? { [f[0]]: date } : {}), ...(place ? { [pf!]: place } : {}) }, label: [f[1], place, date?.split('-').reverse().join('.')].filter(Boolean).join(' ') }
}
const TRACK = z.object({
  rows: z.array(z.object({
    container: z.string().describe('container number, 4 letters + 7 digits'),
    place: z.string().describe('where the container is now (or the place it last left, if it is moving): city / port / station only, in English, standard spelling — "Bandar Abbas", "Amirabad", "Qingdao", "Khorgos". Empty if not stated. Never the destination: "loading on vessel Sania, soon in Aktau" is not in Aktau yet — place empty, to = Aktau'),
    place_ru: z.string().describe('the same place in Russian: Бандар-Аббас, Амирабад, Циндао, Хоргос, Сарахс, Актау, Алтынколь, Дубай… Empty if place is empty'),
    to: z.string().describe('where it is heading on the current leg, same style; empty if not stated'),
    to_ru: z.string().describe('the same next place in Russian; empty if to is empty'),
    event: z.enum(EVENTS).describe('the latest thing that happened to this container; waiting = standing and waiting for a train, truck or vessel ("awaiting rail plan"); loading = being loaded onto it, or loaded and not left yet'),
    by: z.enum(['', 'vessel', 'train', 'truck']).describe('what it is waiting for, being loaded onto or moving by; empty if not stated'),
    by_name: z.string().describe('only the vessel name or the train number, e.g. "Sania", "187"; empty if not stated'),
    date: z.string().describe('date of that latest event as YYYY-MM-DD; empty if not stated'),
    note: z.string().describe('only facts not already in the other fields, at most 8 words, dates as dd.mm: vessel / train number, ETA, next step — e.g. "train 187 to Khorgos, 02.12". No commentary, no original text, no remarks about how you read it. Empty if none'),
    before_kz: z.boolean().describe('true only if the container is now at the last point before entering Kazakhstan or on the final leg into it: Chinese side of the border (Khorgos China, Alashankou) heading to Altynkol / Dostyk; Amirabad, Baku, Turkmenbashi, Alat heading by sea to Aktau / Kuryk; Serakhs / Turkmen border heading to Bolashak / Temir-Baba; Russian side heading into KZ. False if still further away or already in Kazakhstan'),
    milestone: z.enum(MILESTONES).describe('which point of OUR route that latest event is, only if the row says so plainly: departed_origin = left the loading city / origin terminal; at_port = arrived at (or sailed from) the transshipment sea port — Bandar Abbas, Poti, Qingdao; at_transit = at an intermediate point on the way to Kazakhstan — Amirabad, Baku, Serakhs, Khorgos China side; at_kz_border = arrived in Kazakhstan at the border crossing / port — Aktau, Kuryk, Altynkol, Dostyk, Bolashak, Saryagash; kz_customs = in customs clearance in Kazakhstan. none = anything else or unsure'),
    stop: z.enum(STOPS).describe('for milestone at_port / at_transit only: that place, if it is one of these — Bandar Abbas = Бандар-Аббас, Poti = Поти, Qingdao = Циндао, Amirabad = Амирабад, Baku = Баку, Serakhs = Сарахс, Khorgos = Хоргос. Empty otherwise'),
  })).describe('one row per container; empty if this is not a container tracking / status list'),
})
export const trackStatus = (r: { place: string; to: string; event: string; date: string; note: string; by?: string; by_name?: string }) =>
  [[r.place.trim(), r.to.trim()].filter(Boolean).join(' → '), r.event, /^\d{4}-\d\d-\d\d$/.test(r.date) ? r.date.split('-').reverse().join('.') : '', [r.by, r.by_name?.trim()].filter(Boolean).join(' '), r.note.trim()].filter(Boolean).join(' · ')
// The site's status, always the same: «Где → куда · что с ним · дата»: «Амирабад → Актау · Грузится на судно Sania».
const RU_EVENT: Record<(typeof EVENTS)[number], [string, 'acc' | 'ins' | null]> = {
  waiting: ['Ждёт', 'acc'], loading: ['Грузится', 'acc'], departed: ['Выехал', 'ins'], 'in transit': ['В пути', 'ins'],
  unloaded: ['Выгружен', null], arrived: ['Прибыл', null], 'in port': ['В порту', null], 'at border': ['На границе', null], customs: ['На таможне', null], delivered: ['Доставлен', null],
}
const RU_BY = { vessel: { acc: 'судно', ins: 'на судне' }, train: { acc: 'поезд', ins: 'поездом' }, truck: { acc: 'машину', ins: 'машиной' } }
export function trackRu(r: { place_ru: string; to_ru: string; event: (typeof EVENTS)[number]; by: '' | keyof typeof RU_BY; by_name: string; date: string }) {
  const [word, form] = RU_EVENT[r.event]
  const by = form && r.by ? [r.event === 'loading' && 'на', RU_BY[r.by][form], r.by_name.trim()].filter(Boolean).join(' ') : r.event === 'waiting' ? 'отправки' : ''
  const [place, to] = [r.place_ru.trim(), r.to_ru.trim()]
  const route = [place, to && to !== place && `→ ${to}`].filter(Boolean).join(' ')
  return [route, [word, by].filter(Boolean).join(' '), /^\d{4}-\d\d-\d\d$/.test(r.date) && r.date.split('-').reverse().join('.')].filter(Boolean).join(' · ')
}
export type TrackRow = { container: string; status: string; ru?: string; before_kz?: boolean; milestone?: (typeof MILESTONES)[number]; date?: string; stop?: string }

export const containersIn = (text: string) =>
  [...new Set([...text.toUpperCase().matchAll(new RegExp(CONTAINER, 'g'))].map(c => c[1] + c[2] + c[3]))]

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
export const isXlsx = (f?: TgFile) => !!f && (f.mime_type === XLSX || /\.xlsx$/i.test(f.file_name ?? ''))

// ponytail: minimal .xlsx reader (zip central directory → sheet XML → tab-separated cell text). No dates/formulas;
// a spreadsheet library if more than tracking tables ever needs reading. Old binary .xls is not supported.
export function xlsxText(bytes: Uint8Array) {
  const b = Buffer.from(bytes)
  const end = b.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]))
  if (end < 0) throw new Error('not a zip')
  const files: [string, string][] = []
  for (let i = 0, p = b.readUInt32LE(end + 16); i < b.readUInt16LE(end + 10); i++) {
    const [method, size, nameLen, off] = [b.readUInt16LE(p + 10), b.readUInt32LE(p + 20), b.readUInt16LE(p + 28), b.readUInt32LE(p + 42)]
    const name = b.toString('utf8', p + 46, p + 46 + nameLen)
    if (/sharedStrings\.xml$|worksheets\/sheet\d+\.xml$/.test(name)) {
      const start = off + 30 + b.readUInt16LE(off + 26) + b.readUInt16LE(off + 28)
      const raw = b.subarray(start, start + size)
      files.push([name, (method ? inflateRawSync(raw) : raw).toString('utf8')])
    }
    p += 46 + nameLen + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32)
  }
  const un = (x: string) => x.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
  const texts = (xml: string) => [...xml.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(t => un(t[1])).join('')
  const strings = [...(files.find(([n]) => n.endsWith('sharedStrings.xml'))?.[1] ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => texts(m[1]))
  return files.filter(([n]) => n.includes('worksheets/')).sort().map(([, xml]) =>
    [...xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map(r =>
      [...r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map(([, attr, body = '']) => {
        const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? ''
        return /t="s"/.test(attr) ? strings[Number(v)] ?? '' : /t="inlineStr"/.test(attr) ? texts(body) : un(v)
      }).join('\t')).join('\n')).join('\n\n')
}

// A long list (text or spreadsheet) is read in parts of `per` containers, so nothing is cut and no part is too long
// for the model to finish. Every part starts with the list's opening lines (its title and date) and the heading of
// the section it continues («✅ Arrived (18)»); lines glued under a container stay with it.
export function trackingParts(text: string, per = 15): string[] {
  if (containersIn(text).length <= per) return [text]
  const parts: string[] = []
  let cur: string[] = [], n = 0, cut = 0, head: string[] | null = null, title: string[] = []
  for (const l of text.split('\n')) {
    const c = containersIn(l).length
    if (!c) {
      cur.push(l)
      // Right under a container, no blank line between: its own line (seal, weight, note).
      if (n && l.trim() && cut === cur.length - 1) cut = cur.length
      continue
    }
    const above = cur.slice(cut) // what stands between the previous container and this one
    if (!head) head = title = above.join('\n').slice(-800).split('\n')
    else if (above.some(x => x.trim())) title = above
    if (n && n + c > per) {
      parts.push(cur.slice(0, cut).join('\n'))
      cur = title === head ? [...head] : [...head, ...title]
      n = 0
    }
    cur.push(l); n += c; cut = cur.length
  }
  parts.push(cur.join('\n'))
  return parts
}

export async function readTracking(text: string, file?: TgFile): Promise<TrackRow[]> {
  const got = file ? await download(file) : null
  const sheet = got && isXlsx(file) ? xlsxText(got.bytes) : ''
  const media = got && !sheet ? got : null
  const one = async (body: string) => (await generateText({
    model: openrouter.chat(VISION_MODEL), // a small model guessed at tables without headers (called a train a vessel)
    output: Output.object({ schema: TRACK }),
    messages: [{ role: 'user', content: [
      ...(media ? [media.mime === 'application/pdf' ? { type: 'file' as const, data: media.bytes, mediaType: media.mime } : { type: 'image' as const, image: media.bytes }] : []),
      { type: 'text', text: `Is this a tracking / status update for shipping containers (container number → where it is now / what happened)? If yes, list every container. Read every column of its row, in any language, and translate to English. Today is ${new Date().toISOString().slice(0, 10)}: a date written without a year is the latest such date that is not in the future. Keep the legs apart: a ship's sailing / port-arrival dates are the sea leg, a train is the rail leg — never give one leg's date to the other. A value with no label goes to note as written, without a guessed meaning. If it is anything else (a cargo photo, a weighbridge ticket, another document, ordinary chat), return no rows. Do not guess.\n${body}` },
    ] }],
  })).output as z.infer<typeof TRACK>
  // With a photo / PDF the text is only its caption. ponytail: all parts at once; a queue if a 300-row sheet ever hits the model's rate limit.
  const outs = await Promise.all((media ? [text] : trackingParts(sheet ? `${text}\n${sheet}` : text)).map(one))
  const seen = new Set<string>()
  return outs.flatMap(o => o.rows)
    .map(r => ({ container: normContainer(r.container) ?? r.container.toUpperCase().replace(/\s/g, ''), status: trackStatus(r), ru: trackRu(r), before_kz: r.before_kz, milestone: r.milestone, date: r.date, stop: r.stop }))
    .filter(r => !seen.has(r.container) && seen.add(r.container))
}

// owner: 'ours' = shipment of this group's carrier (status saved), 'other' = another carrier's shipment, absent = not in the system.
// filled: container → what this tracking set in the shipment («Port Бандар-Аббас 02.12.2026»).
// ru = staff in the private chat: Russian texts.
const RU_FIELD: Record<string, string> = { Departure: 'Отправка', Port: 'Порт', Transit: 'Транзит', 'KZ border': 'Граница КЗ', Customs: 'Таможня' }
// named = container numbers typed in the message itself: one that did not come back from the reading is said out loud,
// and the «N of M» in the first line counts it.
export function trackingText(rows: TrackRow[], owner: Map<string, 'ours' | 'other'>, saved: boolean, filled = new Map<string, string>(), ru = false, named: string[] = []) {
  const ok = rows.filter(r => owner.get(r.container) === 'ours')
  const missed = named.filter(c => !rows.some(r => r.container === c)), total = rows.length + missed.length
  const list = (title: string, items: TrackRow[]) => (items.length ? ['', `${title} (${items.length}):`, ...items.map(r => `${r.container} — ${(ru && r.ru) || r.status}`)] : [])
  const upd = (l: string) => ru ? `записано в перевозку: ${l.replace(/^(Departure|Port|Transit|KZ border|Customs)/, w => RU_FIELD[w])}` : `shipment updated: ${l}`
  return [
    saved ? (ru ? `✅ Трекинг обновлён — ${ok.length} из ${total} конт.` : `✅ Tracking updated — ${ok.length} of ${total} containers`) : `📍 Tracking — ${rows.length} containers (not saved: this group is not linked to a carrier)`,
    '', ...(saved ? ok : rows).map(r => `${r.container} — ${(ru && r.ru) || r.status}${filled.has(r.container) ? `\n   ↳ ${upd(filled.get(r.container)!)}` : ''}`),
    ...(saved ? [
      ...list('⛔ Another carrier’s shipment — not updated', rows.filter(r => owner.get(r.container) === 'other')),
      ...list(ru ? '⚠️ Проверьте номер — не обновлено' : '⚠️ Check the number — not updated', rows.filter(r => !owner.has(r.container) && !containerValid(r.container))),
      ...list(ru ? '❓ Нет в базе — не обновлено' : '❓ Not in our system — not updated', rows.filter(r => !owner.has(r.container) && containerValid(r.container))),
    ] : []),
    ...(missed.length ? ['', ru
      ? `⚠️ В сообщении ${named.length} номеров контейнеров, прочитано ${named.length - missed.length}. Не прочитаны — не обновлены (${missed.length}):`
      : `⚠️ ${named.length} container numbers in the message, ${named.length - missed.length} read. Not read — not updated (${missed.length}):`, missed.join(', ')] : []),
  ].join('\n')
}

// force = the message asked for it («tracking», «статусы»…): then the bot also answers when it found nothing.
// staff = a manager / admin in the private chat (carrier with no group): any carrier's shipment, texts in Russian.
export async function tracking(chatId: number, replyTo: number, text: string, file: TgFile | undefined, force: boolean, staff = false) {
  const say = sayTo(chatId, replyTo)
  let rows: TrackRow[]
  try { rows = await readTracking(text, file) } catch (e) {
    console.error('tracking read', e)
    // A file that did not come through is said out loud even without the command word: silence here lost whole tracking lists.
    if (!unreadable(e)) return say(staff ? '⚠️ Временный сбой — трекинг не прочитан, ничего не записано. Пришлите ещё раз через минуту.' : '⚠️ Temporary failure on our side — this message was not read, nothing saved. If it is a tracking list, please send it again in a minute.')
    return force ? say(staff ? '⚠️ Не удалось прочитать трекинг. Пришлите фото, PDF, .xlsx или текст.' : '⚠️ Could not read the tracking. Please send it as a photo, PDF, .xlsx or text.') : undefined
  }
  // ponytail: without the command word one container is ordinary chat, not a tracking list.
  if (rows.length < (force ? 1 : 2)) return force ? say(staff ? '⚠️ Статусов контейнеров не нашёл.' : '⚠️ No container statuses found in this message.') : undefined
  const db = createServiceClient()
  const { data: carrier } = staff ? { data: null } : await db.from('carriers').select('id').eq('telegram_chat_id', chatId).maybeSingle()
  const { data: ships } = await db.from('shipments').select('id, container_number, carrier_id, delivery_date, is_completed, departure_date, export_date, via_date, arrival_date, customs_date, port, via, pre_border_at, bl_at')
    .in('container_number', rows.map(r => r.container)).order('created_at', { ascending: false })
  const pick = new Map<string, NonNullable<typeof ships>[number]>()
  // The same number can sit on several shipments: this carrier's own one first, then one still on the way.
  for (const ours of [true, false]) for (const open of [true, false]) for (const s of ships ?? []) {
    if (!pick.has(s.container_number) && (!ours || staff || s.carrier_id === carrier?.id) && (!open || (!s.delivery_date && !s.is_completed))) pick.set(s.container_number, s)
  }
  const owner = new Map<string, 'ours' | 'other'>()
  const filled = new Map<string, string>()
  const now = new Date().toISOString()
  const near: Near[] = []
  for (const r of rows) {
    const s = pick.get(r.container)
    if (!s) continue
    const ours = staff || (!!carrier && s.carrier_id === carrier.id)
    if (ours) {
      const p = trackPatch(r, s, now.slice(0, 10))
      const { error } = await db.from('shipments').update({ tracking_status: r.ru ?? r.status, tracking_at: now, ...p?.patch }).eq('id', s.id)
      if (error) { console.error('tracking save', error); continue }
      if (p) filled.set(r.container, p.label)
      // «Скоро на границе» only 7 days after the BL: earlier tracking does not mark the container near the border.
      if (r.before_kz && !s.pre_border_at && !s.arrival_date && soonDue(s.bl_at)) {
        const n = await preBorder(db, s.id, r.stop || r.status).catch(e => { console.error('pre-border', e); return null })
        if (n) near.push(n)
      }
    }
    owner.set(r.container, ours ? 'ours' : 'other')
  }
  if (near.length) await nearKz(db, near).catch(e => console.error('near kz', e))
  return say(trackingText(rows, owner, staff || !!carrier, filled, staff, containersIn(text)))
}

// The container is one point away from Kazakhstan: the client's manager gets tasks (truck after customs, client's
// bank details, payment), once per shipment. The Telegram message goes out once per tracking, see nearKz.
type Near = { container: string; size: number | null; client: string | null; station: string | null; city: string | null; now: string }
async function preBorder(db: SupabaseClient, shipmentId: string, now: string): Promise<Near | null> {
  const { data: s } = await db.from('shipments').update({ pre_border_at: new Date().toISOString() })
    .eq('id', shipmentId).is('pre_border_at', null)
    .select('container_number, container_size, destination_station, destination_city, clients(name, manager_id)').maybeSingle()
  if (!s) return null // someone else's tracking got here first
  const client = s.clients as unknown as { name: string; manager_id: string | null } | null
  const owner = client?.manager_id ?? (await db.from('profiles').select('id').eq('role', 'admin').limit(1).maybeSingle()).data?.id
  if (owner) await db.from('tasks').insert(['Подготовить машину к выходу с таможни', 'Запросить реквизиты у клиента', 'Напомнить клиенту об оплате'].map(title => ({
    title: `${title} — ${s.container_number}`, description: `Подходит к КЗ: ${now}`, priority: 'high',
    assigned_to: owner, created_by: owner, shipment_id: shipmentId,
  })))
  return { container: s.container_number, size: s.container_size, client: client?.name ?? null, station: s.destination_station, city: s.destination_city, now }
}

// Days from the last point before KZ to the KZ border: sea from the Caspian ports, 2 from the Chinese border.
// ponytail: other crossings (Serakhs, Russia) unknown — no estimate until someone gives the days.
export const daysToKz = (now: string) =>
  /amirabad|амирабад|baku|баку|turkmenbashi|туркменбаш|alat|алят/i.test(now) ? BL_ETA_DAYS
    : /khorgos|хоргос|alashankou|алашанькоу/i.test(now) ? 2 : null
const inDays = (n: number, place: string) => `≈ через ${n} дн. в ${place} (${ru(new Date(Date.now() + n * 86400000).toISOString().slice(0, 10)).slice(0, 5)})`

export const nearKzText = (rows: Near[], client = true) => [
  '🚛 В пути, подходят к КЗ',
  ...rows.map(r => {
    const d = daysToKz(r.now)
    return `📦 ${[`${r.container}${r.size ? ` ${r.size}'` : ''}`, client && r.client && `👤 ${r.client}`, r.city && `📍 ${r.city}`,
      d && `🇰🇿 ${inDays(d, r.station ?? 'КЗ')}`].filter(Boolean).join(' · ')}`
  }),
].join('\n')

// One message for the whole tracking to every admin / manager with Telegram, and to the «Растаможка» and «Авто перевозка» groups.
async function nearKz(db: SupabaseClient, rows: Near[]) {
  const { data: staff } = await db.from('profiles').select('telegram_id').in('role', ['admin', 'manager']).not('telegram_id', 'is', null)
  for (const p of staff ?? []) await tgText(p.telegram_id, nearKzText(rows))
  await toGroups(nearKzText(rows, false), nearKzText(rows))
}

// «/list» in a carrier group: its last 10 requests, each with how far it got — from «waiting for Accepted» to delivered.
type ListRow = { request_number: number; container_size: number | null; loading_date: string | null; container_number: string | null; carrier_accepted_at: string | null; carrier_provided_at: string | null
  sender_name?: string | null; sender?: { name: string } | null; station?: string | null
  shipments: { container_number: string | null; weight_tons: number | null; bl_at: string | null; departure_date: string | null; arrival_date: string | null; delivery_date: string | null; is_completed: boolean | null } | null }
const dm = (d: string) => d.slice(8, 10) + '.' + d.slice(5, 7)
export function requestListText(rows: ListRow[]) {
  if (!rows.length) return '📋 No requests in this group yet.'
  const stage = (r: ListRow) => {
    const s = r.shipments
    if (s?.delivery_date || s?.is_completed) return '🏁 Delivered'
    if (s?.arrival_date) return `🇰🇿 At KZ border · ${dm(s.arrival_date)}`
    if (s?.departure_date) return `🚂 Departed · ${dm(s.departure_date)}`
    if (s?.bl_at) return '🚢 BL received'
    if (s?.weight_tons) return `⚖️ Loaded · ${Math.round(s.weight_tons * 1000).toLocaleString('en-US')} kg`
    if (r.carrier_provided_at) return '📦 Container provided — waiting for weight'
    if (r.carrier_accepted_at) return '✅ Accepted — container not provided yet'
    return '⏳ Waiting for “Accepted”'
  }
  return [`📋 Last ${rows.length} requests`, ...rows.flatMap(r => {
    const box = r.shipments?.container_number ?? r.container_number
    const sender = r.sender_name ?? r.sender?.name
    return ['', `#${r.request_number.toString().padStart(4, '0')} · ${r.container_size === 20 ? '20DC' : r.container_size === 45 ? '45HQ' : '40HQ'}${r.loading_date ? ` · 📅 ${dm(r.loading_date)}` : ''}${box ? ` · ${box}` : ''}`,
      ...(sender || r.station ? [[sender && `👤 ${sender}`, r.station && `🛃 ${r.station}`].filter(Boolean).join(' · ')] : []), stage(r)]
  })].join('\n')
}

export async function requestList(chatId: number, replyTo: number) {
  const { data } = await createServiceClient().from('cargo_requests')
    .select('request_number, container_size, loading_date, container_number, carrier_accepted_at, carrier_provided_at, sender_name, station, sender:senders(name), shipments(container_number, weight_tons, bl_at, departure_date, arrival_date, delivery_date, is_completed)')
    .eq('carrier_chat_id', chatId).not('carrier_message_id', 'is', null).order('created_at', { ascending: false }).limit(10)
  await sayTo(chatId, replyTo)(requestListText((data ?? []) as unknown as ListRow[]))
}
