import { createClient } from '@/lib/supabase/server'
import { deliverContract } from '@/lib/crm-notify'

// «Отправить клиенту» on the contract page: staff who see contracts send the PDF link to the typed WhatsApp number.
export async function POST(req: Request, ctx: RouteContext<'/api/shipments/[id]/contract-send'>) {
  const supabase = await createClient()
  const { data: role } = await supabase.rpc('get_user_role')
  if (!['admin', 'manager', 'accountant'].includes(role)) return new Response('forbidden', { status: 403 })
  const { id } = await ctx.params
  const { phone } = await req.json()
  const r = await deliverContract(id, String(phone ?? ''))
  return Response.json(r, { status: r.ok ? 200 : 400 })
}
