import { createClient } from '@/lib/supabase/client'

// The client's packing-list link for a shipment (/load/<token>): reuses one that still lives 2+ days, otherwise makes a new one.
export async function loadingLink(shipmentId: string): Promise<{ url: string } | { error: string }> {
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
