import { createServiceClient } from '@/lib/crm'
import { claimDay, releaseDay, tg, tgText } from '@/lib/telegram'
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
// truck. Takes no input; the day is claimed in tg_daily_sent before sending and given back if Telegram did not take it:
// extra calls the same day send nothing, the next one retries.
export async function POST() {
  const db = createServiceClient()
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Almaty' })
  const { data, error } = await db.from('shipments')
    .select('kind, container_number, container_size, container_type, destination_station, destination_city, arrival_date, customs_date, release_date, release_ok_at, truck_date, delivery_date, is_completed, bl_at, clients(name, is_test)')
    .not('release_date', 'is', null).is('truck_date', null).is('delivery_date', null).not('is_completed', 'is', true).order('release_date').limit(1000)
  if (error) return Response.json({ error: error.message }, { status: 500 })
  const ships = (data as unknown as Ship[]).filter(s => !s.clients?.is_test && autoStage(s) === 'waiting')

  if (!(await claimDay('auto', today))) return Response.json({ sent: 0, already: true })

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
    ].join('\n\n')
    const res = await tgText(AUTO_CHAT, text)
    if (!res.ok) {
      // The parts that did go out are taken back: the retry sends the whole list again.
      if (res.message_ids.length) await tg('deleteMessages', { chat_id: AUTO_CHAT, message_ids: res.message_ids }).catch(() => null)
      await releaseDay('auto', today)
      return Response.json({ sent: 0, error: res.error }, { status: 502 })
    }
    // A long list is several messages: the first id sits on the day's row, the rest on rows 'auto+1', 'auto+2'…
    await db.from('tg_daily_sent').update({ message_id: res.message_ids[0] }).eq('kind', 'auto').eq('day', today)
    if (res.message_ids.length > 1) await db.from('tg_daily_sent').insert(res.message_ids.slice(1).map((message_id, i) => ({ kind: `auto+${i + 1}`, day: today, message_id })))
    sent = 1
  }

  // The group keeps one digest: the earlier ones go, also when nobody waits any more.
  const { data: old } = await db.from('tg_daily_sent').select('message_id').like('kind', 'auto%').lt('day', today).not('message_id', 'is', null)
  if (old?.length) {
    const del = await tg('deleteMessages', { chat_id: AUTO_CHAT, message_ids: old.map(o => o.message_id) })
    if (del.ok) await db.from('tg_daily_sent').update({ message_id: null }).like('kind', 'auto%').lt('day', today)
    else console.error('tg auto daily delete', await del.text())
  }
  return Response.json({ sent })
}
