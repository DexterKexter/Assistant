import { createServiceClient } from '@/lib/crm'
import { tg } from '@/lib/telegram'
import { packingNeeds } from '@/lib/packing-status'
import { loadingLink } from '@/lib/crm-notify'
import { fmtDate } from '@/lib/utils'

type Ship = {
  id: string; container_number: string | null; container_size: number | null; departure_date: string | null; manager_id: string | null
  packing_list: unknown[] | null; packing_at: string | null; invoice_at: string | null; invoice_amount: number | null
  clients: { name: string; manager_id: string | null; is_test: boolean | null } | null
}

const RASTAMOZHKA_CHAT = -1006035003727

// Daily 10:00 and 18:00 Almaty (pg_cron): weighed containers still without the client's packing list or invoice.
// The «Растаможка» group gets the whole list both times. In the morning also in private: every admin (director
// included) the whole list, each manager only their own. Takes no input; each half of the day is claimed in
// tg_daily_sent before sending, so extra calls send nothing.
export async function POST() {
  const db = createServiceClient()
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Almaty' })
  // ponytail: 30 days back; older ones without papers are someone's manual cleanup, not a daily reminder.
  const since = new Date(Date.parse(today) - 30 * 864e5).toISOString().slice(0, 10)
  const { data } = await db.from('shipments')
    .select('id, container_number, container_size, departure_date, manager_id, packing_list, packing_at, invoice_at, invoice_amount, clients(name, manager_id, is_test)')
    .eq('kind', 'shipment').not('weight_tons', 'is', null).is('arrival_date', null).is('delivery_date', null).eq('is_completed', false)
    .gte('departure_date', since)
  const ships = ((data ?? []) as unknown as Ship[]).filter(s => !s.clients?.is_test)
  const { data: links } = await db.from('loading_links').select('shipment_id, submitted_at, expires_at').in('shipment_id', ships.map(s => s.id))
  const rows = ships.map(s => ({ s, n: packingNeeds(s, (links ?? []).filter(l => l.shipment_id === s.id)) })).filter(r => !r.n.done)
  if (!rows.length) return Response.json({ sent: 0 })

  const evening = Number(new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Almaty', hour: '2-digit' })) >= 14
  const { error } = await db.from('tg_daily_sent').insert({ kind: evening ? 'papers-evening' : 'papers', day: today })
  if (error) return Response.json({ sent: 0, already: true })

  const owner = (s: Ship) => s.manager_id ?? s.clients?.manager_id ?? null
  // The client's upload page for each container (reused while it lives 2+ days), to forward as is.
  const urls = new Map<string, string | null>()
  for (const { s } of rows) urls.set(s.id, await loadingLink(s.id, owner(s) ?? undefined).catch(() => null))
  const text = (list: typeof rows) => [
    `📋 Нет бумаг от клиента — ${list.length} конт.`,
    ...list.map(({ s, n }) => [
      '',
      `📦 ${s.container_number ?? 'без номера'}${s.container_size ? ` (${s.container_size}')` : ''}`,
      `👤 ${s.clients?.name ?? '—'}`,
      `⚖️ Взвешен ${fmtDate(s.departure_date)}`,
      `📋 Загрузочный лист: ${n.list === 'have' ? '✅ есть' : n.list === 'asked' ? '⏳ ссылка у клиента, не заполнил' : '❌ нет'}`,
      `🧾 Инвойс: ${n.invoice ? '✅ есть' : '❌ нет'}`,
      ...(urls.get(s.id) ? [`🔗 Прикрепить документы (переслать клиенту): ${urls.get(s.id)}`] : []),
    ].join('\n')),
  ].join('\n').slice(0, 4000)

  let sent = 0
  if ((await tg('sendMessage', { chat_id: RASTAMOZHKA_CHAT, text: text(rows), link_preview_options: { is_disabled: true } }).catch(() => null))?.ok) sent++
  if (evening) return Response.json({ sent })
  const { data: staff } = await db.from('profiles').select('id, role, telegram_id').in('role', ['admin', 'manager']).not('telegram_id', 'is', null)
  for (const p of staff ?? []) {
    const list = p.role === 'admin' ? rows : rows.filter(r => owner(r.s) === p.id)
    if (!list.length) continue
    const res = await tg('sendMessage', { chat_id: p.telegram_id, text: text(list), link_preview_options: { is_disabled: true } }).catch(() => null)
    if (res?.ok) sent++
  }
  return Response.json({ sent })
}
