import type { SupabaseClient } from '@supabase/supabase-js'
import { tgText } from '@/lib/telegram'
import { itemsTotal } from '@/lib/loading-sheet'
import { owned } from '@/lib/cargo-requests'
import { sendToCarrier, type CarrierResult } from '@/lib/carrier-doc'

// A paper of the shipment came in — the one place every upload goes through (the client's link, «Списки», the shipment window),
// so the same paper gives the same result wherever it was attached.
//   loading sheet (from the client; rows and/or files) → the card on «Таможня» opens, «prepare the invoice»;
//   invoice (ours, staff only)                         → «prepare the declaration».
// Both: Telegram to the shipment's manager and every declarant (private), then the «Растаможка» group; the bell on the site;
// and the files themselves (pass their urls, not a count) go to the carrier's group.
// Neither (cargo photos or a note from the link): one message about it, nothing opens.
// Returns the carrier's result per file and `notes` — lines in Russian for the staff member who uploaded (sent / not sent and why).
const RASTAMOZHKA_CHAT = -1006035003727
const count = (v: number | string[]) => typeof v === 'number' ? v : v.length
export async function toDeclarants(db: SupabaseClient, shipmentId: string, items: Parameters<typeof itemsTotal>[0], files: number | string[], again: boolean, invoices: number | string[] = 0,
  extra: { notes?: string; photos?: number; actor?: string | null } = {}): Promise<{ carrier: CarrierResult[]; notes: string[] }> {
  const { data: s } = await db.from('shipments')
    .select('declarant_request_at, weight_tons, packing_at, packing_list, container_number, container_size, container_type, origin, destination_station, destination_city, cargo_description, manager_id, clients(name, manager_id, is_test)')
    .eq('id', shipmentId).single()
  if (!s) return { carrier: [], notes: [] }
  const sheet = items.length > 0 || count(files) > 0, invoice = count(invoices) > 0
  if (!sheet && !invoice && !extra.photos && !extra.notes) return { carrier: [], notes: [] }
  if (sheet || invoice) {
    // The card keeps the day the first paper came (the page counts days from it). Only a new sheet reopens a declaration
    // already marked ready — an invoice or a cargo photo changes nothing in it.
    const patch = { ...(!s.declarant_request_at && { declarant_request_at: new Date().toISOString() }), ...(sheet && { declaration_at: null }) }
    const { error } = Object.keys(patch).length ? await db.from('shipments').update(patch).eq('id', shipmentId) : { error: null }
    if (error) console.error('declarant card not opened', shipmentId, error.message)
  }
  const client = s.clients as unknown as { name: string; manager_id: string | null; is_test: boolean | null } | null
  const manager = s.manager_id ?? client?.manager_id
  const { data: staff } = await db.from('profiles').select('id, role, telegram_id, full_name').in('role', ['admin', 'manager', 'declarant'])
  const t = itemsTotal(items)
  const text = [
    sheet ? `📋 ${again ? 'Обновлён' : 'Пришёл'} загрузочный лист` : invoice ? '🧾 Загружен инвойс' : '💬 Клиент дослал по ссылке',
    '',
    `📦 ${s.container_number || 'без номера'}${s.container_size ? ` · ${s.container_size}'` : ''}${owned(s.container_type)}`,
    `👤 ${client?.name ?? '—'}`,
    `📍 ${[s.origin, s.destination_station, s.destination_city].filter(Boolean).join(' → ') || '—'}`,
    ...(s.cargo_description ? [`🏷 Груз: ${s.cargo_description}`] : []),
    ...(items.length ? [`⚖️ Позиций: ${t.rows} · мест: ${t.qty.toLocaleString('ru-RU')}${t.weight ? ` · ${t.weight.toLocaleString('ru-RU')} кг` : ''}`] : []),
    ...(count(files) ? [`📎 Файлов листа: ${count(files)}`] : []),
    ...(invoice ? [`🧾 Файлов инвойса: ${count(invoices)}`] : []),
    ...(extra.photos ? [`📷 Фото груза: ${extra.photos}`] : []),
    ...(extra.notes ? [`💬 ${extra.notes}`] : []),
    // The invoice is made after weighing: a sheet that came before it only waits. A declaration needs both papers.
    ...(invoice ? ['', sheet || s.packing_at || s.packing_list?.length ? '📝 Подготовьте декларацию: на сайте, раздел «Таможня» → «Ждут декларацию»' : '⏳ Загрузочного листа от клиента ещё нет — декларация после него']
      : sheet ? ['', s.weight_tons ? '📝 Подготовьте инвойс: на сайте, раздел «Списки»' : '⏳ Веса ещё нет — инвойс после взвешивания'] : []),
  ].join('\n')
  // Manager first, then declarants, then the group — which never sees client names.
  const people = (staff ?? []).filter(p => p.telegram_id && (p.role === 'declarant' || p.id === manager)).sort((a, b) => Number(b.id === manager) - Number(a.id === manager))
  const lost: string[] = []
  // A test client's shipment: the card and the bell as usual, nothing in Telegram.
  if (!client?.is_test) for (const p of people) if (!(await tgText(p.telegram_id, text)).ok) lost.push(p.full_name || 'сотрудник')
  if (!client?.is_test && !(await tgText(RASTAMOZHKA_CHAT, text.split('\n').filter(l => !l.startsWith('👤 ')).join('\n'))).ok) lost.push('группа «Растаможка»')

  if (sheet || invoice) {
    const message = `${sheet ? `Загрузочный лист${again ? ' обновлён' : ''}` : 'Инвойс'} к ${s.container_number || 'перевозке'}`
    const rows = (staff ?? []).filter(p => p.id !== extra.actor).map(p => ({ user_id: p.id, type: 'document_added', message, shipment_id: shipmentId, actor_id: extra.actor ?? null }))
    const { error } = rows.length ? await db.from('notifications').insert(rows) : { error: null }
    if (error) console.error('document bell', shipmentId, error.message)
  }

  const urls = [files, invoices].flatMap(v => typeof v === 'number' ? [] : v)
  const carrier = await sendToCarrier(db, shipmentId, urls)
  return { carrier, notes: [
    ...new Set(carrier.map(c => c.note)),
    ...(sheet && !invoice && Array.isArray(files) && !files.length ? ['Перевозчику лист не отправлен: файла нет, только строки'] : []),
    ...(lost.length ? [`В Telegram не дошло: ${lost.join(', ')}`] : []),
  ] }
}
