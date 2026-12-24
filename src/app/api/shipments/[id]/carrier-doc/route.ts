import { createClient } from '@/lib/supabase/server'
import { sendToCarrier, type CarrierSent } from '@/lib/carrier-doc'

// «Отправить перевозчику» for one file of a shipment (an invoice or a packing list already in its documents).
// Uploads send by themselves (see toDeclarants): this is the button for «send now / once more» — the carrier was set
// later, the group was linked later, Telegram refused the first time. Hence resend: without it nothing goes out twice,
// the answer only says whether the file is on record as sent.
// User session: RLS decides who may read the shipment and its carrier.
export async function POST(req: Request, ctx: RouteContext<'/api/shipments/[id]/carrier-doc'>) {
  const { id } = await ctx.params
  const { url, resend } = await req.json() as { url: string; resend?: boolean }
  const db = await createClient()
  // A file goes out to another company's group: staff only (the roles that may attach papers), never a client's login.
  const { data: role } = await db.rpc('get_user_role')
  if (!['admin', 'manager', 'accountant', 'declarant', 'auto'].includes(role as string)) return new Response('forbidden', { status: 403 })
  if (resend) {
    const [r] = await sendToCarrier(db, id, [url])
    return Response.json({ ...r, at: r.sent ? new Date().toISOString() : null })
  }
  const { data: s } = await db.from('shipments').select('carrier_docs').eq('id', id).maybeSingle()
  return Response.json({ sent: ((s?.carrier_docs ?? []) as CarrierSent[]).some(d => d.url === url) })
}
