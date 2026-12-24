import { createServiceClient } from '@/lib/crm'
import { tg } from '@/lib/telegram'
import { RASTAMOZHKA_CHAT, releaseButton, reminderText, toShip } from '@/lib/release-ok'

// Daily (pg_cron, 09:00 Almaty): released containers with no «Добро» yet get a reminder in «Растаможка».
export async function POST() {
  const db = createServiceClient()
  const { data } = await db.from('shipments')
    .select('id, container_number, container_size, container_type, destination_station, destination_city, gross_kg, release_date, client:clients(name, is_test), recipient:recipients(name)')
    .not('release_date', 'is', null).is('release_ok_at', null).is('truck_date', null).not('is_completed', 'is', true)
    .limit(200)
  let sent = 0
  const today = Date.now()
  type Row = { id: string; container_number: string | null; container_size: number | null; container_type: string | null; destination_station: string | null; destination_city: string | null; gross_kg: number | null; release_date: string; client: { name: string; is_test: boolean | null } | null; recipient: { name: string } | null }
  for (const r of (data ?? []) as unknown as Row[]) {
    if (r.client?.is_test) continue
    const days = Math.floor((today - Date.parse(r.release_date)) / 864e5)
    const res = await tg('sendMessage', { chat_id: RASTAMOZHKA_CHAT, text: reminderText(toShip(r), days), reply_markup: releaseButton(r.id) })
    if (res.ok) sent++
  }
  return Response.json({ sent })
}
