import { createClient } from '@/lib/supabase/server'
import { toDeclarants } from '@/lib/declarants'
import { cleanItems, isImage, MAX_FILE_MB, safeName } from '@/lib/loading-sheet'
import { parsePackingFile } from '@/lib/packing-parse'

// «Списки», staff side: the manager uploads the client's packing list or invoice for a shipment.
//   mode=parse  + file                    → rows read by the model (nothing saved)
//   mode=list   + items (+ file)          → the checked rows become the packing list; the file goes to the papers;
//                                            the declarants get the card and a Telegram, as when the client sends it
//   mode=invoice + file                   → the file goes to the documents and marks «Инвойс»; returns its url
export async function POST(req: Request, ctx: RouteContext<'/api/shipments/[id]/packing'>) {
  const { id } = await ctx.params
  // The staff member's own session: the database's rules decide what they may change, no service key needed.
  const db = await createClient()
  const { data: role } = await db.rpc('get_user_role')
  if (!['admin', 'manager', 'declarant'].includes(role as string)) return new Response('forbidden', { status: 403 })

  const form = await req.formData()
  const mode = form.get('mode')
  const file = form.get('file') instanceof File && (form.get('file') as File).size ? form.get('file') as File : null
  if (file && file.size > MAX_FILE_MB * 1024 * 1024) return Response.json({ error: `Файл больше ${MAX_FILE_MB} МБ` }, { status: 400 })

  if (mode === 'parse') {
    if (!file) return Response.json({ error: 'Нет файла' }, { status: 400 })
    const r = await parsePackingFile(file)
    return 'error' in r ? Response.json(r, { status: 400 }) : Response.json(r)
  }

  const { data: s } = await db.from('shipments').select('photos, excel_files, packing_list').eq('id', id).maybeSingle()
  if (!s) return new Response('not found', { status: 404 })
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Almaty' })

  let url: string | null = null
  if (file) {
    const path = `${id}/${mode === 'invoice' || !isImage(file.type) ? 'files' : 'photos'}/${Date.now()}_${mode}_${safeName(file.name)}`
    const { error } = await db.storage.from('shipment-docs').upload(path, file, { contentType: file.type || undefined })
    if (error) return Response.json({ error: 'Не удалось загрузить файл' }, { status: 502 })
    url = db.storage.from('shipment-docs').getPublicUrl(path).data.publicUrl
  }
  const files = url && (mode === 'invoice' || !isImage(file!.type)) ? { excel_files: [...(s.excel_files ?? []), url] } : url ? { photos: [...(s.photos ?? []), url] } : {}

  if (mode === 'invoice') {
    if (!url) return Response.json({ error: 'Нет файла' }, { status: 400 })
    const { error } = await db.from('shipments').update({ ...files, invoice_at: today }).eq('id', id)
    if (error) return Response.json({ error: 'Не удалось сохранить' }, { status: 500 })
    await toDeclarants(db, id, [], 0, false, 1)
    return Response.json({ url })
  }

  if (mode === 'list') {
    let raw: unknown = []
    try { raw = JSON.parse(String(form.get('items') ?? '[]')) } catch { return Response.json({ error: 'Неверные строки' }, { status: 400 }) }
    const r = cleanItems(raw)
    if ('error' in r) return Response.json({ error: r.error }, { status: 400 })
    if (!r.items.length && !url) return Response.json({ error: 'Добавьте строки или файл' }, { status: 400 })
    const { error } = await db.from('shipments').update({ ...files, ...(r.items.length && { packing_list: r.items }), packing_at: today }).eq('id', id)
    if (error) return Response.json({ error: 'Не удалось сохранить' }, { status: 500 })
    await toDeclarants(db, id, r.items, url ? 1 : 0, (s.packing_list?.length ?? 0) > 0)
    return Response.json({ url })
  }
  return new Response('bad mode', { status: 400 })
}
