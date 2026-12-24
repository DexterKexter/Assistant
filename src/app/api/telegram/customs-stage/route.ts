import { createServiceClient } from '@/lib/crm'
import { tgText } from '@/lib/telegram'
import { releaseButton, releaseCardText, toShip } from '@/lib/release-ok'
import { fmtDate } from '@/lib/utils'

// ponytail: group id hardcoded; move to env if the group ever changes.
const RASTAMOZHKA_CHAT = -1006035003727
const CORRIDOR: Record<string, string> = { green: '🟢 зелёный', yellow: '🟡 жёлтый', red: '🔴 красный' }

type Row = {
  id: string; shipment_id: string; stage: string; changed_at: string; error: string | null; author: { full_name: string | null; email: string | null } | null
  shipment: {
    container_number: string | null; container_size: number | null; container_type: string | null; destination_station: string | null; destination_city: string | null
    customs_corridor: string | null; gross_kg: number | null; arrival_date: string | null; customs_date: string | null; release_date: string | null; truck_date: string | null; truck_number: string | null; truck_driver: string | null; delivery_date: string | null; photos: string[] | null
    client: { name: string; is_test: boolean | null } | null; recipient: { name: string } | null
  } | null
}

// A title line, then one emoji line per fact. Dates are the card's, not the moment someone pressed the button;
// a date entered later says when it was marked.
const TITLE: Record<string, string> = { customs: '🛃 На таможне', released: '✅ Выпущен с таможни' }
const stageText = (r: Row) => {
  const s = r.shipment
  const marked = new Date(r.changed_at).toLocaleDateString('sv-SE', { timeZone: 'Asia/Almaty' })
  const corridor = CORRIDOR[s?.customs_corridor ?? '']
  const date = r.stage === 'released' ? s?.release_date : r.stage === 'customs' ? s?.customs_date : null
  const by = r.author?.full_name || r.author?.email
  return [
    r.stage === 'corridor' ? `${corridor ? `${corridor.slice(0, 2)} ${corridor[3].toUpperCase()}${corridor.slice(4)}` : '🚦 Новый'} коридор` : TITLE[r.stage] ?? r.stage,
    '',
    `📦 ${[s?.container_number ?? 'без номера', s?.container_size && `${s.container_size}'`, s?.container_type].filter(Boolean).join(' · ')}`,
    ...(date ? [`📅 ${fmtDate(date)}${date !== marked ? ` · отметили ${fmtDate(marked)}` : ''}`] : []),
    ...(r.stage === 'customs' && s?.arrival_date && date && s.arrival_date < date ? [`🇰🇿 На границе с ${fmtDate(s.arrival_date)}`] : []),
    `🛂 ${s?.destination_station ?? '—'}${s?.destination_city ? ` → ${s.destination_city}` : ''}`,
    `🏢 ${s?.recipient?.name ?? '—'}`,
    // Corridor matters only while at customs; after release the weight does.
    ...(r.stage === 'customs' ? [`🚦 Коридор: ${corridor?.slice(3) ?? 'не указан'}`] : []),
    ...(r.stage === 'released' && s?.gross_kg ? [`⚖️ Брутто: ${Number(s.gross_kg).toLocaleString('ru-RU')} кг`] : []),
    ...(by ? [`👤 Отметил: ${by}`] : []),
  ].join('\n')
}

const MAX_TRIES = 10 // a minute apart; after that the row keeps its error and is left alone

// Called every minute by pg_cron while the queue has unsent rows. Takes no input: it can only drain the queue,
// and each row is claimed before sending, so extra calls are harmless. A row Telegram did not take goes back into
// the queue with the error and the try count («3× …»); a row not worth a message is closed with «skip: …».
// ponytail: a crash between the claim and the send leaves the row claimed; add a «claimed_at» sweep if it ever happens.
export async function POST() {
  const db = createServiceClient()
  // «На таможне» and a corridor wait 5 minutes: a date and a corridor set one after another make one message, and a
  // date typed by mistake and taken back makes none. «Выпущен» goes at once.
  const settled = new Date(Date.now() - 5 * 60e3).toISOString()
  const { data } = await db.from('tg_stage_queue')
    .select('id, shipment_id, stage, changed_at, error, author:profiles(full_name, email), shipment:shipments(container_number, container_size, container_type, destination_station, destination_city, customs_corridor, gross_kg, arrival_date, customs_date, release_date, truck_date, truck_number, truck_driver, delivery_date, photos, client:clients(name, is_test), recipient:recipients(name))')
    .is('sent_at', null).or(`stage.eq.released,changed_at.lt.${settled}`).order('changed_at').limit(20)
  // «На таможне» first: it already carries the corridor line.
  const rows = ((data ?? []) as unknown as Row[]).sort((a, b) => Number(b.stage === 'customs') - Number(a.stage === 'customs'))

  let sent = 0
  for (const r of rows) {
    const claimedAt = new Date().toISOString()
    const { data: claimed } = await db.from('tg_stage_queue').update({ sent_at: claimedAt }).eq('id', r.id).is('sent_at', null).select('id')
    if (!claimed?.length) continue
    const s = r.shipment
    let skip = !s ? 'перевозки нет' : s.client?.is_test ? 'тестовый клиент' : null
    if (!skip && r.stage === 'corridor') {
      if (s!.release_date || !CORRIDOR[s!.customs_corridor ?? '']) skip = 'коридор снят или контейнер выпущен'
      else {
        // «На таможне» sent after the corridor was set already says which corridor; one still waiting in the queue will.
        const { data: told } = await db.from('tg_stage_queue').select('id').eq('shipment_id', r.shipment_id).eq('stage', 'customs')
          .or(`sent_at.is.null,and(error.is.null,sent_at.gt."${r.changed_at}")`).limit(1)
        if (told?.length) skip = 'коридор в сообщении «На таможне»'
      }
    }
    if (!skip && r.stage === 'customs' && (!s!.customs_date || s!.release_date)) skip = 'дату таможни сняли или контейнер уже выпущен'
    if (!skip && r.stage === 'released' && !s!.release_date) skip = 'дату выпуска сняли'
    if (!skip && r.stage !== 'corridor') {
      // One container is announced «На таможне» / «Выпущен» once: a date taken off and put back is not news.
      const { data: before } = await db.from('tg_stage_queue').select('id').eq('shipment_id', r.shipment_id).eq('stage', r.stage).not('sent_at', 'is', null).is('error', null).neq('id', r.id).limit(1)
      if (before?.length) skip = 'уже сообщали'
    }
    if (skip) { await db.from('tg_stage_queue').update({ error: `skip: ${skip}` }).eq('id', r.id); continue }

    // Released: the card waits for «Добро» from Ерлан, Алтынай or Ерасыл (button). «Авто перевозка» hears only after that.
    const res = r.stage === 'released'
      ? await tgText(RASTAMOZHKA_CHAT, releaseCardText(toShip(s!)), { reply_markup: releaseButton(r.shipment_id) })
      : await tgText(RASTAMOZHKA_CHAT, stageText(r))
    if (res.ok) {
      sent++
      if (r.error) await db.from('tg_stage_queue').update({ error: null }).eq('id', r.id)
    } else {
      const tries = (parseInt(r.error ?? '') || 0) + 1
      await db.from('tg_stage_queue').update({ sent_at: tries < MAX_TRIES ? null : claimedAt, error: `${tries}× ${res.error}`.slice(0, 500) }).eq('id', r.id)
    }
  }
  return Response.json({ sent })
}
