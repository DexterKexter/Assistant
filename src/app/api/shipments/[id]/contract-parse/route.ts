import { generateText, Output } from 'ai'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { openrouter, QUICK, VISION_MODEL } from '@/lib/agent-tools'

// The shipment's uploaded contract PDF → the generator's fields, for a person to check and save. Nothing is saved here.
const text = z.string().nullable()
const party = z.object({
  legal_name: text.describe('Название компании, как в договоре: ООО «…», ТОО «…», ИП …'),
  signer: text.describe('«в лице …, действующего на основании …» — как написано'),
  signer_short: text.describe('Подпись: фамилия и инициалы, например Иванов И.И.'),
  requisites: text.describe('Реквизиты стороны из раздела «Адреса и реквизиты» построчно: ИНН/БИН, КПП, адрес, р/с, банк, БИК'),
})
const schema = z.object({
  no: text.describe('Номер договора'),
  date: text.describe('Дата договора в формате YYYY-MM-DD'),
  city: text.describe('Город заключения договора'),
  buyer: party.describe('Покупатель'),
  seller: party.describe('Поставщик'),
  bank: z.object({ bin: text, iik: text, kbe: text, bank: text, bik: text }).describe('Банковские реквизиты Поставщика: БИН, ИИК (счёт), Кбе, банк, БИК'),
  items: z.array(z.object({ name: z.string(), qty: z.number(), price: z.number() })).describe('Строки спецификации: наименование, количество, цена за единицу'),
  currency: z.enum(['RUB', 'KZT', 'USD']).nullable(),
  payment_days: z.number().nullable().describe('Срок оплаты в днях'),
  delivery_days: text.describe('Срок поставки в днях, как написано, например 20-30'),
  address: text.describe('Пункт назначения / адрес доставки'),
  with_delivery: z.boolean().nullable().describe('Цена указана с учётом доставки'),
})

// User session: RLS decides who may read the shipment.
export async function POST(_req: Request, ctx: RouteContext<'/api/shipments/[id]/contract-parse'>) {
  const { id } = await ctx.params
  const supabase = await createClient()
  const { data: s } = await supabase.from('shipments').select('contract_pdf').eq('id', id).maybeSingle()
  // Only the shipment's own contract file, so the route can't be used to fetch arbitrary URLs.
  if (!s?.contract_pdf) return Response.json({ error: 'У перевозки нет загруженного договора' }, { status: 404 })
  if (!/\.pdf$/i.test(new URL(s.contract_pdf).pathname)) return Response.json({ error: 'Прочитать можно только PDF' }, { status: 400 })
  const file = await fetch(s.contract_pdf)
  if (!file.ok) return Response.json({ error: 'Файл договора не открывается' }, { status: 502 })
  try {
    const { output } = await generateText({
      model: openrouter.chat(VISION_MODEL, QUICK),
      output: Output.object({ schema }),
      system: 'Это договор поставки со спецификацией и, возможно, счётом на оплату. Перенеси данные как написано, ничего не придумывай: чего нет — null.',
      messages: [{ role: 'user', content: [
        { type: 'file', data: new Uint8Array(await file.arrayBuffer()), mediaType: 'application/pdf' },
        { type: 'text', text: 'Разбери договор.' },
      ] }],
    })
    return Response.json(output)
  } catch (e) {
    console.error('contract parse', e)
    return Response.json({ error: 'Не удалось прочитать договор' }, { status: 500 })
  }
}
