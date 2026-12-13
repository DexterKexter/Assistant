// «Списки»: a weighed container still needs two papers from the client — the packing list and the invoice.
export type ListState = 'have' | 'asked' | 'none' // asked = the client has a live link and has not answered yet
export type PackingShip = { packing_list?: unknown[] | null; packing_at?: string | null; invoice_at?: string | null; invoice_amount?: number | null }

// links: this shipment's client links (/load/<token>).
export function packingNeeds(s: PackingShip, links: { submitted_at: string | null; expires_at: string }[], now = Date.now()) {
  const have = !!s.packing_at || (Array.isArray(s.packing_list) && s.packing_list.length > 0) || links.some(l => l.submitted_at)
  const list: ListState = have ? 'have' : links.some(l => Date.parse(l.expires_at) > now) ? 'asked' : 'none'
  const invoice = !!s.invoice_at || (s.invoice_amount ?? 0) > 0
  // The invoice is made from the packing list: with an invoice the list is no longer needed.
  return { list, invoice, done: invoice }
}

// Papers are due the day the container leaves: from the next day on a container without them is late by that many days.
export function lateDays(departure: string | null, done: boolean, today: string) {
  if (done || !departure || today <= departure) return 0
  return Math.round((Date.parse(today) - Date.parse(departure)) / 86400000)
}
