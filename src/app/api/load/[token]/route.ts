import { createServiceClient } from '@/lib/crm'
import { tg } from '@/lib/telegram'
import { MAX_FILES, MAX_FILE_MB, cleanItems, isImage, itemsTotal, safeName } from '@/lib/loading-sheet'

// Public: the client submits the packing list. The token is the only access, so the link must exist and be fresh,
// and only the packing list + photos/documents of that one shipment can be written.
export async function POST(req: Request, ctx: RouteContext<'/api/load/[token]'>) {
  const { token } = await ctx.params
  const db = createServiceClient()
  const { data: link } = await db.from('loading_links').select('shipment_id, created_by, expires_at, submit_count').eq('token', token).maybeSingle()
  if (!link || new Date(link.expires_at) < new Date()) return Response.json({ error: 'Ссылка недействительна · Link expired' }, { status: 410 })

  const form = await req.formData()
  const text = (k: string) => { const v = form.get(k); return typeof v === 'string' ? v : undefined }
  let raw: unknown = []
  try { raw = JSON.parse(text('items') || '[]') } catch { return Response.json({ error: 'Неверные строки · Bad rows' }, { status: 400 }) }
  const r = cleanItems(raw)
  if ('error' in r) return Response.json({ error: r.error }, { status: 400 })
  const files = form.getAll('files').filter((f): f is File => f instanceof File && f.size > 0)
  if (files.length > MAX_FILES) return Response.json({ error: `Не больше ${MAX_FILES} файлов · Max ${MAX_FILES} files` }, { status: 400 })
  if (files.some(f => f.size > MAX_FILE_MB * 1024 * 1024)) return Response.json({ error: `Файл больше ${MAX_FILE_MB} МБ · File over ${MAX_FILE_MB} MB` }, { status: 400 })
  const notes = text('notes')?.trim().slice(0, 1000)
  if (!r.items.length && !files.length && !notes) return Response.json({ error: 'Добавьте строки или файл · Add rows or a file' }, { status: 400 })

  const { data: s } = await db.from('shipments').select('photos, excel_files').eq('id', link.shipment_id).single()
  const photos = [...(s?.photos ?? [])], docs = [...(s?.excel_files ?? [])]
  for (const [i, f] of files.entries()) {
    const path = `${link.shipment_id}/loading/${Date.now()}_${i}_${safeName(f.name)}`
    const { error } = await db.storage.from('shipment-docs').upload(path, f, { contentType: f.type || undefined })
    if (error) return Response.json({ error: 'Не удалось загрузить файл · Upload failed' }, { status: 502 })
    const url = db.storage.from('shipment-docs').getPublicUrl(path).data.publicUrl
    ;(isImage(f.type) ? photos : docs).push(url)
  }

  const { error } = await db.from('shipments').update({
    // The client sends the whole list each time, so it replaces the previous one.
    ...(r.items.length && { packing_list: r.items }),
    ...(photos.length !== (s?.photos?.length ?? 0) && { photos }),
    ...(docs.length !== (s?.excel_files?.length ?? 0) && { excel_files: docs }),
  }).eq('id', link.shipment_id)
  if (error) return Response.json({ error: 'Не удалось сохранить · Save failed' }, { status: 500 })
  await db.from('loading_links').update({ submitted_at: new Date().toISOString(), submit_count: link.submit_count + 1 }).eq('token', token)

  // A comment in the shipment tells the team what came in (author = whoever sent the link).
  if (link.created_by) {
    const t = itemsTotal(r.items)
    const lines = [
      '📋 Загрузочный лист от клиента',
      ...(r.items.length ? [`Позиций: ${t.rows} · мест: ${t.qty.toLocaleString('ru-RU')}${t.weight ? ` · ${t.weight.toLocaleString('ru-RU')} кг` : ''}`] : []),
      ...(files.length ? [`Файлов: ${files.length}`] : []),
      ...(notes ? [`Комментарий: ${notes}`] : []),
    ]
    await db.from('shipment_comments').insert({ shipment_id: link.shipment_id, author_id: link.created_by, content: lines.join('\n') })
  }
  await toDeclarants(db, link.shipment_id, r.items, files.length, link.submit_count > 0)
  return Response.json({ ok: true })
}

// The packing list is what a customs declaration is made from: open the card on «Таможня» (declarant_request_at)
// and tell every declarant in Telegram. A resubmitted list says «обновлён» and reopens a card already marked ready.
async function toDeclarants(db: ReturnType<typeof createServiceClient>, shipmentId: string, items: Parameters<typeof itemsTotal>[0], files: number, again: boolean) {
  const { data: s } = await db.from('shipments')
    .update({ declarant_request_at: new Date().toISOString(), declaration_at: null })
    .eq('id', shipmentId).select('container_number, container_size, origin, destination_station, destination_city, cargo_description, clients(name)').single()
  const { data: people } = await db.from('profiles').select('telegram_id').eq('role', 'declarant').not('telegram_id', 'is', null)
  if (!s || !people?.length) return
  const t = itemsTotal(items)
  const text = [
    `📋 Загрузочный лист ${again ? 'обновлён' : 'пришёл'} — ${s.container_number || 'без номера'}${s.container_size ? ` (${s.container_size}')` : ''}`,
    `Клиент: ${(s.clients as unknown as { name: string } | null)?.name ?? '—'}`,
    `Маршрут: ${[s.origin, s.destination_station, s.destination_city].filter(Boolean).join(' → ') || '—'}`,
    ...(s.cargo_description ? [`Груз: ${s.cargo_description}`] : []),
    ...(items.length ? [`Позиций: ${t.rows} · мест: ${t.qty.toLocaleString('ru-RU')}${t.weight ? ` · ${t.weight.toLocaleString('ru-RU')} кг` : ''}`] : []),
    ...(files ? [`Файлов: ${files}`] : []),
    '',
    'Нужно подготовить декларацию · карточка на сайте → Таможня',
  ].join('\n')
  for (const p of people) await tg('sendMessage', { chat_id: p.telegram_id, text }).catch(() => {})
}
