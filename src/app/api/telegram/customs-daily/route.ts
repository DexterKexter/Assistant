import { createServiceClient } from '@/lib/crm'
import { tg } from '@/lib/telegram'
import { customsStage, stageDate } from '@/lib/customs-job'
import { fmtDate } from '@/lib/utils'
import { owned } from '@/lib/cargo-requests'

const RASTAMOZHKA_CHAT = -1006035003727

type Job = {
  container_number: string | null; container_type: string | null; destination_station: string | null; destination_city: string | null
  arrival_date: string | null; customs_date: string | null; release_date: string | null; truck_date: string | null; delivery_date: string | null; is_completed: boolean | null
  recipient: { name: string } | null
}

// Daily 09:00 Almaty digest (pg_cron) of containers still at customs. Takes no input; the day is claimed
// in tg_daily_sent before sending, so extra calls the same day send nothing.
export async function POST() {
  const db = createServiceClient()
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Almaty' })
  const { data } = await db.from('shipments')
    .select('container_number, container_type, destination_station, destination_city, arrival_date, customs_date, release_date, truck_date, delivery_date, is_completed, recipient:recipients(name)')
    // Only what really entered customs: a border arrival alone is not customs yet.
    .or('kind.eq.customs,and(kind.eq.shipment,customs_date.not.is.null,delivery_date.is.null,is_completed.eq.false)')
    .is('release_date', null).limit(1000)
  const jobs = ((data ?? []) as unknown as Job[]).filter(j => customsStage(j) === 'customs')
  if (!jobs.length) return Response.json({ sent: 0 })

  const { error } = await db.from('tg_daily_sent').insert({ kind: 'customs', day: today })
  if (error) return Response.json({ sent: 0, already: true })

  const days = (j: Job) => { const d = stageDate(j, 'customs'); return d ? Math.round((Date.parse(today) - Date.parse(d)) / 864e5) : null }
  const rows = jobs.map(j => ({ j, d: days(j) })).sort((a, b) => (b.d ?? -1) - (a.d ?? -1))
  // One block per container, each fact on its own emoji line, blocks split by a blank line.
  const text = [
    `🛃 Не выпущены — ${jobs.length}\n📅 ${fmtDate(today)}`,
    ...rows.map(({ j, d }) => [
      `📦 ${j.container_number ?? 'Без номера'}${owned(j.container_type)}`,
      `🛂 ${j.destination_station ?? '—'} → ${j.destination_city ?? '—'}`,
      `🏢 ${j.recipient?.name ?? '—'}`,
      `⏳ ${d != null ? `${d} дн. на таможне` : 'дата не указана'}`,
    ].join('\n')),
  ].join('\n\n')
  // Telegram caps a message at 4096 chars.
  const res = await tg('sendMessage', { chat_id: RASTAMOZHKA_CHAT, text: text.slice(0, 4000) })
  return Response.json({ sent: res.ok ? 1 : 0 })
}
