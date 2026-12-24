import { createServiceClient } from '@/lib/crm'
import { claimDay, releaseDay, tgText } from '@/lib/telegram'
import { lateDays, packingNeeds } from '@/lib/packing-status'
import { FINANCE_CHAT } from '@/lib/finance-notify'
import { NOT_RF } from '@/lib/contract'
import { owned } from '@/lib/cargo-requests'
import { fmtDate } from '@/lib/utils'

type Ship = {
  id: string; container_number: string | null; container_size: number | null; container_type: string | null; weight_tons: number | null; departure_date: string | null
  arrival_date: string | null; customs_date: string | null; release_date: string | null; manager_id: string | null
  packing_list: unknown[] | null; packing_at: string | null; invoice_at: string | null; excel_files: string[] | null
  clients: { name: string; manager_id: string | null; is_test: boolean | null } | null
}

const RASTAMOZHKA_CHAT = -1006035003727
const NO_PREVIEW = { link_preview_options: { is_disabled: true } }

// Our invoice is ready, the contract is not: once a day to the «Финансы» group and to every accountant in private,
// until the contract is made on the site, uploaded or marked. The day counts as done only when the group got it.
async function contractsDue(db: ReturnType<typeof createServiceClient>, today: string) {
  const { data } = await db.from('shipments')
    .select('id, container_number, container_type, packing_list, packing_at, invoice_at, excel_files, clients(name, is_test)')
    .not('destination_city', 'is', null).not('destination_city', 'in', NOT_RF) // Russia only, as on «Договоры»
    .eq('kind', 'shipment').is('contract_pdf', null).is('contract_at', null).is('contract->>draft_pdf', null).is('delivery_date', null).eq('is_completed', false).limit(1000)
  const ships = ((data ?? []) as unknown as Ship[]).filter(s => !s.clients?.is_test)
  const { data: links } = await db.from('loading_links').select('shipment_id, submitted_at, expires_at').not('submitted_at', 'is', null).in('shipment_id', ships.map(s => s.id))
  const due = ships.map(s => ({ s, n: packingNeeds(s, (links ?? []).filter(l => l.shipment_id === s.id)) })).filter(r => r.n.done)
  if (!due.length || !(await claimDay('contracts', today))) return 0

  const text = [
    `📝 Нужен договор — ${due.length}`,
    'Инвойс готов',
    // The loading sheet comes from the client and may still be missing: the accountant has no goods list then.
    ...due.map(({ s, n }) => `\n📦 ${s.container_number ?? 'без номера'}${owned(s.container_type)} · ${s.clients?.name ?? '—'}${n.list === 'have' ? '' : '\n⚠️ Загрузочного листа от клиента нет'}\n🔗 https://crm.sti-cargo.com/dashboard/contracts/${s.id}`),
  ].join('\n')
  if (!(await tgText(FINANCE_CHAT, text, NO_PREVIEW)).ok) { await releaseDay('contracts', today); return 0 }
  const { data: staff } = await db.from('profiles').select('telegram_id').eq('role', 'accountant').not('telegram_id', 'is', null)
  let sent = 1
  for (const chat_id of new Set((staff ?? []).map(p => p.telegram_id as number))) if ((await tgText(chat_id, text, NO_PREVIEW)).ok) sent++
  return sent
}

// Daily 10:00 and 18:00 Almaty (pg_cron): the containers «Списки» shows as open (dashboard/packing/page.tsx) — not
// delivered, weighed or with the loading sheet, no invoice yet. The loading sheet comes from the client, the invoice
// is made by us from it. Those at the border or at customs go first: their papers are needed now.
// The «Растаможка» group gets the whole list both times. In the morning also in private: every admin (director
// included) the whole list, each manager their own still without the client's sheet, each declarant those whose sheet
// is in and the invoice is ours to make. Takes no input; each half of the day is claimed in tg_daily_sent before
// sending and given back if the group did not get it, so extra calls send nothing and the next one retries.
export async function POST() {
  const db = createServiceClient()
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Almaty' })
  const contracts = await contractsDue(db, today).catch(e => { console.error('contracts due', e); return 0 })
  const { data } = await db.from('shipments')
    .select('id, container_number, container_size, container_type, weight_tons, departure_date, arrival_date, customs_date, release_date, manager_id, packing_list, packing_at, invoice_at, excel_files, clients(name, manager_id, is_test)')
    .eq('kind', 'shipment').is('delivery_date', null)
    .or('weight_tons.gt.0,packing_list.not.is.null,packing_at.not.is.null,invoice_at.not.is.null,declarant_request_at.not.is.null').limit(1000)
  const ships = ((data ?? []) as unknown as Ship[]).filter(s => !s.clients?.is_test)
  const { data: links } = await db.from('loading_links').select('shipment_id, submitted_at, expires_at, token').in('shipment_id', ships.map(s => s.id))
  const atBorder = (s: Ship) => !s.release_date && !!(s.customs_date || s.arrival_date)
  const late = (s: Ship) => lateDays(s.departure_date, false, today)
  const rows = ships.map(s => ({ s, n: packingNeeds(s, (links ?? []).filter(l => l.shipment_id === s.id)) }))
    .filter(r => !r.n.done && (Number(r.s.weight_tons) > 0 || r.n.list === 'have'))
    .sort((a, b) => Number(atBorder(b.s)) - Number(atBorder(a.s)) || late(b.s) - late(a.s))
  if (!rows.length) return Response.json({ sent: 0, contracts })

  const evening = Number(new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Almaty', hour: '2-digit' })) >= 14
  const kind = evening ? 'papers-evening' : 'papers'
  if (!(await claimDay(kind, today))) return Response.json({ sent: 0, already: true, contracts })

  const owner = (s: Ship) => s.manager_id ?? s.clients?.manager_id ?? null
  // The client's upload page, to forward as is — only a link that already lives 2+ days more. The digest makes no link
  // itself: a link means «asked» on «Списки», and nobody has sent this one to the client.
  const urls = new Map<string, string>()
  const soon = Date.now() + 2 * 864e5
  for (const l of [...(links ?? [])].sort((a, b) => a.expires_at.localeCompare(b.expires_at))) if (Date.parse(l.expires_at) > soon) urls.set(l.shipment_id, `https://sti-cargo.com/load/${l.token}`)
  // Short on purpose: container, client, what is missing and from whom, the client's upload link to forward.
  const text = (list: typeof rows) => [
    `📋 Нет документов — ${list.length}`,
    `Ждём лист от клиента — ${list.filter(r => r.n.list !== 'have').length} · Нужен наш инвойс — ${list.filter(r => r.n.list === 'have').length}`,
    ...list.map(({ s, n }) => [
      '',
      `📦 ${s.container_number ?? 'без номера'}${owned(s.container_type)} · ${s.clients?.name ?? '—'}`,
      ...(atBorder(s) ? [s.customs_date ? `🛃 На таможне с ${fmtDate(s.customs_date)}` : `🇰🇿 На границе с ${fmtDate(s.arrival_date)}`] : []),
      ...(n.list === 'have'
        ? ['✅ Загрузочный лист от клиента есть', '❌ Инвойс — делаем мы']
        : ['❌ Загрузочный лист — ждём от клиента', '⏳ Инвойс — сделаем после листа']),
      ...(n.list === 'have' ? [] : [urls.has(s.id) ? `🔗 Для клиента: ${urls.get(s.id)}` : '🔗 Ссылки для клиента нет — запросите лист в «Списках»']),
    ].join('\n')),
  ].join('\n')

  const group = await tgText(RASTAMOZHKA_CHAT, text(rows), NO_PREVIEW)
  if (!group.ok) { await releaseDay(kind, today); return Response.json({ sent: 0, error: group.error, contracts }, { status: 502 }) }
  let sent = 1
  if (evening) return Response.json({ sent, contracts })
  const { data: staff } = await db.from('profiles').select('id, role, telegram_id').in('role', ['admin', 'manager', 'declarant']).not('telegram_id', 'is', null)
  for (const p of staff ?? []) {
    const list = p.role === 'admin' ? rows : p.role === 'manager' ? rows.filter(r => owner(r.s) === p.id && r.n.list !== 'have') : rows.filter(r => r.n.list === 'have')
    if (list.length && (await tgText(p.telegram_id, text(list), NO_PREVIEW)).ok) sent++
  }
  return Response.json({ sent, contracts })
}
