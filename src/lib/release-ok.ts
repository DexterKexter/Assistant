// «Растаможка» → «Авто перевозка». After a container is released, Ерлан, Алтынай or Ерасыл press «Добро»:
// that is the signal that the truck can come. Until then «Растаможка» gets a daily reminder.
import { createServiceClient } from '@/lib/crm'
import { tg, tgCall } from '@/lib/telegram'
import { sendAuto } from '@/lib/auto-notify'
import { fmtDate } from '@/lib/utils'

export const RASTAMOZHKA_CHAT = -1006035003727
// profiles.full_name of the people allowed to press «Добро»; the press is matched by their telegram_id.
export const RELEASE_APPROVERS = ['Ерлан', 'Алтынай', 'Ерасыл Мунайтбас']

export type ReleaseShip = {
  container_number: string | null; container_size: number | null; container_type: string | null
  client: string | null; destination_station: string | null; destination_city: string | null
  recipient: string | null; gross_kg: number | null; release_date: string | null
}

// Shape of a shipments row with the client and recipient joined (as the queries below select it).
export function toShip(s: {
  container_number: string | null; container_size: number | null; container_type: string | null
  destination_station: string | null; destination_city: string | null; gross_kg: number | null; release_date: string | null
  client?: { name: string } | { name: string }[] | null; recipient?: { name: string } | { name: string }[] | null
}): ReleaseShip {
  const one = <T extends { name: string }>(v: T | T[] | null | undefined) => (Array.isArray(v) ? v[0] : v)?.name ?? null
  return {
    container_number: s.container_number, container_size: s.container_size, container_type: s.container_type,
    client: one(s.client), destination_station: s.destination_station, destination_city: s.destination_city,
    recipient: one(s.recipient), gross_kg: s.gross_kg, release_date: s.release_date,
  }
}

const kg = (n: number | null) => (n ? `${Number(n).toLocaleString('ru-RU')} кг` : '—')
const head = (s: ReleaseShip) =>
  `📦 ${s.container_number ?? 'без номера'}${s.container_size ? ` ${s.container_size}'` : ''}${s.container_type ? ` ${s.container_type}` : ''}`
const dest = (s: ReleaseShip) => `📍 ${s.destination_station ?? '—'} → ${s.destination_city ?? '—'}`

// Card in «Растаможка» right after release (with the «Добро» button).
export function releaseCardText(s: ReleaseShip) {
  return [
    '✅ Выпущен с таможни — ждём добро', '',
    head(s),
    `👤 Клиент: ${s.client ?? '—'}`,
    `⚖️ Брутто: ${kg(s.gross_kg)}`,
    dest(s),
    `🏢 Получатель: ${s.recipient ?? '—'}`,
    ...(s.release_date ? [`📅 Выпуск: ${fmtDate(s.release_date)}`] : []),
  ].join('\n')
}
export const releaseButton = (shipmentId: string) => ({ inline_keyboard: [[{ text: '✅ Добро', callback_data: `rel:${shipmentId}` }]] })

// Message to «Авто перевозка» after «Добро».
export function goText(s: ReleaseShip, who: string, at: string) {
  return [
    '🟢 Добро на выпуск — можно выпускать', '',
    head(s),
    `👤 Клиент: ${s.client ?? '—'}`,
    `⚖️ Брутто: ${kg(s.gross_kg)}`,
    dest(s),
    `🏢 Получатель: ${s.recipient ?? '—'}`,
    `✋ Нажал: ${who} · ${at}`,
  ].join('\n')
}

// Daily reminder in «Растаможка» while released and «Добро» is not pressed.
export function reminderText(s: ReleaseShip, days: number) {
  return [
    '⏰ Выпущен, но добро не дано', '',
    head(s),
    `👤 Клиент: ${s.client ?? '—'}`,
    `⚖️ Брутто: ${kg(s.gross_kg)}`,
    dest(s),
    `📅 Выпуск: ${s.release_date ? fmtDate(s.release_date) : '—'} (${days} дн. назад)`, '',
    'Ерлан, Алтынай или Ерасыл, нажмите «Добро».',
  ].join('\n')
}

// «Добро» button press: only the approvers; the first press wins; the card is updated, the auto group is told.
export async function releaseOkButton(cb: {
  id: string; data: string; from: { id: number }; message: { message_id: number; chat: { id: number } }
}) {
  const shipmentId = cb.data.slice('rel:'.length)
  const db = createServiceClient()
  const { data: p } = await db.from('profiles').select('full_name').eq('telegram_id', cb.from.id).maybeSingle()
  const name = p?.full_name && RELEASE_APPROVERS.includes(p.full_name) ? p.full_name.split(' ')[0] : null
  if (!name) return tg('answerCallbackQuery', { callback_query_id: cb.id, text: 'Добро могут нажать только Ерлан, Алтынай или Ерасыл' })

  const now = new Date()
  const at = now.toLocaleString('ru-RU', { timeZone: 'Asia/Almaty', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
  const { data: row } = await db.from('shipments')
    .update({ release_ok_at: now.toISOString(), release_ok_by: name })
    .eq('id', shipmentId).is('release_ok_at', null)
    .select('container_number, container_size, container_type, destination_station, destination_city, gross_kg, release_date, client:clients(name, is_test), recipient:recipients(name)')
    .maybeSingle()
  if (!row) return tg('answerCallbackQuery', { callback_query_id: cb.id, text: 'Добро уже дано' })

  const s = toShip(row as unknown as Parameters<typeof toShip>[0])
  // «Авто перевозка» first: if the message did not go, «Добро» is taken back so the button can be pressed again —
  // otherwise the card would say «Добро» while nobody was told to send a truck.
  const isTest = (Array.isArray(row.client) ? row.client[0] : row.client)?.is_test
  if (!isTest && !(await sendAuto(shipmentId, goText(s, name, at))).ok) {
    await db.from('shipments').update({ release_ok_at: null, release_ok_by: null }).eq('id', shipmentId)
    return tg('answerCallbackQuery', { callback_query_id: cb.id, text: 'Не удалось написать в «Авто перевозка». Нажмите «Добро» ещё раз.', show_alert: true })
  }
  // tgCall: a network break here must not fail the webhook — «Авто» already has the message.
  await tgCall('editMessageText', {
    chat_id: cb.message.chat.id, message_id: cb.message.message_id,
    text: `${releaseCardText(s)}\n\n✅ Добро: ${name} · ${at}`,
    reply_markup: { inline_keyboard: [] },
  })
  return tg('answerCallbackQuery', { callback_query_id: cb.id, text: 'Добро отправлено в «Авто перевозка»' })
}
