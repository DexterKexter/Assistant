import { createClient } from '@/lib/supabase/server'
import { tgSendFile } from '@/lib/telegram'

// An invoice or packing list attached to a shipment is posted to its carrier's Telegram group as «Упаковочный лист».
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
  const ext = new URL(url).pathname.match(/\.\w+$/)?.[0] ?? ''
  const name = `Упаковочный лист ${s.container_number ?? ''}`.trim()
  const res = await tgSendFile(chat, name + ext, new Uint8Array(await file.arrayBuffer()), `📦 ${name}`)
  return Response.json({ sent: res.ok })
}
