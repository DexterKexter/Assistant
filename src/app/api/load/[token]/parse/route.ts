import { generateText, Output } from 'ai'
import { z } from 'zod'
import { openrouter } from '@/lib/agent-tools'
import { createServiceClient } from '@/lib/crm'
import { MAX_FILE_MB, MAX_PARSES } from '@/lib/loading-sheet'

// Public: «Распознать по фото» — a photo or PDF of a packing list becomes rows for the client to check.
// Nothing is saved here; the rows go back into the form. Capped per link because each call costs a model request.
const schema = z.object({
  items: z.array(z.object({
    name: z.string().describe('Наименование товара, как написано'),
    qty: z.number().nullable().describe('Количество мест / штук'),
    weight_kg: z.number().nullable().describe('Вес строки в кг, если указан'),
  })),
})

export async function POST(req: Request, ctx: RouteContext<'/api/load/[token]/parse'>) {
  const { token } = await ctx.params
  const db = createServiceClient()
  const { data: link } = await db.from('loading_links').select('expires_at, parse_count').eq('token', token).maybeSingle()
  if (!link || new Date(link.expires_at) < new Date()) return Response.json({ error: 'Ссылка недействительна · Link expired' }, { status: 410 })
  if (link.parse_count >= MAX_PARSES) return Response.json({ error: 'Лимит распознаваний исчерпан · Scan limit reached' }, { status: 429 })

  const file = (await req.formData()).get('file')
  if (!(file instanceof File) || !file.size) return Response.json({ error: 'Нет файла · No file' }, { status: 400 })
  if (file.size > MAX_FILE_MB * 1024 * 1024) return Response.json({ error: `Файл больше ${MAX_FILE_MB} МБ · File over ${MAX_FILE_MB} MB` }, { status: 400 })
  const isPdf = file.type === 'application/pdf'
  if (!isPdf && !file.type.startsWith('image/')) return Response.json({ error: 'Нужно фото или PDF · Photo or PDF only' }, { status: 400 })
  await db.from('loading_links').update({ parse_count: link.parse_count + 1 }).eq('token', token)

  const data = new Uint8Array(await file.arrayBuffer())
  try {
    const { output } = await generateText({
      model: openrouter.chat('anthropic/claude-sonnet-5.5'),
      output: Output.object({ schema }),
      system: 'Это упаковочный / загрузочный лист груза. Выпиши каждую товарную строку: наименование, количество, вес в кг. ' +
        'Итоговые строки (Итого, Total) не включай. Ничего не придумывай: чего нет — null.',
      messages: [{ role: 'user', content: [
        isPdf ? { type: 'file', data, mediaType: 'application/pdf' } : { type: 'image', image: data, mediaType: file.type },
        { type: 'text', text: 'Разбери список.' },
      ] }],
    })
    return Response.json({ items: output.items.slice(0, 300) })
  } catch (e) {
    console.error('packing parse', e)
    return Response.json({ error: 'Не удалось распознать · Could not read the list' }, { status: 502 })
  }
}
