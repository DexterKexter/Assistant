import { createHmac, timingSafeEqual } from 'node:crypto'
import { createServiceClient } from './crm'

export const BOT_USERNAME = 'sti_log_bot'

// Category of a bot message = its first line without emoji, numbers and container numbers:
// «📋 Нет документов — 18» → «Нет документов», «📦 TCNU1234567 · выпущен» → «выпущен».
export const tgKind = (text: string) =>
  (text.trim().split('\n')[0] ?? '').replace(/\b[A-Z]{4}\d{7}\b/g, '').split(' — ')[0]
    .replace(/[^\p{L}\s«»/-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Без заголовка'

type Sent = { message_id?: number; chat?: { id: number; title?: string; type?: string; first_name?: string }; text?: string; caption?: string }

// Journal of everything the bot says (tg_sent): which chat, which message, what category, the text — so a message can
// be found and deleted later. Edits rewrite the row, deletions mark it. Best effort: a journal failure never blocks a send.
async function journal(method: string, res: Response, body?: { chat_id?: unknown; message_id?: unknown; message_ids?: unknown }, kind?: string) {
  if (!res.ok || !/^(send|edit|forward|delete)/.test(method)) return
  try {
    const db = createServiceClient()
    if (method.startsWith('delete')) {
      const ids = [body?.message_ids ?? body?.message_id].flat().filter(Boolean)
      if (ids.length) await db.from('tg_sent').update({ deleted_at: new Date().toISOString() }).eq('chat_id', body?.chat_id).in('message_id', ids)
      return
    }
    const result = ((await res.clone().json()) as { result?: Sent | Sent[] }).result
    const rows = [result].flat().filter((m): m is Sent => !!m?.message_id && !!m.chat).map(m => {
      const text = m.text ?? m.caption ?? ''
      const row = { chat_id: m.chat!.id, message_id: m.message_id, chat_title: m.chat!.title ?? m.chat!.first_name ?? null, chat_type: m.chat!.type ?? null, text: text.slice(0, 4096) }
      // An edit keeps the category and the time of the first send.
      return method.startsWith('edit') ? { ...row, edited_at: new Date().toISOString() } : { ...row, method, kind: kind ?? tgKind(text) }
    })
    if (rows.length) await db.from('tg_sent').upsert(rows, { onConflict: 'chat_id,message_id' })
  } catch (e) { console.error('tg journal', method, e) }
}

// `kind` overrides the category taken from the first line (the later parts of a long digest have no title).
export async function tg(method: string, body: object, kind?: string) {
  const res = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  await journal(method, res, body, kind)
  return res
}

// Same, with files attached.
export async function tgForm(method: string, form: FormData) {
  const res = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${method}`, { method: 'POST', body: form })
  await journal(method, res)
  return res
}

// Telegram caps a message at 4096 chars. A longer text is cut into several messages at line breaks only — at a blank
// line when there is one in the second half, so a container's block stays whole.
export function tgParts(text: string, max = 4000): string[] {
  const parts: string[] = []
  let rest = text
  while (rest.length > max) {
    const head = rest.slice(0, max)
    let cut = head.lastIndexOf('\n\n')
    if (cut < max / 2) cut = head.lastIndexOf('\n')
    if (cut <= 0) cut = max // one endless line: nothing better than a hard cut
    parts.push(rest.slice(0, cut).trimEnd())
    rest = rest.slice(cut).replace(/^\n+/, '')
  }
  if (rest) parts.push(rest)
  return parts
}

// A failed send must leave a trace: server logs live a day, so it also goes to tg_failures (best effort).
export async function tgFail(method: string, chatId: unknown, error: string, text?: string) {
  console.error('tg failed', method, chatId, error)
  try {
    await createServiceClient().from('tg_failures').insert({ method, chat_id: typeof chatId === 'number' ? chatId : null, error: error.slice(0, 500), text: text?.slice(0, 1000) ?? null })
  } catch { /* no service key (tests) */ }
}

// A Bot API call that never throws and says whether Telegram accepted it. One more try after a network error,
// 429 or 5xx; a final failure is recorded by tgFail.
export async function tgCall(method: string, body: { chat_id?: unknown; text?: string; [k: string]: unknown }, kind?: string): Promise<{ ok: boolean; error?: string; result?: unknown }> {
  let error = '', wait = 1.5
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await new Promise(r => setTimeout(r, wait * 1000))
    try {
      const res = await tg(method, body, kind)
      const json = (await res.json().catch(() => null)) as { result?: unknown; description?: string; parameters?: { retry_after?: number } } | null
      if (res.ok) return { ok: true, result: json?.result }
      error = `${res.status} ${json?.description ?? ''}`.trim()
      if (res.status !== 429 && res.status < 500) break // a refusal: asking again changes nothing
      wait = Math.min(json?.parameters?.retry_after ?? wait, 5)
    } catch (e) { error = (e as Error).message }
  }
  await tgFail(method, body.chat_id, error, body.text)
  return { ok: false, error }
}

// Plain text of any length, in parts. ok only if every part went out; message_ids are the parts sent.
export async function tgText(chatId: number, text: string, extra: object = {}) {
  const message_ids: number[] = []
  for (const part of tgParts(text)) {
    const res = await tgCall('sendMessage', { chat_id: chatId, text: part, ...extra }, tgKind(text))
    if (!res.ok) return { ok: false, error: res.error, message_ids }
    message_ids.push((res.result as { message_id: number }).message_id)
  }
  return { ok: true, message_ids }
}

// A daily digest claims its day before sending, so parallel calls send once, and gives the day back when Telegram
// took nothing: the next cron call then tries again.
export const claimDay = async (kind: string, day: string) => !(await createServiceClient().from('tg_daily_sent').insert({ kind, day })).error
export const releaseDay = async (kind: string, day: string) => { await createServiceClient().from('tg_daily_sent').delete().eq('kind', kind).eq('day', day) }

// HTML message (only <b> is used); `editId` rewrites an existing message instead of sending a new one.
// If Telegram rejects the markup, the same text goes out plain rather than not at all. false = it did not go out.
export async function tgHtml(chatId: number, html: string, editId?: number) {
  const method = editId ? 'editMessageText' : 'sendMessage'
  const res = await tg(method, { chat_id: chatId, message_id: editId, text: html, parse_mode: 'HTML' }).catch(() => null)
  if (res?.ok) return true
  const plain = html.replace(/<\/?b>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  return (await tgCall(method, { chat_id: chatId, message_id: editId, text: plain })).ok
}

export async function tgSendFile(chatId: number, name: string, bytes: Uint8Array, caption?: string) {
  const form = new FormData()
  form.set('chat_id', String(chatId))
  form.set('document', new Blob([bytes as BlobPart]), name)
  if (caption) form.set('caption', caption)
  return tgForm('sendDocument', form)
}

// Account-link token for t.me/<bot>?start=<token>: user id + expiry, signed, so no table is needed.
// 20 bytes payload -> 27 base64url chars, + 22 chars of HMAC = 49 (Telegram allows 64).
const sign = (payload: string) =>
  createHmac('sha256', process.env.TELEGRAM_WEBHOOK_SECRET!).update(payload).digest('base64url').slice(0, 22)

export function linkToken(userId: string, ttlSeconds = 600) {
  const expires = Math.floor(Date.now() / 1000 + ttlSeconds).toString(16).padStart(8, '0')
  const payload = Buffer.from(userId.replace(/-/g, '') + expires, 'hex').toString('base64url')
  return payload + sign(payload)
}

export function userIdFromLinkToken(token: string): string | null {
  const payload = token.slice(0, 27)
  const given = Buffer.from(token.slice(27))
  const expected = Buffer.from(sign(payload))
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
  const hex = Buffer.from(payload, 'base64url').toString('hex')
  if (parseInt(hex.slice(32), 16) < Date.now() / 1000) return null
  return hex.slice(0, 32).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
}
