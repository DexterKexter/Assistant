// WhatsApp message templates are written here, in code. In the text, {Имя клиента}-style fields are filled
// by the CRM on send; Meta only understands numbered {{1}}, so compileTemplate converts and keeps the order.
export const TEMPLATE_FIELDS = {
  client_name: { label: 'Имя клиента', sample: 'Айдар', needsShipment: false },
  container: { label: 'Номер контейнера', sample: 'MSKU1234567', needsShipment: true },
  status: { label: 'Статус перевозки', sample: 'В пути с 01.11.2026', needsShipment: true },
  route: { label: 'Маршрут', sample: 'Дубай → Алматы', needsShipment: true },
  arrival_date: { label: 'Дата прибытия', sample: '15.11.2026', needsShipment: true },
  city: { label: 'Город доставки', sample: 'Алматы', needsShipment: true },
  days: { label: 'Дней в пути', sample: '21', needsShipment: true },
  weight: { label: 'Вес груза', sample: '27 650 кг', needsShipment: true },
  loading_date: { label: 'Дата загрузки', sample: '05.12.2026', needsShipment: true },
  container_kind: { label: 'Тип контейнера', sample: '40 футов, Выкупной', needsShipment: true },
  link: { label: 'Ссылка', sample: 'https://sti-cargo.com/load/3f9a1c2b7d', needsShipment: true },
} as const
export type TemplateField = keyof typeof TEMPLATE_FIELDS

export const TEMPLATE_LANGUAGE = 'ru'

// name is the id in Meta: changing a text means adding a new name (Meta does not let approved text be swapped silently).
// WhatsApp formatting: *жирный*, _курсив_, перенос строки. A text must not start or end with a field.
export const TEMPLATES = [
  { name: 'greeting_v2', title: 'Приветствие',
    text: '👋 Здравствуйте!\n\nЭто *STI Logistics*. Чем можем помочь?' },
  { name: 'contact_request_v3', title: 'Просьба связаться',
    text: '👋 Здравствуйте!\n\nЭто *STI Logistics*. Напишите нам, пожалуйста, по поводу вашей перевозки 🙏' },
  { name: 'request_created_v2', title: 'Заявка оформлена',
    text: '📝 *Заявка на перевозку оформлена*\n\nЗдравствуйте!\n\n📅 Дата загрузки: *{Дата загрузки}*\n📦 Контейнер: *{Тип контейнера}*\n🗺 Маршрут: *{Маршрут}*\n\nМы сообщим, когда начнётся загрузка 🚛' },
  { name: 'container_provided_v2', title: 'Контейнер под загрузкой',
    text: '🚛 *Контейнер поставлен под загрузку*\n\nЗдравствуйте!\n\n📦 Контейнер: *{Номер контейнера}*\n🗺 Маршрут: *{Маршрут}*\n\nСообщим, когда контейнер загрузят и взвесят ⚖️' },
  { name: 'packing_list_request_v2', title: 'Заполнить упаковочный лист',
    text: '📋 *Заполните упаковочный лист*\n\nЗдравствуйте!\n\nДля контейнера *{Номер контейнера}* нужен список груза: наименование, количество и вес.\n\nЗаполнить можно по ссылке — или просто сфотографировать накладную, мы распознаем её сами 📸\n👉 {Ссылка}\n\nСсылка действует 14 дней.' },
  // Clients in Russia: the same request plus the company's details, so the contract and the invoice
  // are ready before customs and the container does not wait to leave.
  { name: 'packing_list_request_ru_v1', title: 'Упаковочный лист и реквизиты (РФ)',
    text: '📋 *Заполните упаковочный лист*\n\nЗдравствуйте!\n\nДля контейнера *{Номер контейнера}* нужен список груза: наименование, количество и вес.\n\nЗаполнить можно по ссылке — или просто сфотографировать накладную, мы распознаем её сами 📸\n👉 {Ссылка}\n\n🏢 Также пришлите, пожалуйста, *реквизиты вашей компании*. Мы сразу подготовим договор и выставим счёт на оплату — тогда контейнер не будет ждать отправки после растаможки 🚛\n\nСсылка действует 14 дней.' },
  { name: 'shipment_status_v2', title: 'Статус перевозки',
    text: '👋 Здравствуйте!\n\n📦 Контейнер: *{Номер контейнера}*\n📍 Статус: *{Статус перевозки}*\n⏱ Дней в пути: *{Дней в пути}*\n\nЕсли есть вопросы — напишите нам 💬' },
  { name: 'shipment_departed_v2', title: 'Контейнер отправлен',
    text: '🚢 *Контейнер отправлен*\n\nЗдравствуйте!\n\n📦 Контейнер: *{Номер контейнера}*\n🗺 Маршрут: *{Маршрут}*\n\nСообщим, когда он прибудет на границу ✅' },
  { name: 'shipment_at_border_v2', title: 'Контейнер на границе',
    text: '📍 *Контейнер на границе*\n\nЗдравствуйте!\n\n📦 Контейнер: *{Номер контейнера}*\n📅 Дата прибытия: *{Дата прибытия}*\n⏱ Дней в пути: *{Дней в пути}*\n\nСообщим о дальнейшем движении 🚛' },
  { name: 'shipment_weighed_v3', title: 'Контейнер взвешен',
    text: '🎉 *Контейнер загружен и взвешен!*\n\nЗдравствуйте!\n\nВаш груз уже в контейнере и прошёл взвешивание 💪\n\n📦 Контейнер: *{Номер контейнера}*\n⚖️ Вес груза: *{Вес груза}*\n🗺 Маршрут: *{Маршрут}*\n\nКонтейнер в порту и готовится к отправке. Сообщим, как только он выйдет в путь 🚢' },
  { name: 'shipment_delivered_v3', title: 'Контейнер доставлен',
    text: '✅ *Контейнер доставлен*\n\nЗдравствуйте!\n\n📦 Контейнер: *{Номер контейнера}*\n🏙 Город: *{Город доставки}*\n⏱ Доставка заняла дней: *{Дней в пути}*\n\nСпасибо, что выбрали *STI Logistics* 🤝' },
  { name: 'contract_send_v2', title: 'Договор поставки',
    text: '📄 *Договор поставки*\n\nЗдравствуйте!\n\nНаправляем договор по контейнеру *{Номер контейнера}*. Открыть и скачать:\n👉 {Ссылка}\n\nЕсли есть вопросы — напишите нам 💬' },
] as const
export type TemplateName = typeof TEMPLATES[number]['name']

export function compileTemplate(text: string) {
  const fields: TemplateField[] = []
  const body = text.replace(/\{([^{}]*)\}/g, (m, label: string) => {
    const key = (Object.keys(TEMPLATE_FIELDS) as TemplateField[]).find(k => TEMPLATE_FIELDS[k].label === label)
    if (!key) throw new Error(`Unknown template field ${m}`)
    if (!fields.includes(key)) fields.push(key)
    return `{{${fields.indexOf(key) + 1}}}`
  })
  return { body, fields, examples: fields.map(f => TEMPLATE_FIELDS[f].sample) }
}

export const fillTemplate = (body: string, values: string[]) =>
  body.replace(/\{\{(\d+)\}\}/g, (m, n) => values[Number(n) - 1]?.trim() || m)

// What Meta receives when a template is submitted for approval. All ours are UTILITY (service notifications).
export function templatePayload(name: TemplateName) {
  const { body, examples } = compileTemplate(TEMPLATES.find(t => t.name === name)!.text)
  return {
    name, language: TEMPLATE_LANGUAGE, category: 'UTILITY',
    components: [{ type: 'BODY', text: body, ...(examples.length && { example: { body_text: [examples] } }) }],
  }
}
