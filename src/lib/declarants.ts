import type { SupabaseClient } from '@supabase/supabase-js'
import { tg } from '@/lib/telegram'
import { itemsTotal } from '@/lib/loading-sheet'
import { owned } from '@/lib/cargo-requests'

// The packing list is what a customs declaration is made from: open the card on «Таможня» (declarant_request_at)
// and tell the shipment's manager and every declarant in Telegram (private), then the «Растаможка» group.
// A resubmitted list says «обновлён» and reopens a card already marked ready.
const RASTAMOZHKA_CHAT = -1006035003727
export async function toDeclarants(db: SupabaseClient, shipmentId: string, items: Parameters<typeof itemsTotal>[0], files: number, again: boolean, invoices = 0) {
  const { data: s } = await db.from('shipments')
    .update({ declarant_request_at: new Date().toISOString(), declaration_at: null })
    .eq('id', shipmentId).select('container_number, container_size, container_type, origin, destination_station, destination_city, cargo_description, manager_id, clients(name, manager_id)').single()
  if (!s) return
  const client = s.clients as unknown as { name: string; manager_id: string | null } | null
  const manager = s.manager_id ?? client?.manager_id
  const { data: people } = await db.from('profiles').select('id, role, telegram_id').not('telegram_id', 'is', null)
    .or(`role.eq.declarant${manager ? `,id.eq.${manager}` : ''}`)
  // Manager first, then declarants, then the group.
  const chats = [...(people ?? []).sort((a, b) => Number(b.id === manager) - Number(a.id === manager)).map(p => p.telegram_id), RASTAMOZHKA_CHAT]
  const t = itemsTotal(items)
  const sheet = items.length || files || !invoices
  const text = [
    sheet ? `📋 ${again ? 'Обновлён' : 'Пришёл'} загрузочный лист` : '🧾 Пришёл инвойс',
    '',
    `📦 ${s.container_number || 'без номера'}${s.container_size ? ` · ${s.container_size}'` : ''}${owned(s.container_type)}`,
    `👤 ${client?.name ?? '—'}`,
    `📍 ${[s.origin, s.destination_station, s.destination_city].filter(Boolean).join(' → ') || '—'}`,
    ...(s.cargo_description ? [`🏷 Груз: ${s.cargo_description}`] : []),
    ...(items.length ? [`⚖️ Позиций: ${t.rows} · мест: ${t.qty.toLocaleString('ru-RU')}${t.weight ? ` · ${t.weight.toLocaleString('ru-RU')} кг` : ''}`] : []),
    ...(files ? [`📎 Файлов: ${files}`] : []),
    ...(invoices ? [`🧾 Файлов инвойса: ${invoices}`] : []),
    '',
    `📝 Подготовьте ${sheet && !invoices ? 'инвойс' : 'декларацию'}: на сайте, раздел «Таможня»`, // invoice already here → declaration is next
  ].join('\n')
  for (const chat_id of chats) await tg('sendMessage', { chat_id, text }).catch(() => {})
}
