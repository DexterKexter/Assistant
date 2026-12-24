import { createServiceClient } from '@/lib/crm'
import { toDeclarants } from '@/lib/declarants'
import { MAX_FILES, MAX_FILE_MB, cleanItems, clientName, isImage, itemsTotal, listText } from '@/lib/loading-sheet'

// Public: the client submits the loading sheet. The token is the only access, so the link must exist and be fresh,
// and only the packing list + photos/documents of that one shipment can be written.
// Files come first, one request each (the host refuses a request body over ~4.5 MB, so files never travel together):
//   file + kind=list  → the loading sheet as a file (photo, PDF, Excel, Word): files/<time>_list_<name>, shown as «Упаковочный лист»
//   file + kind=photo → a cargo photo: loading/<time>_<name>
// Such a request only puts the file into storage and returns its url. The last request carries the rows, the note and those urls,
// and that one changes the shipment and tells the team.
// The loading sheet is the client's paper, the invoice is ours: nothing sent here is an invoice, sets invoice_at or asks for a declaration.
export async function POST(req: Request, ctx: RouteContext<'/api/load/[token]'>) {
  const { token } = await ctx.params
  const db = createServiceClient()
  const { data: link } = await db.from('loading_links').select('shipment_id, created_by, expires_at, submit_count').eq('token', token).maybeSingle()
  if (!link || new Date(link.expires_at) < new Date()) return Response.json({ error: 'Ссылка недействительна · Link expired' }, { status: 410 })

  const form = await req.formData()
  const text = (k: string) => { const v = form.get(k); return typeof v === 'string' ? v : undefined }
  // A page opened before this version still sends the files inside this request: have it reloaded rather than drop them silently.
  if (form.has('files') || form.has('invoice')) return Response.json({ error: 'Страница устарела — обновите её и отправьте ещё раз · Please reload the page and send again' }, { status: 409 })
  const f = form.get('file')
  if (f instanceof File) {
    const list = form.get('kind') === 'list'
    if (!f.size) return Response.json({ error: 'Нет файла · No file' }, { status: 400 })
    if (f.size > MAX_FILE_MB * 1024 * 1024) return Response.json({ error: `Файл больше ${MAX_FILE_MB} МБ · File over ${MAX_FILE_MB} MB` }, { status: 400 })
    if (!list && !isImage(f.type)) return Response.json({ error: 'Сюда только фото · Photos only here' }, { status: 400 })
    const dir = `${link.shipment_id}/${list ? 'files' : 'loading'}`, name = clientName(f.name), bucket = db.storage.from('shipment-docs')
    // The same file sent again (the client reopened the link and attached everything once more) is not stored twice.
    // ponytail: same name + same size; a re-encoded copy of a photo slips through — compare a content hash if that shows up.
    const tag = list ? /^\d+_list_/ : /^\d+_(\d+_)?/ // our prefix before the client's file name (older cargo photos carry an index too)
    const { data: there } = await bucket.list(dir, { limit: 1000, sortBy: { column: 'created_at', order: 'desc' } })
    // The link is public: it cannot be used to fill the storage without end.
    if ((there?.length ?? 0) >= 300) return Response.json({ error: 'Слишком много файлов — напишите менеджеру · Too many files, contact your manager' }, { status: 400 })
    const same = there?.find(o => o.metadata?.size === f.size && tag.test(o.name) && o.name.replace(tag, '').replace(/_/g, '-') === name)
    const path = `${dir}/${same?.name ?? `${Date.now()}_${list ? 'list_' : ''}${name}`}`
    if (!same) {
      const { error } = await bucket.upload(path, f, { contentType: f.type || undefined })
      if (error) return Response.json({ error: 'Не удалось загрузить файл · Upload failed' }, { status: 502 })
    }
    return Response.json({ url: bucket.getPublicUrl(path).data.publicUrl })
  }

  let raw: unknown = [], sent: unknown[] = [[], []]
  try { raw = JSON.parse(text('items') || '[]'); sent = [JSON.parse(text('list_files') || '[]'), JSON.parse(text('photos') || '[]')] } catch { return Response.json({ error: 'Неверные строки · Bad rows' }, { status: 400 }) }
  const r = cleanItems(raw)
  if ('error' in r) return Response.json({ error: r.error }, { status: 400 })
  // Only files stored above for this shipment: the sheet under files/<time>_list_…, cargo photos under loading/.
  const base = db.storage.from('shipment-docs').getPublicUrl(`${link.shipment_id}/`).data.publicUrl
  const urls = (v: unknown, re: RegExp) => [...new Set(Array.isArray(v) ? v : [])].filter((u): u is string => typeof u === 'string' && u.startsWith(base) && re.test(u.slice(base.length)))
  const listFiles = urls(sent[0], /^files\/\d+_list_[^/]+$/), cargo = urls(sent[1], /^loading\/[^/]+$/)
  if (listFiles.length + cargo.length > MAX_FILES) return Response.json({ error: `Не больше ${MAX_FILES} файлов за раз · Max ${MAX_FILES} files at a time` }, { status: 400 })
  const notes = text('notes')?.trim().slice(0, 1000)
  if (!r.items.length && !listFiles.length && !cargo.length && !notes) return Response.json({ error: 'Добавьте строки или файл · Add rows or a file' }, { status: 400 })

  const { data: s } = await db.from('shipments').select('photos, excel_files, packing_list, packing_at, manager_id, clients(manager_id)').eq('id', link.shipment_id).single()
  const { count: answered } = await db.from('loading_links').select('token', { count: 'exact', head: true }).eq('shipment_id', link.shipment_id).not('submitted_at', 'is', null)
  // Sending the same thing again (the form reopens with the saved list in it) changes nothing and tells nobody.
  const newDocs = listFiles.filter(u => !s?.excel_files?.includes(u)), newPhotos = cargo.filter(u => !s?.photos?.includes(u))
  const newRows = r.items.length > 0 && listText(r.items) !== listText(s?.packing_list ?? [])
  // «Sheet received» = rows or a file of the sheet. Cargo photos or a note alone are saved and shown to the team, but are not the sheet.
  const sheet = r.items.length > 0 || listFiles.length > 0
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Almaty' })
  const { error } = await db.from('shipments').update({
    // The client sends the whole list each time, so it replaces the previous one.
    ...(newRows && { packing_list: r.items }),
    ...(newPhotos.length && { photos: [...(s?.photos ?? []), ...newPhotos] }),
    ...(newDocs.length && { excel_files: [...(s?.excel_files ?? []), ...newDocs] }),
    ...(sheet && (newRows || newDocs.length || !s?.packing_at) && { packing_at: today }),
  }).eq('id', link.shipment_id)
  if (error) return Response.json({ error: 'Не удалось сохранить · Save failed' }, { status: 500 })
  // submitted_at is read across the site as «the sheet came through the link», so only a sheet sets it.
  await db.from('loading_links').update({ ...(sheet && { submitted_at: new Date().toISOString() }), submit_count: link.submit_count + 1 }).eq('token', token)
  if (!newRows && !newDocs.length && !newPhotos.length && !notes) return Response.json({ ok: true })

  // A comment in the shipment tells the team what came in. Author = whoever sent the link; a link made by the bot has none,
  // then the shipment's manager (the column takes no empty author).
  const author = link.created_by ?? s?.manager_id ?? (s?.clients as unknown as { manager_id: string | null } | null)?.manager_id
  if (author) {
    const t = itemsTotal(r.items)
    const lines = [
      sheet ? '📋 Загрузочный лист от клиента' : '💬 Клиент по ссылке (листа нет)',
      ...(newRows ? [`Позиций: ${t.rows} · мест: ${t.qty.toLocaleString('ru-RU')}${t.weight ? ` · ${t.weight.toLocaleString('ru-RU')} кг` : ''}`] : []),
      ...(newDocs.length ? [`Файл листа: ${newDocs.length}`] : []),
      ...(newPhotos.length ? [`Фото груза: ${newPhotos.length}`] : []),
      ...(notes ? [`Комментарий: ${notes}`] : []),
    ]
    await db.from('shipment_comments').insert({ shipment_id: link.shipment_id, author_id: author, content: lines.join('\n') })
  }
  // Telegram: «Пришёл / Обновлён лист» when the sheet itself is new or changed («обновлён» if this shipment already had a sheet,
  // whichever link it came through); cargo photos or a note alone — one short message, no card opens.
  // The files go as a count, not as urls: a client's file is not posted to the carrier's group from a public link —
  // a staff member sends it with the button in the shipment window.
  const fresh = newRows || newDocs.length > 0
  const again = !!s?.packing_at || (s?.packing_list?.length ?? 0) > 0 || (answered ?? 0) > 0
  await toDeclarants(db, link.shipment_id, fresh ? r.items : [], fresh ? newDocs.length : 0, again, 0, { notes, photos: newPhotos.length })
  return Response.json({ ok: true })
}
