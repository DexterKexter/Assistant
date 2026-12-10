// «Авто перевозка» Telegram group: what happened to the truck, sent from the «Авто» page.
import { fmtDate } from '@/lib/utils'
import { createServiceClient } from '@/lib/crm'
import { tg } from '@/lib/telegram'
import { plates } from '@/lib/auto-delivery'

export const AUTO_CHAT = -1006093405548 // «Авто перевозка»
export const AUTO_EVENTS = ['need', 'assigned', 'left', 'delivered', 'photo'] as const
export type AutoEvent = (typeof AUTO_EVENTS)[number]

export type AutoShip = {
  container_number: string | null; container_size: number | null; client: string | null; destination_station: string | null; destination_city: string | null
  truck_number: string | null; truck_driver: string | null; truck_date: string | null; delivery_date: string | null
}

export function autoText(event: AutoEvent, s: AutoShip, by?: string | null) {
  const { head, trailer } = plates(s.truck_number)
  const title = {
    need: '✅ Выпущен с таможни — нужна машина',
    assigned: '🚚 Машина назначена',
    left: `🛣 Машина выехала${s.truck_date ? ` ${fmtDate(s.truck_date)}` : ''}`,
    delivered: `🏁 Доставлен клиенту${s.delivery_date ? ` ${fmtDate(s.delivery_date)}` : ''}`,
    photo: '📷 Фото машины',
  }[event]
  const truck = [head && `Голова ${head}`, trailer && `Прицеп ${trailer}`].filter(Boolean).join(' · ')
  return [
    title,
    `📦 ${s.container_number ?? 'без номера'}${s.container_size ? ` ${s.container_size}'` : ''}${s.client ? ` · 👤 ${s.client}` : ''}`,
    `📍 ${s.destination_station ?? '—'} → ${s.destination_city ?? '—'}`,
    ...(truck ? [`🚛 ${truck}`] : []),
    ...(s.truck_driver ? [`☎️ ${s.truck_driver}`] : []),
    ...(by ? [`Отметил: ${by}`] : []),
  ].join('\n')
}

// Which of the shipment's photos go with a message: the truck's, or the cargo's while there are none of the truck.
export const autoPhotos = (photos: string[] | null | undefined) => {
  const truck = (photos ?? []).filter(u => u.includes('/truck/'))
  return truck.length ? truck : photos ?? []
}

// One message per container: the new one goes out first, then the previous one is deleted. A plain group member can
// delete its own messages for 48 hours only; as a group admin, at any age.
export async function sendAuto(shipmentId: string, text: string, photos: string[] = []) {
  const res = await post(text, photos)
  if (!res.ok) return res
  const { result } = (await res.clone().json()) as { result: { message_id: number } | { message_id: number }[] }
  const db = createServiceClient()
  const { data: old } = await db.from('tg_auto_messages').select('message_ids').eq('shipment_id', shipmentId).maybeSingle()
  const { error } = await db.from('tg_auto_messages').upsert({ shipment_id: shipmentId, message_ids: [result].flat().map(m => m.message_id) })
  if (error) console.error('tg auto messages', error.message)
  if (old?.message_ids.length) {
    const del = await tg('deleteMessages', { chat_id: AUTO_CHAT, message_ids: old.message_ids })
    if (!del.ok) console.error('tg auto delete', await del.text())
  }
  return res
}

// Text with up to 10 photos (Telegram's album limit). Telegram fetches photos by URL and refuses big or odd ones;
// then the text goes out on its own rather than nothing.
async function post(text: string, photos: string[]) {
  const urls = photos.slice(-10) // the newest
  if (urls.length) {
    const res = await (urls.length > 1
      ? tg('sendMediaGroup', { chat_id: AUTO_CHAT, media: urls.map((media, i) => ({ type: 'photo', media, ...(i === 0 && { caption: text }) })) })
      : tg('sendPhoto', { chat_id: AUTO_CHAT, photo: urls[0], caption: text }))
    if (res.ok) return res
    console.error('tg auto photos', await res.text())
  }
  return tg('sendMessage', { chat_id: AUTO_CHAT, text })
}
