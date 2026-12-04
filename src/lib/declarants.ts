import type { createServiceClient } from '@/lib/crm'
import { tg } from '@/lib/telegram'
import { itemsTotal } from '@/lib/loading-sheet'

// The packing list is what a customs declaration is made from: open the card on «Таможня» (declarant_request_at)
// and tell every declarant in Telegram. A resubmitted list says «обновлён» and reopens a card already marked ready.
export async function toDeclarants(db: ReturnType<typeof createServiceClient>, shipmentId: string, items: Parameters<typeof itemsTotal>[0], files: number, again: boolean) {
  const { data: s } = await db.from('shipments')
    .update({ declarant_request_at: new Date().toISOString(), declaration_at: null })
    .eq('id', shipmentId).select('container_number, container_size, origin, destination_station, destination_city, cargo_description, clients(name)').single()
  const { data: people } = await db.from('profiles').select('telegram_id').eq('role', 'declarant').not('telegram_id', 'is', null)
  if (!s || !people?.length) return
  const t = itemsTotal(items)
  const text = [
    `📋 Загрузочный лист ${again ? 'обновлён' : 'пришёл'} — ${s.container_number || 'без номера'}${s.container_size ? ` (${s.container_size}')` : ''}`,
    `Клиент: ${(s.clients as unknown as { name: string } | null)?.name ?? '—'}`,
    `Маршрут: ${[s.origin, s.destination_station, s.destination_city].filter(Boolean).join(' → ') || '—'}`,
    ...(s.cargo_description ? [`Груз: ${s.cargo_description}`] : []),
    ...(items.length ? [`Позиций: ${t.rows} · мест: ${t.qty.toLocaleString('ru-RU')}${t.weight ? ` · ${t.weight.toLocaleString('ru-RU')} кг` : ''}`] : []),
    ...(files ? [`Файлов: ${files}`] : []),
    '',
    'Нужно подготовить декларацию · карточка на сайте → Таможня',
  ].join('\n')
  for (const p of people) await tg('sendMessage', { chat_id: p.telegram_id, text }).catch(() => {})
}
