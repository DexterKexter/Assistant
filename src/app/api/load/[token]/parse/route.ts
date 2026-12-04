import { createServiceClient } from '@/lib/crm'
import { MAX_PARSES } from '@/lib/loading-sheet'
import { parsePackingFile } from '@/lib/packing-parse'

// Public: «Распознать по фото» — a photo, PDF or Excel of a packing list becomes rows for the client to check.
// Nothing is saved here; the rows go back into the form. Capped per link because each call costs a model request.
export async function POST(req: Request, ctx: RouteContext<'/api/load/[token]/parse'>) {
  const { token } = await ctx.params
  const db = createServiceClient()
  const { data: link } = await db.from('loading_links').select('expires_at, parse_count').eq('token', token).maybeSingle()
  if (!link || new Date(link.expires_at) < new Date()) return Response.json({ error: 'Ссылка недействительна · Link expired' }, { status: 410 })
  if (link.parse_count >= MAX_PARSES) return Response.json({ error: 'Лимит распознаваний исчерпан · Scan limit reached' }, { status: 429 })

  const file = (await req.formData()).get('file')
  if (!(file instanceof File)) return Response.json({ error: 'Нет файла · No file' }, { status: 400 })
  await db.from('loading_links').update({ parse_count: link.parse_count + 1 }).eq('token', token)
  const r = await parsePackingFile(file)
  return 'error' in r ? Response.json(r, { status: 400 }) : Response.json(r)
}
