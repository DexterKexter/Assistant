import { createServiceClient } from '@/lib/crm'
import { tg } from '@/lib/telegram'
import { CUSTOMS_STAGES } from '@/lib/customs-job'
import { autoPhotos, autoText, sendAuto, type AutoShip } from '@/lib/auto-notify'
import { fmtDate } from '@/lib/utils'
import { owned } from '@/lib/cargo-requests'

// ponytail: group id hardcoded; move to env if the group ever changes.
const RASTAMOZHKA_CHAT = -1006035003727
const STAGE_EMOJI: Record<string, string> = { customs: '🛃', released: '✅', truck: '🚚', delivered: '🏁' }
const CORRIDOR: Record<string, string> = { green: '🟢 зелёный', yellow: '🟡 жёлтый', red: '🔴 красный' }

type Row = {
  id: string; shipment_id: string; stage: string; changed_at: string; author: { full_name: string | null; email: string | null } | null
  shipment: {
    container_number: string | null; container_size: number | null; container_type: string | null; destination_station: string | null; destination_city: string | null
    customs_corridor: string | null; gross_kg: number | null; arrival_date: string | null; customs_date: string | null; release_date: string | null; truck_date: string | null; truck_number: string | null; truck_driver: string | null; delivery_date: string | null; photos: string[] | null
    client: { name: string; is_test: boolean | null } | null; recipient: { name: string } | null
  } | null
}

// One plain sentence with the real dates from the card, not the moment someone pressed the button:
// «Сегодня, 09.12.2026, контейнер … заехал на таможню» or «Контейнер … приехал на границу 05.12.2026 · отметили сегодня».
const stageText = (r: Row) => {
  const s = r.shipment
  const marked = new Date(r.changed_at).toLocaleDateString('sv-SE', { timeZone: 'Asia/Almaty' })
  const box = `${s?.container_number ?? 'без номера'}${s?.container_size ? ` (${s.container_size}'${owned(s.container_type)})` : owned(s?.container_type)}`
  const a = s?.arrival_date, c = s?.customs_date
  // [what happened, its date]; the border date is added in front when the container reached customs on a later day.
  const [what, date] = r.stage === 'released' ? ['выпущен с таможни', s?.release_date ?? marked]
    : r.stage === 'customs' ? (c ? ['заехал на таможню', c] : a ? ['приехал на границу', a] : ['на таможне', marked])
    : [CUSTOMS_STAGES.find(x => x.key === r.stage)?.label.toLowerCase() ?? r.stage, marked]
  const border = r.stage === 'customs' && a && c && a < c ? `приехал на границу ${fmtDate(a)}, ` : ''
  const head = date === marked
    ? `Сегодня, ${fmtDate(date)}, контейнер ${box} ${border}${what}`
    : `Контейнер ${box} ${border}${what} ${fmtDate(date)} · отметили сегодня`
  const by = r.author?.full_name || r.author?.email
  if (r.stage === 'corridor') return [
    `${CORRIDOR[s?.customs_corridor ?? '']?.slice(0, 2) ?? '🚦'} Контейнер ${box} — ${CORRIDOR[s?.customs_corridor ?? '']?.slice(3) ?? 'новый'} коридор`,
    `Пункт: ${s?.destination_station ?? '—'}${s?.destination_city ? ` → ${s.destination_city}` : ''}`,
    `Получатель: ${s?.recipient?.name ?? '—'}`,
    ...(by ? [`Отметил: ${by}`] : []),
  ].join('\n')
  return [
    `${STAGE_EMOJI[r.stage] ?? '•'} ${head}`,
    `Пункт: ${s?.destination_station ?? '—'}${s?.destination_city ? ` → ${s.destination_city}` : ''}`,
    `Получатель: ${s?.recipient?.name ?? '—'}`,
    // Corridor matters only while at customs; after release the weight does.
    ...(r.stage === 'customs' ? [`Коридор: ${CORRIDOR[s?.customs_corridor ?? ''] ?? 'не указан'}`] : []),
    ...(r.stage === 'released' && s?.gross_kg ? [`Брутто: ${Number(s.gross_kg).toLocaleString('ru-RU')} кг`] : []),
    ...(by ? [`Отметил: ${by}`] : []),
  ].join('\n')
}

// Called every minute by pg_cron while the queue has unsent rows. Takes no input: it can only drain the queue,
// and each row is claimed before sending, so extra calls are harmless.
export async function POST() {
  const db = createServiceClient()
  const { data } = await db.from('tg_stage_queue')
    .select('id, shipment_id, stage, changed_at, author:profiles(full_name, email), shipment:shipments(container_number, container_size, container_type, destination_station, destination_city, customs_corridor, gross_kg, arrival_date, customs_date, release_date, truck_date, truck_number, truck_driver, delivery_date, photos, client:clients(name, is_test), recipient:recipients(name))')
    .is('sent_at', null).order('changed_at').limit(20)

  let sent = 0
  for (const r of (data ?? []) as unknown as Row[]) {
    const { data: claimed } = await db.from('tg_stage_queue').update({ sent_at: new Date().toISOString() }).eq('id', r.id).is('sent_at', null).select('id')
    if (!claimed?.length) continue
    const res = await tg('sendMessage', { chat_id: RASTAMOZHKA_CHAT, text: stageText(r) })
    // Released: now it needs a truck, so the «Авто перевозка» group hears too (unless one is already on its way).
    const s = r.shipment
    if (r.stage === 'released' && s && !s.truck_date && !s.client?.is_test)
      await sendAuto(r.shipment_id, autoText('need', { ...s, client: s.client?.name ?? null } as AutoShip), autoPhotos(s.photos)).catch(e => console.error('tg auto group', e))
    if (res.ok) sent++
    else await db.from('tg_stage_queue').update({ error: (await res.text()).slice(0, 500) }).eq('id', r.id)
  }
  return Response.json({ sent })
}
