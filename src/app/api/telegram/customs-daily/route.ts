import { createServiceClient } from '@/lib/crm'
import { claimDay, releaseDay, tgText } from '@/lib/telegram'
import { customsStage, stageDate } from '@/lib/customs-job'
import { fmtDate } from '@/lib/utils'
import { owned } from '@/lib/cargo-requests'

const RASTAMOZHKA_CHAT = -1006035003727

type Job = {
  container_number: string | null; container_type: string | null; destination_station: string | null; destination_city: string | null
  arrival_date: string | null; customs_date: string | null; release_date: string | null; truck_date: string | null; delivery_date: string | null; is_completed: boolean | null
  recipient: { name: string } | null; client: { is_test: boolean | null } | null
}

// Daily 09:00 Almaty digest (pg_cron) of containers still at customs. Takes no input; the day is claimed
// in tg_daily_sent before sending and given back if Telegram did not take it: extra calls send nothing, the next retries.
export async function POST() {
  const db = createServiceClient()
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Almaty' })
  const { data } = await db.from('shipments')
    .select('container_number, container_type, destination_station, destination_city, arrival_date, customs_date, release_date, truck_date, delivery_date, is_completed, recipient:recipients(name), client:clients(is_test)')
    // Only what really entered customs: a border arrival alone is not customs yet.
    .or('kind.eq.customs,and(kind.eq.shipment,customs_date.not.is.null,delivery_date.is.null,is_completed.eq.false)')
    .is('release_date', null).limit(1000)
  const days = (j: Job) => { const d = stageDate(j, 'customs'); return d ? Math.round((Date.parse(today) - Date.parse(d)) / 864e5) : null }
  // Entered customs today = announced on its own today (customs-stage): not repeated here a minute later.
  const rows = ((data ?? []) as unknown as Job[]).filter(j => !j.client?.is_test && customsStage(j) === 'customs')
    .map(j => ({ j, d: days(j) })).filter(r => r.d !== 0).sort((a, b) => (b.d ?? -1) - (a.d ?? -1))
  if (!rows.length) return Response.json({ sent: 0 })
  if (!(await claimDay('customs', today))) return Response.json({ sent: 0, already: true })

  // One block per container, each fact on its own emoji line, blocks split by a blank line.
  const text = [
    `🛃 Не выпущены — ${rows.length}\n📅 ${fmtDate(today)}`,
    ...rows.map(({ j, d }) => [
      `📦 ${j.container_number ?? 'Без номера'}${owned(j.container_type)}`,
      `🛂 ${j.destination_station ?? '—'} → ${j.destination_city ?? '—'}`,
      `🏢 ${j.recipient?.name ?? '—'}`,
      `⏳ ${d != null ? `${d} дн. на таможне` : 'дата не указана'}`,
    ].join('\n')),
  ].join('\n\n')
  const res = await tgText(RASTAMOZHKA_CHAT, text)
  if (!res.ok) { await releaseDay('customs', today); return Response.json({ sent: 0, error: res.error }, { status: 502 }) }
  return Response.json({ sent: 1 })
}
