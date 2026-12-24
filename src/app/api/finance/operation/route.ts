import { after } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { tgHtml } from '@/lib/telegram'
import { FINANCE_CHAT, deletedText, editedText, type OpSnapshot } from '@/lib/finance-notify'

// Edit or delete an operation from the site, then tell the «Финансы» group who changed what.
// Runs with the user's session, so RLS decides who may do it (admin/manager/accountant).
const COLS = 'type, date, counterparty, amount, currency, rate, account_amount, category, description, shipment_usd, client:clients(name), account:accounts(name, currency), shipment:shipments(container_number)'
const EDITABLE = ['type', 'date', 'counterparty', 'client_id', 'account_id', 'amount', 'currency', 'rate', 'account_amount', 'category', 'description', 'shipment_id', 'shipment_usd'] as const

type Row = Omit<OpSnapshot, 'client' | 'account' | 'account_currency' | 'shipment'> & { client: { name: string } | null; account: { name: string; currency: string } | null; shipment: { container_number: string | null } | null }
const snap = (r: Row): OpSnapshot => ({ ...r, client: r.client?.name ?? null, account: r.account?.name ?? null, account_currency: r.account?.currency ?? null, shipment: r.shipment ? r.shipment.container_number || 'без номера' : null })

export async function POST(req: Request) {
  const { action, id, changes } = await req.json() as { action: 'update' | 'delete'; id: string; changes?: Record<string, unknown> }
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) return new Response('unauthorized', { status: 401 })

  const { data: before } = await db.from('transactions').select(COLS).eq('id', id).maybeSingle()
  if (!before) return new Response('not found', { status: 404 })
  const { data: me } = await db.from('profiles').select('full_name').eq('id', user.id).maybeSingle()
  const who = me?.full_name || user.email || 'сотрудник'

  let text: string | null
  if (action === 'delete') {
    // .select() returns nothing when RLS silently blocks the delete.
    const { data, error } = await db.from('transactions').delete().eq('id', id).select('id')
    if (error || !data?.length) return Response.json({ error: error?.message ?? 'Нет прав' }, { status: 403 })
    text = deletedText(snap(before as unknown as Row), who)
  } else {
    const patch = Object.fromEntries(EDITABLE.filter(k => changes && k in changes).map(k => [k, changes![k]]))
    const { data: after_, error } = await db.from('transactions').update(patch).eq('id', id).select(COLS).maybeSingle()
    if (error || !after_) return Response.json({ error: error?.message ?? 'Нет прав' }, { status: 403 })
    text = editedText(snap(before as unknown as Row), snap(after_ as unknown as Row), who)
  }
  // ponytail: notification is best-effort; the change is already saved. One that Telegram refused is kept in tg_failures.
  if (text) after(() => tgHtml(FINANCE_CHAT, text!).catch(e => console.error('finop notify', e)))
  return Response.json({ ok: true })
}
