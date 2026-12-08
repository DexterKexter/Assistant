import { createServiceClient } from '@/lib/crm'
import { tg } from '@/lib/telegram'
import { CUSTOMS_STAGES } from '@/lib/customs-job'
import { fmtDate } from '@/lib/utils'

// ponytail: group id hardcoded; move to env if the group ever changes.
const RASTAMOZHKA_CHAT = -1006035003727
const STAGE_EMOJI: Record<string, string> = { customs: '🛃', released: '✅', truck: '🚚', delivered: '🏁' }
const CORRIDOR: Record<string, string> = { green: '🟢 Зелёный коридор', yellow: '🟡 Жёлтый коридор', red: '🔴 Красный коридор' }

type Row = {
  id: string; stage: string; changed_at: string; author: { full_name: string | null; email: string | null } | null
  shipment: { container_number: string | null; destination_station: string | null; customs_corridor: string | null; gross_kg: number | null; client: { name: string } | null; recipient: { name: string } | null } | null
}

const stageText = (r: Row) => [
  `${STAGE_EMOJI[r.stage] ?? '•'} ${CUSTOMS_STAGES.find(s => s.key === r.stage)?.label ?? r.stage}`,
  `📦 ${r.shipment?.container_number ?? '—'}`,
  `🛂 ${r.shipment?.destination_station ?? '—'}`,
  `🏢 ${r.shipment?.recipient?.name ?? '—'}`,
  `👤 ${r.shipment?.client?.name ?? '—'}`,
  `📅 ${fmtDate(new Date(r.changed_at).toLocaleDateString('sv-SE', { timeZone: 'Asia/Almaty' }))}`,
  // Corridor matters only while at customs; after release it's noise.
  ...(r.stage === 'released' ? [`⚖️ Брутто: ${r.shipment?.gross_kg ? `${Number(r.shipment.gross_kg).toLocaleString('ru-RU')} кг` : '—'}`] : []),
  ...(r.stage === 'customs' ? [CORRIDOR[r.shipment?.customs_corridor ?? ''] ?? '⚪ Коридор не указан'] : []),
  `✍️ ${r.author?.full_name || r.author?.email || '—'}`,
].join('\n')

// Called every minute by pg_cron while the queue has unsent rows. Takes no input: it can only drain the queue,
// and each row is claimed before sending, so extra calls are harmless.
export async function POST() {
  const db = createServiceClient()
  const { data } = await db.from('tg_stage_queue')
    .select('id, stage, changed_at, author:profiles(full_name, email), shipment:shipments(container_number, destination_station, customs_corridor, gross_kg, client:clients(name), recipient:recipients(name))')
    .is('sent_at', null).order('changed_at').limit(20)

  let sent = 0
  for (const r of (data ?? []) as unknown as Row[]) {
    const { data: claimed } = await db.from('tg_stage_queue').update({ sent_at: new Date().toISOString() }).eq('id', r.id).is('sent_at', null).select('id')
    if (!claimed?.length) continue
    const res = await tg('sendMessage', { chat_id: RASTAMOZHKA_CHAT, text: stageText(r) })
    if (res.ok) sent++
    else await db.from('tg_stage_queue').update({ error: (await res.text()).slice(0, 500) }).eq('id', r.id)
  }
  return Response.json({ sent })
}
