import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/crm'
import { deliverNotification, packingListReceivedAt } from '@/lib/crm-notify'

// «Загрузочный лист» button: GET — has the client sent the packing list; POST — send the link to the client's WhatsApp.
async function staff() {
  const { data: role } = await (await createClient()).rpc('get_user_role')
  return role === 'admin' || role === 'manager'
}

export async function GET(req: Request) {
  const shipmentId = new URL(req.url).searchParams.get('shipmentId')
  if (!shipmentId) return new Response('bad request', { status: 400 })
  if (!(await staff())) return new Response('forbidden', { status: 403 })
  return Response.json({ receivedAt: await packingListReceivedAt(shipmentId) })
}

export async function POST(req: Request) {
  const { shipmentId, force } = await req.json().catch(() => ({}))
  if (typeof shipmentId !== 'string') return new Response('bad request', { status: 400 })
  if (!(await staff())) return new Response('forbidden', { status: 403 })

  const result = await deliverNotification(shipmentId, 'packing_list', false, force === true)
  if (!result.ok) return new Response(result.error, { status: 422 })
  // Sent by hand: the automatic one after weighing must not repeat it.
  await createServiceClient().from('crm_notifications')
    .upsert({ shipment_id: shipmentId, event: 'packing_list', status: 'sent', send_after: new Date().toISOString(), sent_at: new Date().toISOString(), error: null }, { onConflict: 'shipment_id,event' })
  return Response.json({ ok: true })
}
