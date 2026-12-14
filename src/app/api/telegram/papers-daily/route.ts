import { createServiceClient } from '@/lib/crm'
import { tg } from '@/lib/telegram'
import { packingNeeds } from '@/lib/packing-status'
import { loadingLink } from '@/lib/crm-notify'
import { FINANCE_CHAT } from '@/lib/finance-notify'
import { NOT_RF } from '@/lib/contract'
import { owned } from '@/lib/cargo-requests'

type Ship = {
  id: string; container_number: string | null; container_size: number | null; container_type: string | null; departure_date: string | null; manager_id: string | null
  packing_list: unknown[] | null; packing_at: string | null; invoice_at: string | null; invoice_amount: number | null
  clients: { name: string; manager_id: string | null; is_test: boolean | null } | null
}

const RASTAMOZHKA_CHAT = -1006035003727

// The client's packing list and invoice are both in, the contract is not: once a day to the «Финансы» group and to every
// accountant in private, until the contract is made on the site, uploaded or marked.
async function contractsDue(db: ReturnType<typeof createServiceClient>, today: string) {
  const { data } = await db.from('shipments')
    .select('id, container_number, container_type, packing_list, packing_at, invoice_at, invoice_amount, clients(name, is_test)')
    .not('destination_city', 'is', null).not('destination_city', 'in', NOT_RF) // Russia only, as on «Договоры»
    .eq('kind', 'shipment').is('contract_pdf', null).is('contract_at', null).is('contract->>draft_pdf', null).is('delivery_date', null).eq('is_completed', false).limit(1000)
  const ships = ((data ?? []) as unknown as Ship[]).filter(s => !s.clients?.is_test)
  const { data: links } = await db.from('loading_links').select('shipment_id, submitted_at, expires_at').not('submitted_at', 'is', null).in('shipment_id', ships.map(s => s.id))
  const due = ships.filter(s => packingNeeds(s, (links ?? []).filter(l => l.shipment_id === s.id)).done)
  if (!due.length) return 0
  const { error } = await db.from('tg_daily_sent').insert({ kind: 'contracts', day: today })
  if (error) return 0

  const text = [
    `📝 Нужен договор — ${due.length}`,
    'Упаковочный лист и инвойс есть',
    ...due.map(s => `\n📦 ${s.container_number ?? 'без номера'}${owned(s.container_type)} · ${s.clients?.name ?? '—'}\n🔗 https://assistant-gamma-one.vercel.app/dashboard/contracts/${s.id}`),
  ].join('\n').slice(0, 4000)
  const { data: staff } = await db.from('profiles').select('telegram_id').eq('role', 'accountant').not('telegram_id', 'is', null)
  let sent = 0
  for (const chat_id of new Set([FINANCE_CHAT, ...(staff ?? []).map(p => p.telegram_id)]))
    if ((await tg('sendMessage', { chat_id, text, link_preview_options: { is_disabled: true } }).catch(() => null))?.ok) sent++
  return sent
}

// Daily 10:00 and 18:00 Almaty (pg_cron): weighed containers still without the client's packing list or invoice.
// The «Растаможка» group gets the whole list both times. In the morning also in private: every admin (director
// included) the whole list, each manager their own without a packing list, each declarant those without an invoice.
// Takes no input; each half of the day is claimed in
// tg_daily_sent before sending, so extra calls send nothing.
export async function POST() {
  const db = createServiceClient()
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Almaty' })
  const contracts = await contractsDue(db, today).catch(e => { console.error('contracts due', e); return 0 })
  // ponytail: 30 days back; older ones without papers are someone's manual cleanup, not a daily reminder.
  const since = new Date(Date.parse(today) - 30 * 864e5).toISOString().slice(0, 10)
  const { data } = await db.from('shipments')
    .select('id, container_number, container_size, container_type, departure_date, manager_id, packing_list, packing_at, invoice_at, invoice_amount, clients(name, manager_id, is_test)')
    .eq('kind', 'shipment').not('weight_tons', 'is', null).is('arrival_date', null).is('delivery_date', null).eq('is_completed', false)
    .gte('departure_date', since)
  const ships = ((data ?? []) as unknown as Ship[]).filter(s => !s.clients?.is_test)
  const { data: links } = await db.from('loading_links').select('shipment_id, submitted_at, expires_at').in('shipment_id', ships.map(s => s.id))
  const rows = ships.map(s => ({ s, n: packingNeeds(s, (links ?? []).filter(l => l.shipment_id === s.id)) })).filter(r => !r.n.done)
  if (!rows.length) return Response.json({ sent: 0, contracts })

  const evening = Number(new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Almaty', hour: '2-digit' })) >= 14
  const { error } = await db.from('tg_daily_sent').insert({ kind: evening ? 'papers-evening' : 'papers', day: today })
  if (error) return Response.json({ sent: 0, already: true, contracts })

  const owner = (s: Ship) => s.manager_id ?? s.clients?.manager_id ?? null
  // The client's upload page for each container (reused while it lives 2+ days), to forward as is.
  const urls = new Map<string, string | null>()
  for (const { s } of rows) urls.set(s.id, await loadingLink(s.id, owner(s) ?? undefined).catch(() => null))
  // Short on purpose: container, client, what is missing, the client's upload link to forward.
  const text = (list: typeof rows) => [
    `📋 Нет документов — ${list.length}`,
    ...list.map(({ s, n }) => [
      '',
      `📦 ${s.container_number ?? 'без номера'}${owned(s.container_type)} · ${s.clients?.name ?? '—'}`,
      `${n.list === 'have' ? '✅' : '❌'} Загрузочный лист`,
      `${n.invoice ? '✅' : '❌'} Инвойс`,
      ...(urls.get(s.id) ? [`🔗 Для клиента: ${urls.get(s.id)}`] : []),
    ].join('\n')),
  ].join('\n').slice(0, 4000)

  let sent = 0
  if ((await tg('sendMessage', { chat_id: RASTAMOZHKA_CHAT, text: text(rows), link_preview_options: { is_disabled: true } }).catch(() => null))?.ok) sent++
  if (evening) return Response.json({ sent, contracts })
  const { data: staff } = await db.from('profiles').select('id, role, telegram_id').in('role', ['admin', 'manager', 'declarant']).not('telegram_id', 'is', null)
  for (const p of staff ?? []) {
    const list = p.role === 'admin' ? rows : p.role === 'manager' ? rows.filter(r => owner(r.s) === p.id && r.n.list !== 'have') : rows.filter(r => !r.n.invoice)
    if (!list.length) continue
    const res = await tg('sendMessage', { chat_id: p.telegram_id, text: text(list), link_preview_options: { is_disabled: true } }).catch(() => null)
    if (res?.ok) sent++
  }
  return Response.json({ sent, contracts })
}
