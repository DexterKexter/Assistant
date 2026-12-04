import { generateText, Output } from 'ai'
import { z } from 'zod'
import { readSheet } from 'read-excel-file/node'
import { openrouter } from '@/lib/agent-tools'
import { MAX_FILE_MB, MAX_ITEMS } from '@/lib/loading-sheet'

// A packing list as a photo, PDF or Excel (.xlsx) → rows for a person to check. Nothing is saved here.
const schema = z.object({
  items: z.array(z.object({
    name: z.string().describe('Наименование товара, как написано'),
    qty: z.number().nullable().describe('Количество мест / штук'),
    weight_kg: z.number().nullable().describe('Вес строки в кг, если указан'),
  })),
})
// The result is always the same table: № (row order) · наименование · количество · вес (when the document has it).
const SYSTEM = 'Это упаковочный / загрузочный лист груза (фото, скан, PDF или таблица). Верни таблицу строк в том же порядке, что в документе: ' +
  'наименование товара как написано (язык не переводи), количество (мест / шт / ctns / pcs — число), вес строки в кг. ' +
  'Вес бывает не всегда: если его нет — null; если указан в тоннах — переведи в кг. ' +
  'Шапку, подписи, реквизиты и итоговые строки (Итого, Total) не включай. Ничего не придумывай: чего нет — null.'

export const isExcel = (f: { name: string; type: string }) => /\.xlsx$/i.test(f.name) || f.type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
export const canParse = (f: { name: string; type: string }) => f.type.startsWith('image/') || f.type === 'application/pdf' || isExcel(f)

export async function parsePackingFile(file: File): Promise<{ items: z.infer<typeof schema>['items'] } | { error: string }> {
  if (!file.size) return { error: 'Нет файла · No file' }
  if (file.size > MAX_FILE_MB * 1024 * 1024) return { error: `Файл больше ${MAX_FILE_MB} МБ · File over ${MAX_FILE_MB} MB` }
  if (!canParse(file)) return { error: 'Нужно фото, PDF или Excel (.xlsx) · Photo, PDF or .xlsx only' }
  const data = new Uint8Array(await file.arrayBuffer())
  let content
  if (isExcel(file)) {
    // ponytail: the first sheet as tab-separated text, first 400 rows — enough for a container's list
    const rows = await readSheet(Buffer.from(data)).catch(() => null)
    if (!rows) return { error: 'Не удалось открыть Excel · Could not open the file' }
    const table = rows.slice(0, 400).map(r => r.map(c => (c instanceof Date ? c.toISOString().slice(0, 10) : c ?? '')).join('\t')).join('\n')
    content = [{ type: 'text' as const, text: `Таблица из Excel:\n${table}\n\nРазбери список.` }]
  } else {
    content = [
      file.type === 'application/pdf' ? { type: 'file' as const, data, mediaType: 'application/pdf' } : { type: 'image' as const, image: data, mediaType: file.type },
      { type: 'text' as const, text: 'Разбери список.' },
    ]
  }
  try {
    const { output } = await generateText({
      model: openrouter.chat('anthropic/claude-sonnet-5.5'),
      output: Output.object({ schema }),
      system: SYSTEM,
      messages: [{ role: 'user', content }],
    })
    return { items: output.items.slice(0, MAX_ITEMS) }
  } catch (e) {
    console.error('packing parse', e)
    return { error: 'Не удалось распознать · Could not read the list' }
  }
}
