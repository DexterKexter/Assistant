import { createClient } from '@/lib/supabase/server'
import { AUTO_EVENTS, autoPhotos, autoText, sendAuto, type AutoEvent, type AutoShip } from '@/lib/auto-notify'

// The «Авто» page saved something: tell the «Авто перевозка» group. The text is built here from the saved shipment;
// the browser only names the shipment and the event.
export async function POST(req: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Войдите в систему' }, { status: 401 })
  const { data: me } = await supabase.from('profiles').select('role, full_name').eq('id', user.id).single()
  if (!me || !['admin', 'manager', 'auto'].includes(me.role)) return Response.json({ error: 'Нет доступа' }, { status: 403 })

  const { id, event } = (await req.json()) as { id: string; event: AutoEvent }
  if (!AUTO_EVENTS.includes(event) || event === 'need') return Response.json({ error: 'Неизвестное событие' }, { status: 400 })
  const { data: s } = await supabase.from('shipments')
    .select('container_number, container_size, destination_station, destination_city, truck_number, truck_driver, truck_date, delivery_date, photos, clients(name, is_test)').eq('id', id).maybeSingle()
  if (!s) return Response.json({ error: 'Перевозка не найдена' }, { status: 404 })
  const client = s.clients as unknown as { name: string; is_test: boolean | null } | null
  if (client?.is_test) return Response.json({ sent: false })

  // The message replaces the container's previous one, so new photos keep the status reached so far and come with the older photos.
  const status = event !== 'photo' ? event : s.delivery_date ? 'delivered' : s.truck_date ? 'left' : s.truck_number || s.truck_driver ? 'assigned' : 'photo'
  const text = autoText(status, { ...s, client: client?.name ?? null } as AutoShip, me.full_name)
  const res = await sendAuto(id, text, autoPhotos(s.photos))
  if (!res.ok) console.error('tg auto', await res.text())
  return Response.json({ sent: res.ok }, { status: res.ok ? 200 : 502 })
}
