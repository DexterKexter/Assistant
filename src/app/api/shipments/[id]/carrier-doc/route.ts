import { createClient } from '@/lib/supabase/server'
import { ownerCode } from '@/lib/cargo-requests'
import { tgSendFile } from '@/lib/telegram'

// Carrier groups read English: the KZ border crossing by its Latin name.
const BORDER: Record<string, string> = { 'Актау Порт': 'Aktau Port', 'Алтынколь': 'Altynkol', 'Сары-агаш': 'Saryagash', 'Темир-Баба': 'Temir-Baba' }

// An invoice or packing list attached to a shipment is posted to its carrier's Telegram group as it is, one file.
// When it replaces one sent before, the caption says so: the carrier must drop the old file.
// replaces: from the caller (it knows what was there before a multi-file upload); otherwise an earlier
// invoice / packing list file of this shipment counts. User session: RLS decides who may read the shipment and carrier.
export async function POST(req: Request, ctx: RouteContext<'/api/shipments/[id]/carrier-doc'>) {
  const { id } = await ctx.params
  const { url, replaces } = await req.json() as { url: string; replaces?: boolean }
  const supabase = await createClient()
  const { data: s } = await supabase.from('shipments').select('container_number, container_type, for_sale, destination_station, excel_files, carrier:carriers(telegram_chat_id)').eq('id', id).maybeSingle()
  // Only a file that really belongs to this shipment, so the route can't be used to relay arbitrary URLs.
  if (!s || !(s.excel_files as string[] | null)?.includes(url)) return new Response('not found', { status: 404 })
  const chat = (s.carrier as unknown as { telegram_chat_id: number | null } | null)?.telegram_chat_id
  if (!chat) return Response.json({ sent: false })

  const file = await fetch(url)
  if (!file.ok) return new Response('file not found', { status: 502 })
  const ext = new URL(url).pathname.match(/\.\w+$/)?.[0].toLowerCase() ?? ''
  const files = s.excel_files as string[]
  const update = typeof replaces === 'boolean' ? replaces : files.slice(0, files.indexOf(url)).some(u => /_(invoice|excel)_/i.test(u))
  const name = `Packing List-Invoice ${s.container_number ?? ''}${update ? ' UPDATED' : ''}`.trim()
  const border = s.destination_station && (BORDER[s.destination_station] ?? s.destination_station)
  const caption = [
    update ? `🔄 UPDATED Packing List/Invoice ${s.container_number ?? ''}`.trim() : `📦 Packing List/Invoice ${s.container_number ?? ''}`.trim(),
    update && '⚠️ The previous file is no longer valid — please use this one.',
    [ownerCode(s.container_type, s.for_sale), border && `Border: ${border}`].filter(Boolean).join(' · ')].filter(Boolean).join('\n')
  const res = await tgSendFile(chat, name + ext, new Uint8Array(await file.arrayBuffer()), caption)
  return Response.json({ sent: res.ok })
}
