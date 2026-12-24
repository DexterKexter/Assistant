import { createClient } from '@/lib/supabase/server'
import { toDeclarants } from '@/lib/declarants'
import { cleanItems, MAX_FILE_MB, safeName } from '@/lib/loading-sheet'
import { parsePackingFile } from '@/lib/packing-parse'
import { docKind } from '@/lib/doc-label'

// Staff side: a packing list (the client's loading sheet) or our invoice is attached to a shipment.
//   mode=parse  + file                    → rows read by the model (nothing saved)
//   mode=list   + items (+ file)          → «Списки»: the checked rows become the packing list; the file goes to the papers
//   mode=invoice + file                   → «Списки»: the file goes to the documents and marks «Инвойс»
//   mode=attached + kind=list|invoice + urls → the shipment window: files it has put into storage itself
//                                            (no request-size cap that way) are added to the papers and marked
// Whatever the way in, toDeclarants does the rest: the card and Telegram for the declarants, the bell, the file to the carrier.
// The answer carries `notes` — what the staff member must see: sent to the carrier or not and why.
export async function POST(req: Request, ctx: RouteContext<'/api/shipments/[id]/packing'>) {
  const { id } = await ctx.params
  // The staff member's own session: the database's rules decide what they may change, no service key needed.
  const db = await createClient()
  const { data: role } = await db.rpc('get_user_role')
  const form = await req.formData()
  const mode = form.get('mode')
  // The shipment window lets these roles attach papers; «Списки» is for the first three.
  if (![...['admin', 'manager', 'declarant'], ...(mode === 'attached' ? ['accountant', 'auto'] : [])].includes(role as string)) return new Response('forbidden', { status: 403 })

  const file = form.get('file') instanceof File && (form.get('file') as File).size ? form.get('file') as File : null
  if (file && file.size > MAX_FILE_MB * 1024 * 1024) return Response.json({ error: `Файл больше ${MAX_FILE_MB} МБ` }, { status: 400 })

  if (mode === 'parse') {
    if (!file) return Response.json({ error: 'Нет файла' }, { status: 400 })
    const r = await parsePackingFile(file)
    return 'error' in r ? Response.json(r, { status: 400 }) : Response.json(r)
  }

  const { data: s } = await db.from('shipments').select('excel_files, packing_list, packing_at').eq('id', id).maybeSingle()
  if (!s) return new Response('not found', { status: 404 })
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Almaty' })
  const actor = (await db.auth.getUser()).data.user?.id
  const hadList = !!s.packing_at || (s.packing_list?.length ?? 0) > 0

  if (mode === 'attached') {
    const kind = form.get('kind')
    let sent: unknown = []
    try { sent = JSON.parse(String(form.get('urls') ?? '[]')) } catch { /* checked below */ }
    // Only this shipment's own files with the tag of that paper (the window names them <time>_excel_… / <time>_invoice_…).
    const base = db.storage.from('shipment-docs').getPublicUrl(`${id}/files/`).data.publicUrl
    const kinds = kind === 'invoice' ? ['invoice'] : kind === 'list' ? ['excel', 'list'] : []
    const urls = [...new Set(Array.isArray(sent) ? sent : [])].filter((u): u is string => typeof u === 'string' && u.startsWith(base) && !u.slice(base.length).includes('/') && kinds.includes(docKind(u) ?? ''))
    if (!urls.length) return Response.json({ error: 'Нет файлов' }, { status: 400 })
    // The list is read just above, so a file added elsewhere meanwhile (the bot, the client's link) is not lost.
    const patch = { excel_files: [...(s.excel_files ?? []), ...urls.filter(u => !s.excel_files?.includes(u))], [kind === 'invoice' ? 'invoice_at' : 'packing_at']: today }
    const { error } = await db.from('shipments').update(patch).eq('id', id)
    if (error) return Response.json({ error: 'Не удалось сохранить' }, { status: 500 })
    const r = kind === 'invoice' ? await toDeclarants(db, id, [], 0, false, urls, { actor }) : await toDeclarants(db, id, [], urls, hadList, 0, { actor })
    return Response.json({ patch, ...r })
  }

  let url: string | null = null
  if (file) {
    // A photo of the sheet is a paper too: it sits with the documents as «Упаковочный лист», like one from the client's link.
    // «<digit>_» right after the tag is how the client's link once named its files: our own file never starts that way.
    const path = `${id}/files/${Date.now()}_${mode}_${safeName(file.name).replace(/^(\d)_/, '$1-')}`
    const { error } = await db.storage.from('shipment-docs').upload(path, file, { contentType: file.type || undefined })
    if (error) return Response.json({ error: 'Не удалось загрузить файл' }, { status: 502 })
    url = db.storage.from('shipment-docs').getPublicUrl(path).data.publicUrl
  }
  const files = url ? { excel_files: [...(s.excel_files ?? []), url] } : {}

  if (mode === 'invoice') {
    if (!url) return Response.json({ error: 'Нет файла' }, { status: 400 })
    const { error } = await db.from('shipments').update({ ...files, invoice_at: today }).eq('id', id)
    if (error) return Response.json({ error: 'Не удалось сохранить' }, { status: 500 })
    return Response.json({ url, ...await toDeclarants(db, id, [], 0, false, [url], { actor }) })
  }

  if (mode === 'list') {
    let raw: unknown = []
    try { raw = JSON.parse(String(form.get('items') ?? '[]')) } catch { return Response.json({ error: 'Неверные строки' }, { status: 400 }) }
    const r = cleanItems(raw)
    if ('error' in r) return Response.json({ error: r.error }, { status: 400 })
    if (!r.items.length && !url) return Response.json({ error: 'Добавьте строки или файл' }, { status: 400 })
    const { error } = await db.from('shipments').update({ ...files, ...(r.items.length && { packing_list: r.items }), packing_at: today }).eq('id', id)
    if (error) return Response.json({ error: 'Не удалось сохранить' }, { status: 500 })
    return Response.json({ url, ...await toDeclarants(db, id, r.items, url ? [url] : [], hadList, 0, { actor }) })
  }
  return new Response('bad mode', { status: 400 })
}
