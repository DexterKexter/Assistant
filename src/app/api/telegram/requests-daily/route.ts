import { createServiceClient } from '@/lib/crm'
import { claimDay, releaseDay, tgText } from '@/lib/telegram'
import { carrierStage } from '@/lib/cargo-requests'
import { plural } from '@/lib/contract'

type Req = {
  request_number: number; created_at: string; client_name: string | null; origin: string | null; destination: string | null
  carrier_message_id: number | null; carrier_accepted_at: string | null; carrier_provided_at: string | null; carrier: { name: string } | null
}

// Daily 9:00 Almaty (pg_cron): requests sent to a carrier that has not confirmed them yet, in private to every admin
// (director included) and manager. Takes no input; the day is claimed in tg_daily_sent before sending and given back if
// nobody got it, so extra calls send nothing and the next one retries.
export async function POST() {
  const db = createServiceClient()
  const day = (t: string | Date) => new Date(t).toLocaleDateString('sv-SE', { timeZone: 'Asia/Almaty' })
  const today = day(new Date())
  const { data } = await db.from('cargo_requests')
    .select('request_number, created_at, client_name, origin, destination, carrier_message_id, carrier_accepted_at, carrier_provided_at, carrier:carriers(name)')
    .eq('is_demo', false).is('shipment_id', null).order('created_at')
  const rows = ((data ?? []) as unknown as Req[]).filter(r => carrierStage(r) === 'sent')
  if (!rows.length) return Response.json({ sent: 0 })
  if (!(await claimDay('requests', today))) return Response.json({ sent: 0, already: true })

  const waits = (r: Req) => {
    const n = Math.round((Date.parse(today) - Date.parse(day(r.created_at))) / 864e5)
    return n ? `ждём ${n} ${plural(n, ['день', 'дня', 'дней'])}` : 'отправлена сегодня'
  }
  const text = [
    `⏳ Перевозчик не подтвердил заявку — ${rows.length}`,
    ...rows.map(r => [
      '',
      `📄 №${String(r.request_number).padStart(4, '0')} · ${r.client_name || '—'}`,
      `📍 ${[r.origin, r.destination].filter(Boolean).join(' → ') || '—'}`,
      `🚢 ${r.carrier?.name ?? '—'}, ${waits(r)}`,
    ].join('\n')),
    '',
    '🔗 https://crm.sti-cargo.com/dashboard/pipeline',
  ].join('\n')

  const { data: staff } = await db.from('profiles').select('telegram_id').in('role', ['admin', 'manager']).not('telegram_id', 'is', null)
  let sent = 0
  for (const chat_id of new Set((staff ?? []).map(p => p.telegram_id as number)))
    if ((await tgText(chat_id, text, { link_preview_options: { is_disabled: true } })).ok) sent++
  if (!sent) await releaseDay('requests', today)
  return Response.json({ sent })
}
