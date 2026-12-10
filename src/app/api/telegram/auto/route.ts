import { createClient } from '@/lib/supabase/server'
import { tg } from '@/lib/telegram'
import { AUTO_CHAT, AUTO_EVENTS, autoText, type AutoEvent, type AutoShip } from '@/lib/auto-notify'

// The «Авто» page saved something: tell the «Авто перевозка» group. The text is built here from the saved shipment;
// the browser only names the shipment, the event and which of its photos are new.
export async function POST(req: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Войдите в систему' }, { status: 401 })
  const { data: me } = await supabase.from('profiles').select('role, full_name').eq('id', user.id).single()
  if (!me || !['admin', 'manager', 'auto'].includes(me.role)) return Response.json({ error: 'Нет доступа' }, { status: 403 })

  const { id, event, photos } = (await req.json()) as { id: string; event: AutoEvent; photos?: unknown }
  if (!AUTO_EVENTS.includes(event) || event === 'need') return Response.json({ error: 'Неизвестное событие' }, { status: 400 })
  const { data: s } = await supabase.from('shipments')
    .select('container_number, container_size, destination_station, destination_city, truck_number, truck_driver, truck_date, delivery_date, photos, clients(name, is_test)').eq('id', id).maybeSingle()
  if (!s) return Response.json({ error: 'Перевозка не найдена' }, { status: 404 })
  const client = s.clients as unknown as { name: string; is_test: boolean | null } | null
  if (client?.is_test) return Response.json({ sent: false })

  const text = autoText(event, { ...s, client: client?.name ?? null } as AutoShip, me.full_name)
  // Only photos that really are this shipment's truck photos; an album holds at most 10.
  const urls = event === 'photo' && Array.isArray(photos) ? ((s.photos ?? []) as string[]).filter(u => u.includes(`/${id}/truck/`) && photos.includes(u)).slice(0, 10) : []
  if (event === 'photo' && !urls.length) return Response.json({ error: 'Фото не найдены' }, { status: 400 })
  const res = await (urls.length > 1
    ? tg('sendMediaGroup', { chat_id: AUTO_CHAT, media: urls.map((media, i) => ({ type: 'photo', media, ...(i === 0 && { caption: text }) })) })
    : urls.length ? tg('sendPhoto', { chat_id: AUTO_CHAT, photo: urls[0], caption: text })
    : tg('sendMessage', { chat_id: AUTO_CHAT, text }))
  if (!res.ok) console.error('tg auto', await res.text())
  return Response.json({ sent: res.ok }, { status: res.ok ? 200 : 502 })
}
