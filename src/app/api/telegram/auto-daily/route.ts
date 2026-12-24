import { createServiceClient } from '@/lib/crm'
import { tg } from '@/lib/telegram'
import { AUTO_CHAT } from '@/lib/auto-notify'
import { autoStage } from '@/lib/auto-delivery'
import { fmtDate } from '@/lib/utils'
import { owned } from '@/lib/cargo-requests'

type Ship = {
  kind: string; container_number: string | null; container_size: number | null; container_type: string | null; destination_station: string | null; destination_city: string | null
  arrival_date: string | null; customs_date: string | null; release_date: string; truck_date: string | null; delivery_date: string | null; is_completed: boolean | null; bl_at: string | null
  clients: { name: string; is_test: boolean | null } | null
}

// Daily 09:00 Almaty digest (pg_cron) to the «Авто перевозка» group: containers released from customs that still have no
// truck. Takes no input; the day is claimed in tg_daily_sent before sending, so extra calls the same day send nothing.
export async function POST() {
  const db = createServiceClient()
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Almaty' })
  const { data, error } = await db.from('shipments')
    .select('kind, container_number, container_size, container_type, destination_station, destination_city, arrival_date, customs_date, release_date, release_ok_at, truck_date, delivery_date, is_completed, bl_at, clients(name, is_test)')
    .not('release_date', 'is', null).is('truck_date', null).is('delivery_date', null).not('is_completed', 'is', true).order('release_date').limit(1000)
  if (error) return Response.json({ error: error.message }, { status: 500 })
  const ships = (data as unknown as Ship[]).filter(s => !s.clients?.is_test && autoStage(s) === 'waiting')

  const { error: claimed } = await db.from('tg_daily_sent').insert({ kind: 'auto', day: today })
  if (claimed) return Response.json({ sent: 0, already: true })

  let sent = 0
  if (ships.length) {
    const text = [
      `🚚 Ждут машину — ${ships.length}\n📅 ${fmtDate(today)}`,
      ...ships.map(s => {
        const days = Math.round((Date.parse(today) - Date.parse(s.release_date)) / 864e5)
        return [
          `📦 ${s.container_number ?? 'без номера'}${s.container_size ? ` ${s.container_size}'` : ''}${owned(s.container_type)}${s.clients ? ` · 👤 ${s.clients.name}` : ''}`,
          `📍 ${s.destination_station ?? '—'} → ${s.destination_city ?? '—'}`,
          `⏳ ${days > 0 ? `Ждёт ${days} дн.` : 'Выпущен сегодня'}`,
        ].join('\n')
      }),
    ].join('\n\n').slice(0, 4000) // Telegram caps a message at 4096 chars
    const res = await tg('sendMessage', { chat_id: AUTO_CHAT, text })
    if (!res.ok) { console.error('tg auto daily', await res.text()); return Response.json({ sent: 0 }, { status: 502 }) }
    const { result } = (await res.json()) as { result: { message_id: number } }
    await db.from('tg_daily_sent').update({ message_id: result.message_id }).eq('kind', 'auto').eq('day', today)
    sent = 1
  }

  // The group keeps one digest: the earlier ones go, also when nobody waits any more.
  const { data: old } = await db.from('tg_daily_sent').select('message_id').eq('kind', 'auto').lt('day', today).not('message_id', 'is', null)
  if (old?.length) {
    const del = await tg('deleteMessages', { chat_id: AUTO_CHAT, message_ids: old.map(o => o.message_id) })
    if (del.ok) await db.from('tg_daily_sent').update({ message_id: null }).eq('kind', 'auto').lt('day', today)
    else console.error('tg auto daily delete', await del.text())
  }
  return Response.json({ sent })
}
