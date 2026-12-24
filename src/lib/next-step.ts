import { docKind } from './doc-label'
import { hasInvoice } from './packing-status'
// «Что дальше»: every active container falls into exactly one step — where it is and what we do with it now.
// tone: act = our move, wait = waiting on someone else, ok = moving, nothing to do.
export type Tone = 'act' | 'wait' | 'ok'
export const STEPS = [
  { key: 'req_new', stage: 'Заявка', title: 'Заявка не отправлена перевозчику', tone: 'act' },
  { key: 'req_sent', stage: 'Заявка', title: 'Ждём ответ перевозчика', tone: 'wait' },
  { key: 'req_accepted', stage: 'Заявка', title: 'Перевозчик принял — ждём контейнер', tone: 'wait' },
  { key: 'loading', stage: 'Загрузка', title: 'Контейнер поставлен — ждём конец загрузки и вес', tone: 'wait' },
  { key: 'no_packing', stage: 'Загрузка', title: 'Взвешен — ждём упаковочный лист от клиента', tone: 'act' },
  { key: 'no_invoice', stage: 'Загрузка', title: 'Упаковочный лист получен — ждём инвойс', tone: 'act' },
  { key: 'ready', stage: 'Загрузка', title: 'Инвойс получен — поставить дату отправки', tone: 'act' },
  { key: 'to_port', stage: 'В пути', title: 'Вышел — едет в порт перевалки', tone: 'ok' },
  { key: 'in_port', stage: 'В пути', title: 'В порту перевалки — ждём погрузку на судно', tone: 'wait' },
  { key: 'no_bl', stage: 'В пути', title: 'На судне — ждём коносамент', tone: 'act' },
  { key: 'transit', stage: 'В пути', title: 'На транзитной точке (Амирабад, Сарахс, Хоргос…)', tone: 'ok' },
  { key: 'on_vessel', stage: 'В пути', title: 'Погружен на судно / в пути по трекингу', tone: 'ok' },
  { key: 'pre_border', stage: 'В пути', title: 'Подходит к КЗ — машина, реквизиты, оплата', tone: 'act' },
  { key: 'stale', stage: 'В пути', title: 'Давно в пути без новостей — проверить или закрыть', tone: 'act' },
  { key: 'ru_transit', stage: 'Граница КЗ', title: 'Россия: транзит по КЗ — ждём доставку в РФ', tone: 'wait' },
  { key: 'border_no_docs', stage: 'Граница КЗ', title: 'На границе — нет документов', tone: 'act' },
  { key: 'border', stage: 'Граница КЗ', title: 'На границе — ждём таможню', tone: 'wait' },
  { key: 'customs', stage: 'Таможня', title: 'На оформлении', tone: 'wait' },
  { key: 'released_no_docs', stage: 'После таможни', title: 'Вышел с таможни — нет документов', tone: 'act' },
  { key: 'need_truck', stage: 'После таможни', title: 'Вышел с таможни — нужна машина', tone: 'act' },
  { key: 'truck', stage: 'После таможни', title: 'Машина везёт клиенту', tone: 'ok' },
  { key: 'return', stage: 'Возврат', title: 'Доставлен — вернуть порожний контейнер', tone: 'act' },
] as const satisfies readonly { key: string; stage: string; title: string; tone: Tone }[]
export type StepKey = (typeof STEPS)[number]['key']

export type Ship = {
  departure_date: string | null; export_date: string | null; via_date: string | null; arrival_date: string | null; customs_date: string | null
  release_date: string | null; truck_date: string | null; weight_tons: number | null; pre_border_at: string | null
  tracking_status: string | null; tracking_at: string | null; has_photos: boolean; has_packing: boolean; has_invoice: boolean; has_bl: boolean; has_docs: boolean; to_russia: boolean
}

const DAY = 86400000
// ponytail: fixed thresholds; per-route norms if they get noisy
export const STALE_DAYS = 90 // left this long ago and no tracking for a month: probably delivered and never closed

// Active (not delivered) shipment → its step. The furthest stage reached wins.
export function stepOf(s: Ship, now: number): StepKey {
  if (s.truck_date) return 'truck'
  if (s.release_date || (s.customs_date && s.to_russia)) return s.has_docs ? 'need_truck' : 'released_no_docs'
  if (s.customs_date) return 'customs'
  if (s.arrival_date) return s.to_russia ? 'ru_transit' : s.has_docs ? 'border' : 'border_no_docs'
  const left = s.departure_date || s.export_date
  if (left) {
    // The weighing is the departure (the bot sets both at once): the client's papers are still due on the way to the port.
    if (s.weight_tons && !s.export_date && !s.via_date && !s.pre_border_at) {
      if (!s.has_packing && !s.has_invoice) return 'no_packing' // the invoice is made from the list
      if (!s.has_invoice) return 'no_invoice'
    }
    if (s.pre_border_at) return 'pre_border'
    const quiet = !s.tracking_at || now - Date.parse(s.tracking_at) > 30 * DAY
    if (quiet && now - Date.parse(left) > STALE_DAYS * DAY) return 'stale'
    // A BL with a transit date = it sailed from the transit port (Amirabad → Aktau): on the vessel, not waiting there.
    if (s.via_date) return s.has_bl ? 'on_vessel' : 'transit'
    // Tracking in the one format («Где → куда · что с ним · дата», trackRu): moving after the port = on the vessel.
    if (/(^|· )(Выехал|В пути|departed|in transit)( |$)/.test(s.tracking_status ?? '')) return s.has_bl ? 'on_vessel' : 'no_bl'
    return s.export_date ? 'in_port' : 'to_port'
  }
  // Container placed → loading ends with the weight → packing list → invoice → send. Cargo photos come during loading (checklist).
  if (!s.weight_tons) return 'loading'
  if (!s.has_packing && !s.has_invoice) return 'no_packing' // the invoice is made from the list
  return s.has_invoice ? 'ready' : 'no_invoice'
}

export type Req = { carrier_message_id: number | null; carrier_accepted_at: string | null }
export const reqStepOf = (r: Req): StepKey => (r.carrier_accepted_at ? 'req_accepted' : r.carrier_message_id ? 'req_sent' : 'req_new')

// What every shipment needs besides moving, checked in parallel with its step — in the order they come.
export const CHECKS = [
  { key: 'contract', label: 'Договор' },     // заявка
  { key: 'photos', label: 'Фото' },          // контейнер поставлен, загрузка
  { key: 'weight', label: 'Вес' },           // взвешен = экспорт
  { key: 'packing', label: 'Упак. лист' },   // от клиента после экспорта
  { key: 'invoice', label: 'Инвойс' },
  { key: 'docs', label: 'Документы' },       // файлы перевозки (приходят с листом и инвойсом)
  { key: 'bl', label: 'Коносамент' },        // порт: погружен на судно (or the rail waybill, СМГС)
  { key: 'requisites', label: 'Реквизиты' }, // подход к КЗ
  { key: 'paid', label: 'Оплата' },          // до выдачи клиенту
  { key: 'returned', label: 'Возврат' }, // only for «Возвратный» containers
] as const
// Marked by hand on the page: check → its date column (today / null).
export const MANUAL: Partial<Record<CheckKey, string>> = { contract: 'contract_at', invoice: 'invoice_at', bl: 'bl_at', requisites: 'requisites_at', paid: 'paid_at', returned: 'returned_at' }
export type CheckKey = (typeof CHECKS)[number]['key']

// One shipment row → its step and checklist; shared by «Что дальше» and the shipment window.
type Row = Omit<Ship, 'has_photos' | 'has_packing' | 'has_invoice' | 'has_bl' | 'has_docs' | 'to_russia'> & {
  delivery_date?: string | null; container_type?: string | null; packing_list?: unknown[] | null; excel_files?: string[] | null; contract_pdf?: string | null
  photos?: string[] | null; invoice_at?: string | null; bl_at?: string | null; contract_at?: string | null
  requisites_at?: string | null; paid_at?: string | null; returned_at?: string | null; packing_at?: string | null; client_payment?: number | null
}
// paidTx = an income transaction is linked to this shipment (Финансы).
export function shipState(s: Row, o: { packingSent: boolean; toRussia: boolean; paidTx?: boolean }, now: number) {
  const has_packing = o.packingSent || !!s.packing_at || (Array.isArray(s.packing_list) && s.packing_list.length > 0)
  const paidData = !!o.paidTx || (s.client_payment ?? 0) > 0
  // The carrier's weighbridge ticket and bill of lading have their own checks («Вес», «Коносамент»): they are neither our documents nor cargo photos.
  const ours = (u: string) => !['waybill', 'bl'].includes(docKind(u) ?? '')
  // ponytail: «documents» = an Excel (invoice / packing) or the contract PDF attached to the shipment
  const has_docs = (s.excel_files ?? []).some(ours) || !!s.contract_pdf
  const has_photos = (s.photos ?? []).some(ours)
  const has_invoice = hasInvoice(s)
  const step: StepKey = s.delivery_date ? 'return' : stepOf({ ...s, to_russia: o.toRussia, has_photos, has_packing, has_invoice, has_bl: !!s.bl_at, has_docs }, now)
  const checks: Record<CheckKey, boolean | null> = { // null = not applicable
    contract: !!s.contract_pdf || !!s.contract_at, photos: has_photos, weight: !!s.weight_tons, packing: has_packing, invoice: has_invoice, bl: !!s.bl_at,
    requisites: !!s.requisites_at, docs: has_docs, paid: !!s.paid_at || paidData, returned: s.container_type === 'Возвратный' ? !!s.returned_at : null,
  }
  // A hand mark can be toggled unless the data itself proves it (a contract PDF, a payment).
  const manual = (k: CheckKey) => !!MANUAL[k] && !(k === 'contract' && s.contract_pdf) && !(k === 'paid' && paidData)
  return { step, checks, manual }
}
