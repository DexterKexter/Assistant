import { docKind } from './doc-label'
// «Списки»: a weighed container needs two papers — the packing list from the client and the invoice we make from it.
export type ListState = 'have' | 'asked' | 'none' // asked = the client has a live link and has not answered yet
export type PackingShip = { packing_list?: unknown[] | null; packing_at?: string | null; invoice_at?: string | null; excel_files?: string[] | null }

// The invoice is in when staff uploaded or ticked it (invoice_at) — not a sum typed into «Счёт», and not a client's file:
// the old link set invoice_at for the file from its «Инвойс» field, so a mark with only such a file does not count.
export function hasInvoice(s: { invoice_at?: string | null; excel_files?: string[] | null }) {
  const kinds = (s.excel_files ?? []).map(docKind)
  return !!s.invoice_at && (kinds.includes('invoice') || !kinds.includes('client'))
}

// links: this shipment's client links (/load/<token>).
export function packingNeeds(s: PackingShip, links: { submitted_at: string | null; expires_at: string }[], now = Date.now()) {
  const have = !!s.packing_at || (Array.isArray(s.packing_list) && s.packing_list.length > 0) || links.some(l => l.submitted_at)
  const list: ListState = have ? 'have' : links.some(l => Date.parse(l.expires_at) > now) ? 'asked' : 'none'
  const invoice = hasInvoice(s)
  // The invoice is made from the packing list: with an invoice the list is no longer needed.
  return { list, invoice, done: invoice }
}

// Papers are due the day the container leaves: from the next day on a container without them is late by that many days.
export function lateDays(departure: string | null, done: boolean, today: string) {
  if (done || !departure || today <= departure) return 0
  return Math.round((Date.parse(today) - Date.parse(departure)) / 86400000)
}
