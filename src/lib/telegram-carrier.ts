import { generateText, Output } from 'ai'
import { z } from 'zod'
import { openrouter } from '@/lib/agent-tools'
import { createServiceClient } from '@/lib/crm'
import { tg } from '@/lib/telegram'

// Carrier group command: "request 0022 container provided [MSKU1234567]".
// The number comes typed, or on a photo (caption = the command, or the photo replies to the command).
// Nothing is saved until the same person presses "Yes, confirm".

// Reading one number off a photo: the small model is enough; the check digit and the confirm button catch misreads.
const MODEL = 'anthropic/claude-haiku-5.5'
// "request 0022" or "#0022" anywhere, or the bare number at the very start ("0022 MSKU1234567"),
// so digits of a container number are never taken for the request number.
const REQUEST = /(?:request\s*#?\s*|#\s*|^\s*)(\d{1,6})(?!\d)/i
const CONTAINER = /\b([A-Z]{4})\s?(\d{6})\s?(\d)\b/

export function parseProvided(text: string) {
  const m = text.match(REQUEST)
  if (!m) return null
  const c = text.toUpperCase().match(CONTAINER)
  return { number: Number(m[1]), container: c ? c[1] + c[2] + c[3] : null, said: /provided/i.test(text) }
}

// "provided" is optional: a request number plus a container number or a photo is enough.
// A bare "request 0022 …" question without either is ordinary chat, not a command.
export const isProvided = (text: string, photo: boolean) => {
  const p = parseProvided(text)
  return !!p && (!!p.container || p.said || photo)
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

async function readPhoto(fileId: string): Promise<string | null> {
  const file = await (await tg('getFile', { file_id: fileId })).json()
  if (!file.result?.file_path) return null
  const image = new Uint8Array(await (await fetch(`https://api.telegram.org/file/bot${process.env.TELEGRAM_BOT_TOKEN}/${file.result.file_path}`)).arrayBuffer())
  const { output } = await generateText({
    model: openrouter.chat(MODEL),
    output: Output.object({ schema: z.object({ container: z.string().nullable().describe('4 letters + 7 digits, e.g. MSKU1234567; null if not readable') }) }),
    messages: [{ role: 'user', content: [
      { type: 'image', image },
      { type: 'text', text: 'Read the shipping container number (ISO 6346: owner code 4 letters, 6 digits, check digit) on this photo. Do not guess.' },
    ] }],
  })
  return output.container ? parseProvided(`request 0 ${output.container}`)?.container ?? null : null
}

const pad = (n: number) => n.toString().padStart(4, '0')

export async function provided(chatId: number, messageId: number, fromId: number, text: string, photoId?: string) {
  const say = (t: string, extra: object = {}) => tg('sendMessage', { chat_id: chatId, text: t, reply_parameters: { message_id: messageId }, ...extra })
  const cmd = parseProvided(text)!
  const db = createServiceClient()
  // Only requests the bot posted to this group: a carrier can't touch another carrier's request.
  const { data: request } = await db.from('cargo_requests').select('id')
    .eq('request_number', cmd.number).eq('carrier_chat_id', chatId).maybeSingle()
  if (!request) return say(`Request #${pad(cmd.number)} not found in this group.`)

  let container = cmd.container
  // Photo first, "provided #0022" after: take this person's photo from the last 15 minutes (the group archive).
  if (!container && !photoId) {
    const { data: recent } = await db.from('telegram_messages').select('file_id')
      .eq('chat_id', chatId).eq('from_id', fromId).not('file_id', 'is', null)
      .gte('sent_at', new Date(Date.now() - 15 * 60 * 1000).toISOString()).order('sent_at', { ascending: false }).limit(1).maybeSingle()
    photoId = recent?.file_id ?? undefined
  }
  if (!container && photoId) {
    await tg('sendChatAction', { chat_id: chatId, action: 'typing' })
    try {
      container = await readPhoto(photoId)
    } catch (e) {
      console.error('container photo', e)
    }
    if (!container) return say(`Couldn't read the container number on the photo. Please type it: ${pad(cmd.number)} MSKU1234567`)
  }
  if (!container) return say(`📷 Send a photo of the container number as a reply to your message, or type it: ${pad(cmd.number)} MSKU1234567`)

  return say([
    `📦 Request #${pad(cmd.number)} — container provided`,
    `🔢 Container: ${container}${photoId ? ' (read from photo)' : ''}`,
    ...(containerValid(container) ? [] : ['⚠️ Check digit does not match — please verify the number.']),
    '',
    'Confirm?',
  ].join('\n'), { reply_markup: { inline_keyboard: [[
    { text: '✅ Yes, confirm', callback_data: `prov:ok:${fromId}:${cmd.number}:${container}` },
    { text: '✖ Cancel', callback_data: `prov:no:${fromId}` },
  ]] } })
}

export async function providedButton(cb: { id: string; data: string; from: { id: number; first_name?: string; last_name?: string }; message: { message_id: number; chat: { id: number }; text?: string } }) {
  const [, action, author, number, container] = cb.data.split(':')
  const notice = (text: string) => tg('answerCallbackQuery', { callback_query_id: cb.id, text })
  if (Number(author) !== cb.from.id) return notice('Only the person who sent the command can confirm')
  const by = [cb.from.first_name, cb.from.last_name].filter(Boolean).join(' ')
  const at = { chat_id: cb.message.chat.id, message_id: cb.message.message_id }
  let footer = '✖ Cancelled'
  if (action === 'ok') {
    const { data } = await createServiceClient().from('cargo_requests')
      .update({ container_number: container, carrier_provided_at: new Date().toISOString(), carrier_provided_by: by })
      .eq('request_number', Number(number)).eq('carrier_chat_id', at.chat_id).select('id')
    if (!data?.length) return notice('Request not found')
    footer = `✅ Confirmed by ${by}`
  }
  // Drop the buttons and stamp the outcome so the card can't be pressed twice.
  await tg('editMessageText', { ...at, text: `${(cb.message.text ?? '').replace(/\n\nConfirm\?$/, '')}\n\n${footer}` })
  return notice(action === 'ok' ? 'Saved, thank you!' : 'Cancelled')
}
