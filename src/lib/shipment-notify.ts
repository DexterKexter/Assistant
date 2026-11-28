import { TEMPLATES, compileTemplate, fillTemplate, type TemplateName } from '@/lib/whatsapp-template'
import { templateValues } from '@/lib/template-values'
import type { StatusShipment } from '@/lib/shipment-status'

export type NotifyEvent = 'created' | 'weighed' | 'packing_list' | 'departed' | 'border' | 'delivered'

// created = the carrier provided the container (the Telegram bot creates the shipment then).
const EVENT_TEMPLATE: Partial<Record<NotifyEvent, TemplateName>> = {
  created: 'container_provided', weighed: 'shipment_weighed_v2', packing_list: 'packing_list_request', departed: 'shipment_departed', border: 'shipment_at_border', delivered: 'shipment_delivered_v2',
}

export const EVENT_LABELS: Record<NotifyEvent, string> = {
  created: 'Контейнер под загрузкой', weighed: 'Контейнер взвешен', packing_list: 'Упаковочный лист', departed: 'Контейнер отправлен', border: 'Контейнер на границе', delivered: 'Контейнер доставлен',
}

// The furthest stage the shipment has reached: what a manual "notify" announces.
export function currentEvent(s: Pick<StatusShipment, 'departure_date' | 'arrival_date' | 'delivery_date' | 'is_completed'>): NotifyEvent {
  if (s.delivery_date || s.is_completed) return 'delivered'
  if (s.arrival_date) return 'border'
  if (s.departure_date) return 'departed'
  return 'created'
}

// The date may have been cleared during the 10-minute delay: then there is nothing to announce.
export function eventStillTrue(event: NotifyEvent, s: StatusShipment) {
  if (event === 'weighed') return !!s.weight_tons
  if (event === 'departed') return !!s.departure_date
  if (event === 'border') return !!s.arrival_date
  if (event === 'delivered') return !!s.delivery_date || !!s.is_completed
  return true
}

// What to send for an event. `text` is always set (free-form, usable inside the 24h window);
// `template` is set when an approved-template fallback exists for use outside it.
export function buildNotification(event: NotifyEvent, s: StatusShipment, clientName: string, isRussia: boolean, now: number):
  { text: string; template?: { name: TemplateName; params: string[] } } | { error: string } {
  // A shipment typed in without a container yet: the old free-text note (no template, so only inside the 24h window).
  if (event === 'created' && !s.container_number) {
    const route = [s.origin, s.destination_city].filter(Boolean).join(' → ')
    return {
      text: `📋 *Перевозка оформлена*\n\nЗдравствуйте, ${clientName}!\n\n`
        + (route ? `🗺 Маршрут: *${route}*\n` : '')
        + (s.container_number ? `📦 Контейнер: *${s.container_number}*\n` : '')
        + `\nСообщим, когда контейнер будет отправлен 🚢`,
    }
  }
  const name = EVENT_TEMPLATE[event]!
  const { body, fields } = compileTemplate(TEMPLATES.find(t => t.name === name)!.text)
  const values = templateValues(clientName, s, isRussia, now)
  const params = fields.map(f => (values[f] || '').trim())
  const missing = fields.find((_, i) => !params[i])
  if (missing) return { error: `нет данных для поля «${missing}»` }
  return { text: fillTemplate(body, params), template: { name, params } }
}
