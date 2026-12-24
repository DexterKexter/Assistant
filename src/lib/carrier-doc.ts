import type { SupabaseClient } from '@supabase/supabase-js'
import { ownerCode, stationEn } from './cargo-requests'
import { docKind } from './doc-label'
import { tgFail, tgSendFile } from './telegram'

// The carrier's Telegram group gets two papers of a shipment, each file as it is: the client's loading sheet
// (Packing List) and our invoice. Every send is remembered in shipments.carrier_docs, so «UPDATED» is said only
// when that group really got another file of the same paper before, and the site can show what went out.
export type CarrierSent = { url: string; chat: number; at: string }
// note: one line in Russian for the staff member who uploaded — sent, or why not.
export type CarrierResult = { url: string; sent: boolean; note: string }

export const carrierPaper = (url: string) => (({ invoice: 'Invoice', list: 'Packing List', excel: 'Packing List' }) as Record<string, string>)[docKind(url) ?? '']

// Carrier groups read English only: a border station without a Latin name is left out rather than sent in Cyrillic.
export const borderEn = (station?: string | null) => { const en = station ? stationEn(station) : ''; return /^[\x20-\x7e]+$/.test(en) ? en : '' }

export function carrierCaption(s: { container_number?: string | null; container_type?: string | null; for_sale?: boolean | null; destination_station?: string | null }, paper: string, update: boolean) {
  const title = `${paper} ${s.container_number ?? ''}`.trim(), border = borderEn(s.destination_station)
  return {
    name: update ? `${title} UPDATED` : title,
    caption: [
      update ? `🔄 UPDATED ${title}` : `📦 ${title}`,
      update && `⚠️ The previous ${paper.toLowerCase()} is no longer valid — please use this one.`,
      [ownerCode(s.container_type, s.for_sale), border && `Border: ${border}`].filter(Boolean).join(' · '),
    ].filter(Boolean).join('\n'),
  }
}

type Row = Parameters<typeof carrierCaption>[0] & { excel_files: string[] | null; carrier_docs?: CarrierSent[] | null; carrier: { name: string; telegram_chat_id: number | null } | null }

// Sends the given files of one shipment (already in its excel_files) to its carrier's group. Never throws.
export async function sendToCarrier(db: SupabaseClient, shipmentId: string, urls: string[]): Promise<CarrierResult[]> {
  if (!urls.length) return []
  const cols = 'container_number, container_type, for_sale, destination_station, excel_files, carrier:carriers(name, telegram_chat_id)'
  // carrier_docs comes with a migration: until it is applied files still go out, only nothing is remembered (and nothing is «UPDATED»).
  const s = ((await db.from('shipments').select(`${cols}, carrier_docs`).eq('id', shipmentId).maybeSingle()).data
    ?? (await db.from('shipments').select(cols).eq('id', shipmentId).maybeSingle()).data) as unknown as Row | null
  const chat = Number(s?.carrier?.telegram_chat_id) || 0
  const before = Array.isArray(s?.carrier_docs) ? s.carrier_docs : [], sent: CarrierSent[] = []
  const out: CarrierResult[] = []
  for (const url of urls) {
    const paper = carrierPaper(url)
    const no = (why: string) => { out.push({ url, sent: false, note: `Перевозчику не отправлено: ${why}` }) }
    if (!s || !paper || !s.excel_files?.includes(url)) { no('файла нет в документах перевозки'); continue }
    if (!s.carrier) { no('в перевозке не указан перевозчик'); continue }
    if (!chat) { no(`у перевозчика «${s.carrier.name}» нет группы в Telegram`); continue }
    // Files uploaded together do not replace each other: only what the group had before this call counts.
    const { name, caption } = carrierCaption(s, paper, before.some(d => Number(d.chat) === chat && d.url !== url && carrierPaper(d.url) === paper))
    let error = ''
    try {
      const file = await fetch(url)
      if (!file.ok) { no('файл не открылся'); continue }
      const res = await tgSendFile(chat, name + (new URL(url).pathname.match(/\.\w+$/)?.[0].toLowerCase() ?? ''), new Uint8Array(await file.arrayBuffer()), caption)
      if (!res.ok) error = `${res.status} ${((await res.json().catch(() => null)) as { description?: string } | null)?.description ?? ''}`.trim()
    } catch (e) { error = (e as Error).message }
    if (error) { await tgFail('sendDocument', chat, error, caption); no(`Telegram не принял файл (${error})`); continue }
    sent.push({ url, chat, at: new Date().toISOString() })
    const lost = s.destination_station && !borderEn(s.destination_station)
    out.push({ url, sent: true, note: `Отправлено перевозчику «${s.carrier.name}»${lost ? ` — без границы в подписи: у «${s.destination_station}» нет английского названия` : ''}` })
  }
  // ponytail: read-then-write; two uploads for one shipment in the same second can lose an entry — a jsonb || RPC if it shows up.
  if (sent.length && s && 'carrier_docs' in s) {
    const { error } = await db.from('shipments').update({ carrier_docs: [...before, ...sent] }).eq('id', shipmentId)
    if (error) console.error('carrier_docs not saved', shipmentId, error.message)
  }
  return out
}
