import { createServiceClient } from '@/lib/crm'
import { MAX_FILES, MAX_FILE_MB, isImage, safeName, sheetPatch } from '@/lib/loading-sheet'

// Public: the sender submits the loading sheet. The token is the only access, so the link must exist and be fresh,
// and only the sheet fields + photos/documents of that one shipment can be written.
export async function POST(req: Request, ctx: RouteContext<'/api/load/[token]'>) {
  const { token } = await ctx.params
  const db = createServiceClient()
  const { data: link } = await db.from('loading_links').select('shipment_id, created_by, expires_at, submit_count').eq('token', token).maybeSingle()
  if (!link || new Date(link.expires_at) < new Date()) return Response.json({ error: 'Ссылка недействительна / Link expired' }, { status: 410 })

  const form = await req.formData()
  const text = (k: string) => { const v = form.get(k); return typeof v === 'string' ? v : undefined }
  const r = sheetPatch(Object.fromEntries(['seal_number', 'weighbridge_ticket', 'gross_kg', 'cargo_description'].map(k => [k, text(k)])))
  if ('error' in r) return Response.json({ error: r.error }, { status: 400 })
  const files = form.getAll('files').filter((f): f is File => f instanceof File && f.size > 0)
  if (files.length > MAX_FILES) return Response.json({ error: `Не больше ${MAX_FILES} файлов / Max ${MAX_FILES} files` }, { status: 400 })
  if (files.some(f => f.size > MAX_FILE_MB * 1024 * 1024)) return Response.json({ error: `Файл больше ${MAX_FILE_MB} МБ / File over ${MAX_FILE_MB} MB` }, { status: 400 })
  const notes = text('notes')?.trim().slice(0, 1000)
  if (!Object.keys(r.patch).length && !files.length && !notes) return Response.json({ error: 'Заполните поле или прикрепите файл / Fill a field or attach a file' }, { status: 400 })

  const { data: s } = await db.from('shipments').select('photos, excel_files').eq('id', link.shipment_id).single()
  const photos = [...(s?.photos ?? [])], docs = [...(s?.excel_files ?? [])]
  for (const [i, f] of files.entries()) {
    const path = `${link.shipment_id}/loading/${Date.now()}_${i}_${safeName(f.name)}`
    const { error } = await db.storage.from('shipment-docs').upload(path, f, { contentType: f.type || undefined })
    if (error) return Response.json({ error: 'Не удалось загрузить файл / Upload failed' }, { status: 502 })
    const url = db.storage.from('shipment-docs').getPublicUrl(path).data.publicUrl
    ;(isImage(f.type) ? photos : docs).push(url)
  }

  const { error } = await db.from('shipments').update({
    ...r.patch,
    ...(photos.length !== (s?.photos?.length ?? 0) && { photos }),
    ...(docs.length !== (s?.excel_files?.length ?? 0) && { excel_files: docs }),
  }).eq('id', link.shipment_id)
  if (error) return Response.json({ error: 'Не удалось сохранить / Save failed' }, { status: 500 })
  await db.from('loading_links').update({ submitted_at: new Date().toISOString(), submit_count: link.submit_count + 1 }).eq('token', token)

  // A comment in the shipment tells the team what came in (author = whoever sent the link).
  if (link.created_by) {
    const lines = [
      '📋 Загрузочный лист от отправителя',
      ...Object.entries(r.patch).map(([k, v]) => `${({ seal_number: 'Пломба', weighbridge_ticket: 'Тикет весов', gross_kg: 'Брутто, кг', cargo_description: 'Груз' } as Record<string, string>)[k]}: ${v}`),
      ...(files.length ? [`Файлов: ${files.length}`] : []),
      ...(notes ? [`Комментарий: ${notes}`] : []),
    ]
    await db.from('shipment_comments').insert({ shipment_id: link.shipment_id, author_id: link.created_by, content: lines.join('\n') })
  }
  return Response.json({ ok: true })
}
