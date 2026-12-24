// «Авто перевозка» Telegram group: what happened to the truck, sent from the «Авто» page.
import { fmtDate } from '@/lib/utils'
import { createServiceClient } from '@/lib/crm'
import { tg, tgFail, tgForm } from '@/lib/telegram'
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

// Only the photos uploaded on the «Авто» page go with a message, never the cargo's.
export const autoPhotos = (photos: string[] | null | undefined) => (photos ?? []).filter(u => u.includes('/truck/'))

// One message per container: the new one goes out first, then the previous one is deleted. A plain group member can
// delete its own messages for 48 hours only; as a group admin, at any age. An older one that cannot be deleted is
// rewritten as outdated (editing has no age limit), so the group never reads two statuses for one container.
// Never throws: a message that did not go out comes back as a non-ok response and is recorded by tgFail.
export async function sendAuto(shipmentId: string, text: string, photos: string[] = []) {
  const res = await post(text, photos).catch(e => new Response(String(e), { status: 599 }))
  if (!res.ok) { await tgFail('auto', AUTO_CHAT, (await res.clone().text()).slice(0, 300), text); return res }
  const { result } = (await res.clone().json()) as { result: { message_id: number } | { message_id: number }[] }
  const db = createServiceClient()
  const { data: old } = await db.from('tg_auto_messages').select('message_ids').eq('shipment_id', shipmentId).maybeSingle()
  const { error } = await db.from('tg_auto_messages').upsert({ shipment_id: shipmentId, message_ids: [result].flat().map(m => m.message_id) })
  if (error) console.error('tg auto messages', error.message)
  if (old?.message_ids.length) try {
    const del = await tg('deleteMessages', { chat_id: AUTO_CHAT, message_ids: old.message_ids })
    if (!del.ok) {
      console.error('tg auto delete', await del.text())
      const stale = ['♻️ Устарело — новое сообщение ниже', text.split('\n').find(l => l.startsWith('📦'))].filter(Boolean).join('\n')
      const at = { chat_id: AUTO_CHAT, message_id: old.message_ids[0] } // an album keeps its caption on the first photo
      if (!(await tg('editMessageText', { ...at, text: stale })).ok) await tg('editMessageCaption', { ...at, caption: stale })
    }
  } catch (e) { console.error('tg auto cleanup', e) }
  return res
}

// Text with up to 10 photos (Telegram's album limit). We download the photos and send the files themselves: given only
// a link, Telegram sometimes fails to fetch it. If it still refuses, the text goes out on its own rather than nothing.
async function post(text: string, photos: string[]) {
  const files = (await Promise.all(photos.slice(-10).map(async u => { // the newest
    const res = await fetch(u).catch(() => null)
    return res?.ok ? res.blob() : null
  }))).filter(b => b !== null)
  if (files.length < Math.min(photos.length, 10)) console.error('tg auto photos: some did not download')
  if (files.length) {
    const form = new FormData(), many = files.length > 1
    form.set('chat_id', String(AUTO_CHAT))
    files.forEach((b, i) => form.set(many ? `p${i}` : 'photo', b, `${i}.jpg`))
    if (many) form.set('media', JSON.stringify(files.map((_, i) => ({ type: 'photo', media: `attach://p${i}`, ...(i === 0 && { caption: text }) }))))
    else form.set('caption', text)
    const res = await tgForm(many ? 'sendMediaGroup' : 'sendPhoto', form)
    if (res.ok) return res
    console.error('tg auto photos', await res.text())
  }
  return tg('sendMessage', { chat_id: AUTO_CHAT, text })
}
