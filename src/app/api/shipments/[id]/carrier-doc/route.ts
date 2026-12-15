import { createClient } from '@/lib/supabase/server'
import { toEnglish } from '@/lib/english-doc'
import { tgSendFile } from '@/lib/telegram'

export const maxDuration = 120 // the translation

// An invoice or packing list attached to a shipment is posted to its carrier's Telegram group as «Packing list», with an English copy.
// User session: RLS decides who may read the shipment and carrier.
export async function POST(req: Request, ctx: RouteContext<'/api/shipments/[id]/carrier-doc'>) {
  const { id } = await ctx.params
  const { url } = await req.json()
  const supabase = await createClient()
  const { data: s } = await supabase.from('shipments').select('container_number, excel_files, carrier:carriers(telegram_chat_id)').eq('id', id).maybeSingle()
  // Only a file that really belongs to this shipment, so the route can't be used to relay arbitrary URLs.
  if (!s || !(s.excel_files as string[] | null)?.includes(url)) return new Response('not found', { status: 404 })
  const chat = (s.carrier as unknown as { telegram_chat_id: number | null } | null)?.telegram_chat_id
  if (!chat) return Response.json({ sent: false })

  const file = await fetch(url)
  if (!file.ok) return new Response('file not found', { status: 502 })
  const original = { ext: new URL(url).pathname.match(/\.\w+$/)?.[0].toLowerCase() ?? '', bytes: new Uint8Array(await file.arrayBuffer()) }
  // Not translated (an old .xls, the model is down): the carrier still gets the paper, as it is.
  const doc = (await toEnglish(original.bytes, original.ext).catch(e => { console.error('carrier doc in English', e); return null })) ?? original
  const name = `Packing list ${s.container_number ?? ''}`.trim()
  // A PDF or photo is rebuilt as an .xlsx table: the carrier gets the original first, the English table after it.
  if (doc.ext !== original.ext) await tgSendFile(chat, name + original.ext, original.bytes, `📦 ${name}`)
  const res = await tgSendFile(chat, name + (doc.ext !== original.ext ? ' (English)' : '') + doc.ext, doc.bytes, doc.ext !== original.ext ? `🇬🇧 ${name} — English` : `📦 ${name}`)
  return Response.json({ sent: res.ok })
}
