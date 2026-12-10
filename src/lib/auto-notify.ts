// «Авто перевозка» Telegram group: what happened to the truck, sent from the «Авто» page.
import { fmtDate } from '@/lib/utils'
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
