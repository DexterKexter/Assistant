'use client'

export const dynamic = 'force-dynamic'

import { Fragment, createElement, useEffect, useState } from 'react'
import { Container, Wallet, BadgeCheck, HandCoins, ArrowDown, ArrowUp, ListFilter, Paperclip, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { FinanceTabs } from '@/components/finance-tabs'
import { PageHeader } from '@/components/page-header'
import { StatCard } from '@/components/stat-card'
import { Chip, type ChipTone } from '@/components/chip'
import { FilterBar, FilterTabs, SearchInput } from '@/components/filter-bar'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select as SelectPrimitive } from '@base-ui/react/select'
import { Select, SelectContent, SelectTrigger } from '@/components/ui/select'
import { OperationPopup } from '@/components/operation-popup'
import { useShipmentModal } from '@/lib/shipment-modal'
import { pdfNo } from '@/lib/contract'
import { bookedAmount } from '@/lib/income'
import { safeName } from '@/lib/loading-sheet'
import { CURRENCIES, money } from '@/lib/accounts'
import { SearchableSelect } from '@/components/searchable-select'
import { AddPriceButton, PriceDialog, type PriceHint } from '@/components/price-dialog'
import { cn, fmtDate } from '@/lib/utils'

type Row = {
  id: string; container_number: string | null; departure_date: string; client_id: string | null; client: { name: string } | null; price: number | null
  contract_no: string | null; contract_pdf: string | null // number typed on the site, or read from the uploaded file's name
  paid: number // client payments tied to this shipment, USD
}
// A client payment tied to a shipment; `usd` = dollars it closes.
// Who paid: the client written on the operation itself; the shipment's client only when the operation names none.
const payClient = (p: Pay) => p.client?.name || p.shipment?.client?.name
type Pay = {
  client: { name: string } | null
  id: string; date: string; amount: number; currency: string; shipment_id: string; shipment_usd: number | null; usd: number
  shipment: { container_number: string | null; client: { name: string } | null } | null; account: { name: string } | null
}
type Show = 'all' | 'debt' | 'paid' | 'part' | 'unpaid' | 'unpriced'

const COLS = 'id, container_number, departure_date, client_id, client:clients(name), price, contract_no:contract->>no, contract_pdf'
type MoneyKey = 'price' | 'paid' | 'debt'
// Only what the client is charged and has paid: our own costs are not shown on this page.
const MONEY: [MoneyKey, string, typeof Wallet][] = [['price', 'Цена', Wallet], ['paid', 'Оплачено', BadgeCheck], ['debt', 'Долг', HandCoins]]
// What the client still owes; unknown until the price is set.
const debt = (s: Row) => (s.price == null ? null : s.price - s.paid)
// How far a shipment is paid: the chip's dot and the debt figure share one colour. No price — no chip.
type PayState = { label: string; tone: ChipTone; dot: string; debt: string }
const PAID: PayState = { label: 'Оплачено', tone: 'green', dot: 'bg-emerald-500', debt: 'text-emerald-700' }
const PART: PayState = { label: 'Частично', tone: 'amber', dot: 'bg-amber-500', debt: 'text-amber-700' }
const UNPAID: PayState = { label: 'Не оплачено', tone: 'red', dot: 'bg-red-500', debt: 'text-red-600' }
const STATES: Partial<Record<Show, PayState>> = { unpaid: UNPAID, part: PART, paid: PAID }
const payState = (s: Row) => (s.price == null ? null : debt(s)! <= 0 ? PAID : s.paid > 0 ? PART : UNPAID)
const usd = (n: number) => `${n < 0 ? '−' : ''}$${Math.abs(Math.round(n)).toLocaleString('ru-RU')}`
// The database returns at most 1000 rows per request: read page by page.
async function loadShipments(): Promise<{ rows: Row[]; pays: Pay[] }> {
  const out: Row[] = []
  for (let from = 0; ; from += 1000) {
    const q = createClient().from('shipments').select(COLS).not('departure_date', 'is', null) // only what is already loaded
      .order('departure_date', { ascending: false }).order('id').range(from, from + 999)
    const { data } = await q
    out.push(...((data as unknown as Row[]) ?? []))
    if (!data || data.length < 1000) break
  }
  // One payment belongs to one shipment; dollars it closes are typed in, a plain USD payment counts as is.
  const { data } = await createClient().from('transactions').select('id, date, amount, currency, shipment_id, shipment_usd, client:clients(name), shipment:shipments(container_number, client:clients(name)), account:accounts(name)')
    .eq('type', 'income').not('shipment_id', 'is', null).order('date', { ascending: false }).order('created_at', { ascending: false })
  const pays = ((data as unknown as Pay[]) ?? []).map(t => ({ ...t, usd: Number(t.shipment_usd ?? (t.currency === 'USD' ? t.amount : 0)) }))
  const paid = new Map<string, number>()
  for (const t of pays) paid.set(t.shipment_id, (paid.get(t.shipment_id) ?? 0) + t.usd)
  return { rows: out.map(s => ({ ...s, paid: paid.get(s.id) ?? 0 })), pays }
}

// Price hints for a shipment without one: what was charged before, the closest match first.
// ponytail: no formula, just the latest earlier price per kind of match; average or trend if that proves too crude.
type Past = { client_id: string | null; origin: string | null; destination_city: string | null; container_size: number | null; price: number; departure_date: string | null }
const PAST = 'client_id, origin, destination_city, container_size, price, departure_date'
async function priceHints(id: string): Promise<PriceHint[]> {
  const db = createClient()
  const { data: me } = await db.from('shipments').select(PAST).eq('id', id).maybeSingle<Past>()
  if (!me) return []
  const past = () => db.from('shipments').select(PAST).not('price', 'is', null).neq('id', id).order('departure_date', { ascending: false }).limit(200)
  const routed = !!me.origin && !!me.destination_city
  const [mine, route] = await Promise.all([
    me.client_id ? past().eq('client_id', me.client_id) : null,
    routed ? past().eq('origin', me.origin!).eq('destination_city', me.destination_city!) : null,
  ])
  const sameRoute = (p: Past) => routed && p.origin === me.origin && p.destination_city === me.destination_city && p.container_size === me.container_size
  const own = (mine?.data ?? []) as Past[], others = ((route?.data ?? []) as Past[]).filter(p => p.client_id !== me.client_id && sameRoute(p))
  const where = `${me.origin} → ${me.destination_city}${me.container_size ? `, ${me.container_size} ft` : ''}`
  const hint = (label: string, list: Past[]): PriceHint[] => (list.length ? [{ label, price: list[0].price, note: `${list.length > 1 ? `последняя из ${list.length}` : 'одна перевозка'}${list[0].departure_date ? ` · ${fmtDate(list[0].departure_date)}` : ''}` }] : [])
  return [
    ...hint(`Этот клиент, ${where}`, own.filter(sameRoute)),
    ...hint('Этот клиент, прошлая перевозка', own),
    ...hint(`Другие клиенты, ${where}`, others),
  ].filter((h, i, all) => all.findIndex(x => x.price === h.price) === i) // the same figure once
}

const labelCls = 'mb-1 block text-[11px] font-medium uppercase tracking-wider text-slate-500'
const inputCls = 'h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-[13px] text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500/30 focus:border-indigo-300'

// «Принять оплату» on a row: the client's payment for this one shipment becomes an income operation.
// Money reaches an account in its own currency (same rule as the bot, bookedAmount); how many dollars of the
// shipment's price it closes is typed in by hand unless the payment itself is in dollars.
function PayDialog({ row, onClose, onSaved }: { row: Row; onClose: () => void; onSaved: () => void }) {
  const owed = Math.max(debt(row) ?? 0, 0)
  const [accounts, setAccounts] = useState<{ id: string; name: string; currency: string }[]>([])
  const [f, setF] = useState({ account_id: '', amount: owed ? String(owed) : '', currency: 'USD', rate: '', account_amount: '', shipment_usd: '', date: new Date().toLocaleDateString('sv-SE') })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [files, setFiles] = useState<File[]>([]) // receipt, transfer screenshot, any paper for this payment
  const contractNo = row.contract_no ?? pdfNo(row.contract_pdf)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => { setError(''); setF(x => {
    const y = { ...x, [k]: e.target.value }
    if ((k === 'amount' || k === 'rate') && Number(y.amount) > 0 && Number(y.rate) > 0) y.account_amount = String(Math.round(Number(y.amount) * Number(y.rate) * 100) / 100)
    return y
  }) }
  const pick = (k: keyof typeof f) => (value: string) => set(k)({ target: { value } })

  useEffect(() => { createClient().from('accounts').select('id, name, currency').is('archived_at', null).order('name').then(({ data }) => setAccounts(data ?? [])) }, [])

  const account = accounts.find(a => a.id === f.account_id)
  const converted = !!account && account.currency !== f.currency
  const inUsd = f.currency === 'USD'

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!account) return setError('Выберите счёт, на который пришли деньги')
    const r = bookedAmount(Number(f.amount), f.currency, account.currency, f.rate ? Number(f.rate) : null, converted && f.account_amount ? Number(f.account_amount) : null)
    if ('error' in r) return setError(r.error)
    const usdPaid = inUsd ? Number(f.amount) : Number(f.shipment_usd)
    if (!(usdPaid > 0)) return setError('Впишите, сколько долларов засчитать по перевозке')
    setSaving(true)
    const db = createClient()
    const { data: { user } } = await db.auth.getUser()
    const urls: string[] = []
    for (const [i, file] of files.entries()) {
      const path = `${row.id}/payments/${Date.now()}_${i}_${safeName(file.name)}`
      const { error } = await db.storage.from('shipment-docs').upload(path, file, { contentType: file.type || undefined })
      if (error) { setSaving(false); return setError(`Не удалось загрузить «${file.name}»: ${error.message}`) }
      urls.push(db.storage.from('shipment-docs').getPublicUrl(path).data.publicUrl)
    }
    const { error } = await db.from('transactions').insert({
      type: 'income', category: 'Оплата от клиента', date: f.date, amount: Number(f.amount), currency: f.currency, rate: r.rate,
      account_id: account.id, account_amount: r.accountAmount, counterparty: row.client?.name ?? null, client_id: row.client_id,
      shipment_id: row.id, shipment_usd: usdPaid, created_by: user?.id ?? null,
      description: `Оплата за ${row.container_number || 'перевозку'}${contractNo ? ` по договору № ${contractNo}` : ''}`, files: urls,
    })
    setSaving(false)
    if (error) return setError('Не удалось записать: ' + error.message)
    onSaved()
  }

  // What is left of the debt once this payment is counted.
  const counted = inUsd ? Number(f.amount) : Number(f.shipment_usd)
  const left = counted > 0 ? owed - counted : null

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent className="gap-0 p-0 sm:max-w-[460px]">
        <DialogHeader className="gap-1 px-5 pb-4 pt-5">
          <DialogTitle className="font-heading text-[18px] font-bold leading-tight text-slate-900">Принять оплату</DialogTitle>
          <DialogDescription className="text-[13px] text-slate-500">
            {row.container_number || 'Без номера'} · {row.client?.name || 'без клиента'}
            {contractNo && <> · {row.contract_pdf
              ? <a href={row.contract_pdf} target="_blank" rel="noreferrer" tabIndex={-1} className="text-indigo-600 hover:underline">договор № {contractNo}</a>
              : `договор № ${contractNo}`}</>}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={save}>
          <div className="max-h-[70vh] space-y-5 overflow-y-auto px-5 pb-5">
            {/* 1. How much: the one figure that matters, with what is owed right above it. */}
            <div>
              <div className="mb-1 flex items-baseline justify-between">
                <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500">Сумма оплаты</span>
                <span className="text-[12px] text-slate-500">долг <span className="font-semibold tabular-nums text-slate-900">{usd(owed)}</span> из {usd(row.price ?? 0)}</span>
              </div>
              <div className="flex h-14 items-center rounded-xl border border-slate-200 bg-white pl-4 pr-2 focus-within:border-indigo-300 focus-within:ring-1 focus-within:ring-indigo-500/30">
                <input autoFocus onFocus={e => e.target.select()} aria-label="Сумма оплаты" type="number" step="any" min="0" required inputMode="decimal" placeholder="0" value={f.amount} onChange={set('amount')}
                  className="min-w-0 flex-1 bg-transparent font-heading text-[24px] font-bold tabular-nums text-slate-900 placeholder:font-normal placeholder:text-slate-300 focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none" />
                <select aria-label="Валюта" value={f.currency} onChange={set('currency')}
                  className="h-9 shrink-0 cursor-pointer rounded-lg bg-slate-100 px-2.5 text-[13px] font-semibold text-slate-700 hover:bg-slate-200 focus:outline-none">
                  {CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              {left != null && (
                <p className={cn('mt-1.5 text-[12px]', left > 0 ? 'text-slate-500' : left === 0 ? 'text-emerald-600' : 'text-amber-600')}>
                  {left > 0 ? <>После оплаты останется долг <span className="font-semibold tabular-nums">{usd(left)}</span></> : left === 0 ? 'Перевозка будет оплачена полностью' : <>Переплата <span className="font-semibold tabular-nums">{usd(-left)}</span></>}
                </p>
              )}
            </div>

            {/* 2. Where the money landed: a few accounts are picked with one tap, many — from a list. */}
            <div>
              <span className={labelCls}>Куда пришли деньги</span>
              {accounts.length > 4 ? (
                <SearchableSelect placeholder="Выберите счёт" options={accounts.map(a => ({ value: a.id, label: `${a.name} · ${a.currency}` }))} value={f.account_id} onChange={pick('account_id')} />
              ) : (
                <div role="radiogroup" aria-label="Счёт" className="grid gap-1 rounded-xl bg-slate-100 p-1">
                  {accounts.map(a => (
                    <button key={a.id} type="button" role="radio" aria-checked={a.id === f.account_id} onClick={() => pick('account_id')(a.id)}
                      className={cn('flex h-10 items-center justify-between gap-3 rounded-lg px-3 text-left text-[13px]', a.id === f.account_id ? 'bg-white font-semibold text-slate-900 shadow-sm' : 'text-slate-600 hover:bg-white/60')}>
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span className={cn('size-4 shrink-0 rounded-full border', a.id === f.account_id ? 'border-[5px] border-slate-900' : 'border-slate-300 bg-white')} aria-hidden="true" />
                        <span className="truncate">{a.name}</span>
                      </span>
                      <span className="shrink-0 text-[12px] font-medium text-slate-400">{a.currency}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* 3. Only when currencies differ: how it was converted and what it closes on the shipment. */}
            {(converted || !inUsd) && (
              <div className="space-y-3 rounded-xl bg-slate-100 p-3">
                {converted && (
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block"><span className={labelCls}>Курс</span><input className={inputCls} type="number" step="any" min="0" value={f.rate} onChange={set('rate')} placeholder={`${account!.currency} за 1 ${f.currency}`} /></label>
                    <label className="block"><span className={labelCls}>Зачислить на счёт, {account!.currency}</span><input className={inputCls} type="number" step="any" min="0" value={f.account_amount} onChange={set('account_amount')} placeholder="по курсу" /></label>
                  </div>
                )}
                {!inUsd && (
                  <label className="block"><span className={labelCls}>Засчитать в счёт долга, $</span>
                    <input className={inputCls} type="number" step="any" min="0" value={f.shipment_usd} onChange={set('shipment_usd')} placeholder={owed ? `до ${owed}` : 'в долларах'} />
                    <span className="mt-1 block text-[12px] text-slate-500">Цена перевозки в долларах — впишите, сколько долларов закрывает этот платёж.</span>
                  </label>
                )}
              </div>
            )}

            {/* 4. Secondary: when and the proof. Not part of the money, so apart from it and quieter. */}
            <div className="divide-y divide-slate-200/70 rounded-xl bg-slate-100 px-3">
              <label className="flex h-12 items-center justify-between gap-3">
                <span className="text-[13px] text-slate-600">Дата оплаты</span>
                <input type="date" required value={f.date} onChange={set('date')} className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-[13px] tabular-nums text-slate-700 focus:border-indigo-300 focus:outline-none" />
              </label>
              <div className="py-2">
                <div className="flex h-8 items-center justify-between gap-3">
                  <span className="text-[13px] text-slate-600">Чек или фото</span>
                  <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-dashed border-slate-300 bg-white px-2.5 text-[13px] font-medium text-slate-600 hover:border-indigo-400 hover:text-indigo-600">
                    <Paperclip className="size-3.5" aria-hidden="true" />Прикрепить
                    <input type="file" multiple className="hidden" onChange={e => { setFiles(x => [...x, ...Array.from(e.target.files ?? [])]); e.target.value = '' }} />
                  </label>
                </div>
                {files.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {files.map((file, i) => (
                      <li key={i} className="flex items-center gap-2 rounded-lg bg-white py-1 pl-2.5 pr-1 text-[13px] text-slate-700">
                        <Paperclip className="size-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                        <span className="min-w-0 flex-1 truncate">{file.name}</span>
                        <button type="button" aria-label={`Убрать ${file.name}`} onClick={() => setFiles(x => x.filter((_, j) => j !== i))}
                          className="flex size-6 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X className="size-3.5" /></button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
            {error && <p role="alert" className="text-[13px] text-red-600">{error}</p>}
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-4">
            <button type="button" onClick={onClose} className="inline-flex h-10 items-center rounded-lg border border-slate-200 bg-white px-4 text-[13px] font-medium text-slate-700 hover:bg-slate-50">Отмена</button>
            <button type="submit" disabled={saving} className="inline-flex h-10 items-center justify-center rounded-lg bg-slate-900 px-5 text-[13px] font-semibold text-white hover:bg-slate-800 disabled:opacity-50">
              {saving ? 'Записываю…' : Number(f.amount) > 0 ? `Принять ${money(Number(f.amount), f.currency)}` : 'Принять оплату'}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// «Операции»: the client payments behind «Оплачено», newest first. A row opens the operation (edit, delete).
function PaysTable({ pays, onOpen }: { pays: Pay[]; onOpen: (id: string) => void }) {
  return (
    // Phones: container over client and date, the sum on the right.
    <table className="w-full table-fixed text-[13px]">
      <thead className="max-md:hidden">
        <tr className="border-b border-slate-100 text-left text-[12px] text-slate-500 [&>th]:py-2.5 [&>th]:font-medium">
          <th className="w-[112px] pl-4 pr-3">Дата</th><th className="w-[142px] pr-3">Контейнер</th><th className="pr-3">Клиент</th>
          <th className="hidden w-[26%] pr-3 lg:table-cell">Куда пришли</th><th className="w-[130px] pr-4 text-right">Сумма, $</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {pays.map(p => {
          const client = payClient(p) || 'Без клиента'
          return (
            <tr key={p.id} onClick={() => onOpen(p.id)} className="h-11 cursor-pointer hover:bg-slate-50/70">
              <td className="hidden whitespace-nowrap pl-4 pr-3 tabular-nums text-slate-600 md:table-cell">{fmtDate(p.date)}</td>
              <td className="py-3 pr-3 max-md:pl-4 md:py-2">
                <button type="button" onClick={e => { e.stopPropagation(); onOpen(p.id) }} aria-label={`Открыть оплату ${p.shipment?.container_number ?? ''} от ${fmtDate(p.date)}`}
                  className="whitespace-nowrap font-semibold tabular-nums text-slate-900 max-md:text-[14px]">{p.shipment?.container_number || 'Без номера'}</button>
                <p className="mt-1 truncate text-slate-500 md:hidden">{fmtDate(p.date)} · {client}</p>
              </td>
              <td className="hidden truncate pr-3 text-slate-600 md:table-cell">{client}</td>
              <td className="hidden truncate pr-3 text-slate-600 lg:table-cell">{p.account?.name ?? 'Без счёта'}</td>
              <td className="w-[120px] whitespace-nowrap pr-4 text-right font-semibold tabular-nums text-slate-900 max-md:text-[14px]">
                {usd(p.usd)}
                {p.currency !== 'USD' && <span className="block text-[12px] font-normal text-slate-400">{money(p.amount, p.currency)}</span>}
              </td>
            </tr>
          )
        })}
      </tbody>
      <tfoot>
        <tr className="border-t border-slate-200 bg-slate-50/60 font-semibold">
          <td className="py-3 pl-4 pr-3 text-slate-500">Итого · {pays.length}</td><td className="hidden md:table-cell" colSpan={2} /><td className="hidden lg:table-cell" />
          <td className="whitespace-nowrap pr-4 text-right tabular-nums text-slate-900">{usd(pays.reduce((t, p) => t + p.usd, 0))}</td>
        </tr>
      </tfoot>
    </table>
  )
}

// Rows come sorted by the loading date, so a month is a run of neighbours.
const groupByMonth = (rows: Row[]) => rows.reduce<{ title: string; rows: Row[] }[]>((groups, s) => {
  const title = new Date(s.departure_date).toLocaleString('ru-RU', { month: 'long', year: 'numeric' }).replace(' г.', '')
  const last = groups[groups.length - 1]
  if (last?.title === title) last.rows.push(s); else groups.push({ title, rows: [s] })
  return groups
}, [])

// Финансы → Перевозки: every shipment — the client's price, what is paid and what is owed.
export default function FinanceShipmentsPage() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [pays, setPays] = useState<Pay[]>([])
  const [section, setSection] = useState<'shipments' | 'pays'>('shipments')
  const [openId, setOpenId] = useState<string | null>(null) // the payment opened from the list
  const [show, setShow] = useState<Show>('debt') // opens on who owes
  const [search, setSearch] = useState('')
  const [paying, setPaying] = useState<Row | null>(null) // the shipment a payment is being taken for
  const [pricing, setPricing] = useState<Row | null>(null) // the shipment whose price is being typed in
  const [asc, setAsc] = useState(false) // loading date: new first unless flipped
  const { openShipment, selectedId } = useShipmentModal()

  const load = () => { loadShipments().then(d => { setRows(d.rows); setPays(d.pays) }) }
  useEffect(load, [selectedId]) // selectedId: the price may change in the shipment window

  const q = search.trim().toLowerCase()
  const found = (rows ?? []).filter(s => !q || [s.container_number, s.client?.name, s.contract_no ?? pdfNo(s.contract_pdf)].some(v => v?.toLowerCase().includes(q)))
  const foundPays = pays.filter(p => !q || [p.shipment?.container_number, payClient(p)].some(v => v?.toLowerCase().includes(q)))
  const priced = found.filter(s => s.price != null)
  const owing = priced.filter(s => debt(s)! > 0)
  const shown = show === 'debt' ? owing : STATES[show] ? found.filter(s => payState(s) === STATES[show]) : show === 'unpriced' ? found.filter(s => s.price == null) : found
  const visible = asc ? [...shown].reverse() : shown
  const sum = (list: Row[], f: (s: Row) => number) => list.reduce((t, s) => t + f(s), 0)

  return (
    <div className="space-y-5 pb-6">
      <FinanceTabs />
      <PageHeader title="Перевозки" subtitle="Цена клиенту, оплата и долг" />

      {/* Phones: low 2×2 tiles, small icon and figure, no hint (the tabs below show the same counts). */}
      <div className="grid grid-cols-2 gap-2 sm:gap-3 max-sm:[&>div]:gap-2 max-sm:[&>div]:p-2.5 max-sm:[&>div>div:first-child]:size-8 max-sm:[&_p:first-child]:text-[16px] max-sm:[&_p>span]:hidden">
        <StatCard icon={Container} label="Перевозок" value={found.length} />
        <StatCard icon={HandCoins} label="Долг клиентов" value={usd(sum(owing, s => debt(s)!))} hint={`${owing.length} перевозок`} />
      </div>

      <div className="flex gap-5 border-b border-slate-200/70">
        {([['shipments', 'Контейнеры'], ['pays', 'Операции']] as const).map(([key, label]) => (
          <button key={key} type="button" aria-pressed={section === key} onClick={() => setSection(key)}
            className={cn('-mb-px border-b-2 pb-2.5 text-[13px]', section === key ? 'border-slate-900 font-semibold text-slate-900' : 'border-transparent font-medium text-slate-400 hover:text-slate-700')}>{label}</button>
        ))}
      </div>

      {/* Gray panel, white table inside: a white card on the white page has no edge. */}
      <div className="rounded-2xl bg-slate-100 pb-3">
        <FilterBar className="px-4 py-3">
          {/* Phones have no room for the tabs: the menu beside the search holds the same filters and shares their value. */}
          {section === 'shipments' && <div className="max-md:hidden [&>div]:bg-slate-200/70">
            <FilterTabs label="Оплата" value={show} onChange={setShow} options={[
              { key: 'debt', label: 'Должны', count: owing.length }, { key: 'part', label: 'Частично', count: found.filter(s => payState(s) === PART).length }, { key: 'paid', label: 'Оплачено', count: priced.length - owing.length }, { key: 'unpriced', label: 'Без цены', count: found.length - priced.length }, { key: 'all', label: 'Все', count: found.length },
            ]} />
          </div>}
          <div className="flex w-full gap-2 md:w-auto">
            <SearchInput value={search} onChange={setSearch} placeholder="Номер, клиент" className="min-w-0 flex-1 md:flex-none" />
            {section === 'shipments' && <Select value={show} onValueChange={v => setShow(v as Show)}>
              {/* Icon only; dark while another filter than the default «Должны» is on. The kit's chevron is hidden. */}
              <SelectTrigger aria-label="Статус оплаты" title="Статус оплаты"
                className={cn('w-9 shrink-0 justify-center px-0 focus-visible:border-slate-400 focus-visible:ring-2 focus-visible:ring-slate-200 data-[size=default]:h-9 [&>svg:last-child]:hidden',
                  show !== 'debt' ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:text-slate-700')}>
                <ListFilter aria-hidden="true" />
              </SelectTrigger>
              {/* Plain rows: dot, name, count in one right-hand column; the picked one is gray. */}
              <SelectContent align="end" alignItemWithTrigger={false} className="min-w-44 bg-white p-1 shadow-lg ring-slate-200">
                {[{ key: 'debt', label: 'Должны', dot: 'bg-slate-900', count: owing.length },
                  ...Object.entries(STATES).map(([key, st]) => ({ key, label: st.label, dot: st.dot, count: found.filter(s => payState(s) === st).length })),
                  { key: 'unpriced', label: 'Без цены', dot: 'border border-slate-400', count: found.length - priced.length }, { key: 'all', label: 'Все', dot: 'bg-slate-300', count: found.length }].map(o => (
                  <SelectPrimitive.Item key={o.key} value={o.key}
                    className={cn('flex h-9 cursor-pointer select-none items-center gap-2.5 rounded-md px-2.5 text-[13px] outline-none',
                      o.key === show ? 'bg-slate-100 font-semibold text-slate-900' : 'text-slate-700 data-highlighted:bg-slate-50')}>
                    <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', o.dot)} />
                    <SelectPrimitive.ItemText className="flex-1 whitespace-nowrap">{o.label}</SelectPrimitive.ItemText>
                    <span className="text-[12px] font-normal tabular-nums text-slate-400">{o.count}</span>
                  </SelectPrimitive.Item>
                ))}
              </SelectContent>
            </Select>}
          </div>
        </FilterBar>

        <div className="mx-3 overflow-hidden rounded-xl bg-white">
        {rows === null ? (
          <div className="space-y-2 p-4">{[...Array(4)].map((_, i) => <div key={i} className="skeleton h-14 w-full rounded-lg" />)}</div>
        ) : section === 'pays' ? (
          foundPays.length ? <PaysTable pays={foundPays} onOpen={setOpenId} /> : <p className="px-6 py-14 text-center text-[14px] font-medium text-slate-500">{q ? 'Ничего не найдено' : 'Оплат по перевозкам пока нет'}</p>
        ) : visible.length === 0 ? (
          <p className="px-6 py-14 text-center text-[14px] font-medium text-slate-500">{q ? 'Ничего не найдено' : 'Перевозок нет'}</p>
        ) : (
          // Real columns, fixed widths so the whole table fits without sideways scrolling.
          // Phones: two columns without a header — number over client, what is left over the status; the rest appears from md up.
          <table className="w-full table-fixed text-[13px]">
            <colgroup>
              <col className="md:w-[200px]" /><col className="hidden w-[110px] min-[1150px]:table-column" /><col className="hidden w-[100px] xl:table-column" /><col className="hidden md:table-column" />
              {MONEY.map(([k]) => <col key={k} className={k === 'debt' ? 'w-[172px] md:w-[110px]' : 'hidden w-[110px] lg:table-column'} />)}
              <col className="hidden w-[56px] md:table-column xl:w-[160px]" />
            </colgroup>
            <thead className="max-md:hidden">
              <tr className="border-b border-slate-100 text-[12px] text-slate-500">
                <th className="px-4 py-2.5 text-left font-medium">Контейнер</th>
                <th className="hidden px-3 py-2.5 text-left font-medium min-[1150px]:table-cell" aria-sort={asc ? 'ascending' : 'descending'}>
                  <button type="button" onClick={() => setAsc(a => !a)} title="Сортировать по дате загрузки" className="inline-flex items-center gap-1 font-medium hover:text-slate-900">
                    Загрузка{createElement(asc ? ArrowUp : ArrowDown, { className: 'size-3.5', 'aria-hidden': true })}
                  </button>
                </th>
                <th className="hidden px-3 py-2.5 text-left font-medium xl:table-cell">Договор</th>
                <th className="px-3 py-2.5 text-left font-medium">Клиент</th>
                {MONEY.map(([k, label, icon]) => (
                  <th key={k} className={cn('px-3 py-2.5 text-right font-medium', k !== 'debt' && 'max-lg:hidden')}>
                    <span className="inline-flex items-center gap-1">{createElement(icon, { className: 'size-3.5', 'aria-hidden': true })}{label}</span>
                  </th>
                ))}
                <th className="hidden md:table-cell"><span className="sr-only">Оплата</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {groupByMonth(visible).map(g => <Fragment key={g.title}>
                <tr className="bg-slate-50/80">
                  <td colSpan={2} className="px-4 py-2 text-[12px] font-semibold text-slate-600 first-letter:uppercase">{g.title} <span className="font-normal text-slate-400">· {g.rows.length}</span></td>
                  {/* The empty cells stand for the columns each width adds (2 on phones, 4, 6, 7, 8): a wider colSpan would add phantom columns. */}
                  <td className="hidden md:table-cell" colSpan={2} /><td className="hidden lg:table-cell" colSpan={2} /><td className="hidden min-[1150px]:table-cell" /><td className="hidden xl:table-cell" />
                </tr>
              {g.rows.map(s => {
                const no = s.contract_no ?? pdfNo(s.contract_pdf)
                const state = payState(s)
                const v: Record<MoneyKey, number | null> = { price: s.price, paid: s.price == null && !s.paid ? null : s.paid, debt: debt(s) }
                return (
                  <tr key={s.id} onClick={() => openShipment(s.id)} className="cursor-pointer hover:bg-slate-50/70">
                    <td className="py-3 pl-4 pr-2 md:px-4 md:py-2.5">
                      <div className="flex items-center gap-2.5">
                        <div className="hidden size-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500 md:flex"><Container className="size-4" aria-hidden="true" /></div>
                        <div className="min-w-0">
                          <p className={cn('whitespace-nowrap font-semibold tabular-nums max-md:text-[14px]', s.container_number ? 'text-slate-900' : 'text-slate-400')}>{s.container_number || 'Без номера'}</p>
                          <p className="mt-1 truncate text-slate-500 md:hidden">{s.client?.name || 'Без клиента'}</p>
                          {state && <Chip tone={state.tone} className="mt-0.5 max-md:hidden">{state.label}</Chip>}
                        </div>
                      </div>
                    </td>
                    <td className="hidden whitespace-nowrap px-3 py-2.5 tabular-nums text-slate-700 min-[1150px]:table-cell">{fmtDate(s.departure_date)}</td>
                    <td className={cn('hidden whitespace-nowrap px-3 py-2.5 tabular-nums xl:table-cell', no ? 'text-slate-700' : 'text-slate-300')}>{no ? `№ ${no}` : '—'}</td>
                    <td className="hidden px-3 py-2.5 md:table-cell">
                      <div className="flex items-center gap-2.5">
                        <div className="hidden size-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-[12px] font-semibold text-slate-600 2xl:flex">{(s.client?.name || '?').charAt(0).toUpperCase()}</div>
                        <p className="truncate font-medium text-slate-800">{s.client?.name || 'Без клиента'}</p>
                      </div>
                    </td>
                    {/* Phones: one figure (what is left, or the price once it is paid) with the status under it. */}
                    <td className="py-3 pl-2 pr-4 text-right md:hidden">
                      {state ? <div className="flex items-center justify-end gap-3">
                        <div>
                          <p className={cn('text-[14px] font-semibold tabular-nums', state === PAID ? 'text-slate-400' : 'text-slate-900')}>{usd(state === PAID ? s.price! : debt(s)!)}</p>
                          <Chip tone={state.tone} className="mt-1">{state.label}</Chip>
                        </div>
                        {state === PAID ? <span className="w-9 shrink-0" /> : ( // the empty slot keeps the figures in one column
                          <button type="button" onClick={e => { e.stopPropagation(); setPaying(s) }} title="Принять оплату" aria-label={`Принять оплату ${s.container_number ?? ''}`}
                            className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 active:bg-slate-100">
                            <HandCoins className="size-4" aria-hidden="true" />
                          </button>
                        )}
                      </div> : <AddPriceButton onClick={() => setPricing(s)} />}
                    </td>
                    {MONEY.map(([k]) => (
                      <td key={k} className={cn('hidden px-3 py-2.5 text-right tabular-nums', k === 'debt' ? 'md:table-cell' : 'lg:table-cell',
                        v[k] == null ? 'text-slate-300' : k === 'debt' ? cn('font-semibold', state?.debt) : k === 'price' ? 'font-medium text-slate-900' : 'text-slate-600')}>
                        {v[k] != null ? usd(v[k]!) : k === 'price'
                          ? <AddPriceButton onClick={() => setPricing(s)} />
                          : '—'}
                      </td>
                    ))}
                    <td className="hidden py-2.5 pl-1 pr-4 text-right md:table-cell">
                      {(debt(s) ?? 0) > 0 && (
                        <button type="button" title="Принять оплату" aria-label="Принять оплату" onClick={e => { e.stopPropagation(); setPaying(s) }}
                          className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 text-[12px] font-medium text-slate-700 hover:border-slate-300 hover:bg-slate-50">
                          <HandCoins className="size-3.5" aria-hidden="true" /><span className="hidden xl:inline">Принять оплату</span>
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
              </Fragment>)}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-200 bg-slate-50/60 font-semibold">
                <td className="px-4 py-3 text-slate-500">Итого<span className="md:hidden"> долг</span> · {visible.length}</td>
                <td className="hidden md:table-cell" /><td className="hidden min-[1150px]:table-cell" /><td className="hidden xl:table-cell" />
                {MONEY.map(([k]) => {
                  const total = visible.reduce((t, s) => t + ((k === 'debt' ? debt(s) : s[k]) ?? 0), 0)
                  return <td key={k} className={cn('px-3 py-3 text-right tabular-nums text-slate-900', k === 'debt' ? 'max-md:pr-4' : 'hidden lg:table-cell')}>{usd(total)}</td>
                })}
                <td className="hidden md:table-cell" />
              </tr>
            </tfoot>
          </table>
        )}
        </div>
      </div>
      {paying && <PayDialog row={paying} onClose={() => setPaying(null)}
        onSaved={() => { load(); setPaying(null) }} />}
      {openId && <OperationPopup id={openId} onClose={() => setOpenId(null)} onChanged={load} />}
      {pricing && <PriceDialog title="Цена клиенту" description="Сколько клиент платит за эту перевозку." field="price" row={pricing}
        detail={[pricing.client?.name || 'Без клиента', `загрузка ${fmtDate(pricing.departure_date)}`].join(' · ')} loadHints={() => priceHints(pricing.id)} onClose={() => setPricing(null)}
        onSaved={price => { setRows(r => r && r.map(x => (x.id === pricing.id ? { ...x, price } : x))); setPricing(null) }} />}
    </div>
  )
}
