import { createClient } from '@/lib/supabase/client'

// The client's packing-list link for a shipment (/load/<token>): reuses one that still lives 2+ days, otherwise makes a new one.
// Two calls at once (a double click, an effect run twice) share one request: each used to see «no link yet» and both made one.
const running = new Map<string, Promise<{ url: string } | { error: string }>>()
export function loadingLink(shipmentId: string) {
  const p = running.get(shipmentId) ?? make(shipmentId).finally(() => running.delete(shipmentId))
  running.set(shipmentId, p)
  return p
}
async function make(shipmentId: string): Promise<{ url: string } | { error: string }> {
  const db = createClient()
  const { data: fresh } = await db.from('loading_links').select('token').eq('shipment_id', shipmentId)
    .gt('expires_at', new Date(Date.now() + 2 * 86400e3).toISOString()).order('created_at', { ascending: false }).limit(1).maybeSingle()
  let token = fresh?.token
  if (!token) {
    token = crypto.randomUUID().replace(/-/g, '')
    const { data: { user } } = await db.auth.getUser()
    const { error } = await db.from('loading_links').insert({ token, shipment_id: shipmentId, created_by: user?.id })
    if (error) return { error: error.message }
  }
  return { url: `${location.origin}/load/${token}` }
}
