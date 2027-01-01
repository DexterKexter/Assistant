import { createServiceClient } from '@/lib/crm'
import { claimDay, releaseDay, tgText } from '@/lib/telegram'

type Row = { container_number: string | null; container_size: number | null; tracking_at: string | null; carrier: { telegram_chat_id: number | null } | null; client: { is_test: boolean | null } | null }

// Daily 9:00 Almaty (pg_cron): asks each carrier's Telegram group for the status of its containers on the way to the KZ
// border (departed, no arrival_date, customs, release or truck date, not delivered) with no tracking for 3+ days. Their reply is read by the webhook as
// usual. Takes no input; the day is claimed in tg_daily_sent before sending and given back if no group got it, so extra
// calls send nothing and the next one retries.
export async function POST() {
  const db = createServiceClient()
  const stale = new Date(Date.now() - 3 * 864e5).toISOString()
  // ponytail: 120 days cuts off old shipments nobody closed; carriers can't track those anyway.
  const { data } = await db.from('shipments')
    .select('container_number, container_size, tracking_at, carrier:carriers!inner(telegram_chat_id), client:clients(is_test)')
    .not('departure_date', 'is', null).gte('departure_date', new Date(Date.now() - 120 * 864e5).toISOString().slice(0, 10))
    .is('arrival_date', null).is('delivery_date', null).not('is_completed', 'is', true)
    // Customs or a truck means it is past the border, even if nobody filled in arrival_date.
    .is('customs_date', null).is('release_date', null).is('truck_date', null)
    .or(`tracking_at.is.null,tracking_at.lt.${stale}`)
    .not('carrier.telegram_chat_id', 'is', null).not('container_number', 'is', null).order('container_number')
  const byChat = new Map<number, Row[]>()
  for (const r of (data ?? []) as unknown as Row[]) {
    const chat = r.carrier?.telegram_chat_id
    if (chat && !r.client?.is_test) byChat.set(chat, [...(byChat.get(chat) ?? []), r])
  }
  if (!byChat.size) return Response.json({ sent: 0 })
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Almaty' })
  if (!(await claimDay('tracking', today))) return Response.json({ sent: 0, already: true })

  const date = (t: string) => new Date(t).toLocaleDateString('ru-RU', { timeZone: 'Asia/Almaty' })
  let sent = 0
  for (const [chat_id, rows] of byChat) {
    const text = [
      `📍 Tracking update, please — ${rows.length} container${rows.length > 1 ? 's' : ''}`,
      'No status for 3+ days. Please send where each one is now (a table or text is fine):',
      '',
      ...rows.map((r, i) => `${i + 1}. ${r.container_number}${r.container_size ? ` · ${r.container_size}'` : ''} · ${r.tracking_at ? `last ${date(r.tracking_at)}` : 'no tracking yet'}`),
      '',
      'Thank you!',
    ].join('\n')
    if ((await tgText(chat_id, text)).ok) sent++
  }
  if (!sent) await releaseDay('tracking', today)
  return Response.json({ sent })
}
