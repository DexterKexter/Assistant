'use client'

import { Fragment, useEffect, useState, type FormEvent } from 'react'
import { ChevronDown } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { bookedAmount } from '@/lib/income'
import { money } from '@/lib/accounts'
import { paidUsd } from '@/lib/supplier-debt'
import { CUSTOMS_CATEGORY } from '@/lib/customs-debt'
import { Chip } from '@/components/chip'
import { AccountPicker, MoneyAmount, MoneyCurrencyTag, MoneyDetails, MoneyFooter, MoneyItems, MoneyLeftNote, MoneyTextRow, type MoneyItem, moneyInputCls, moneyLabelCls, uploadReceipts } from '@/components/money-dialog'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn, fmtDate } from '@/lib/utils'

export type Payment = {
  id: string; created_at: string; date: string; amount: number; currency: string; rate: number | null; account_amount: number | null; description: string | null; shipment_id: string | null
  shipment: { container_number: string | null } | null; account: { name: string; currency: string } | null; author: { full_name: string | null } | null
}

const usd = (n: number) => `$${n.toLocaleString('ru-RU', { maximumFractionDigits: 2 })}`

// Payments for customs = expense operations with the «Растаможка» category, newest first.
export async function loadPayments(): Promise<Payment[]> {
  const { data } = await createClient().from('transactions')
    .select('id, created_at, date, amount, currency, rate, account_amount, description, shipment_id, shipment:shipments(container_number), account:accounts(name, currency), author:profiles(full_name)')
    .eq('type', 'expense').eq('category', CUSTOMS_CATEGORY).order('date', { ascending: false }).order('created_at', { ascending: false })
  return (data as unknown as Payment[]) ?? []
}

// How it was paid: the account, and under it what left the account when it is not in dollars (a sum is never cut, so it has its own line).
function How({ p }: { p: Payment }) {
  return (
    <>
      <p className="truncate">{p.account?.name ?? 'Без счёта'}</p>
      {p.account && p.account.currency !== p.currency && p.account_amount != null && (
        <p className="whitespace-nowrap text-[12px] tabular-nums text-slate-400">{money(p.account_amount, p.account.currency)}{p.rate && <span className="hidden md:inline"> по курсу {Number(p.rate)}</span>}</p>
      )}
    </>
  )
}

// «Взаиморасчёты»: what we paid for, when, how and how much. A row opens the operation (edit, delete).
// One «Оплатить» for several containers writes an operation per container in a single insert, so they share `created_at`:
// such a batch is shown as one row, and opening it lists how much went to each container.
export function batches(payments: Payment[]): Payment[][] {
  const out: Payment[][] = []
  for (const p of payments) {
    const last = out[out.length - 1]
    if (last && last[0].created_at === p.created_at && last[0].account?.name === p.account?.name) last.push(p)
    else out.push([p])
  }
  return out
}
const containersWord = (n: number) => n % 10 === 1 && n % 100 !== 11 ? 'контейнер' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'контейнера' : 'контейнеров'

export function PaymentsTable({ payments, onOpen }: { payments: Payment[]; onOpen: (id: string) => void }) {
  const [open, setOpen] = useState<string | null>(null) // the batch whose containers are listed
  if (!payments.length) return <p className="px-6 py-14 text-center text-[14px] font-medium text-slate-500">Оплат пока нет. Запишите первую кнопкой «Оплатить».</p>
  // Written elsewhere in tenge or dirhams, with no dollar figure: not counted until it is corrected in the operation.
  const sum = (paid: number, p: Payment) => paid > 0 ? usd(paid) : <Chip tone="amber" className="align-middle" title={`${money(p.amount, p.currency)} — в долг не засчитано, нет суммы в долларах`}>не в $</Chip>
  return (
    // On phones the account moves under «За что» and the author is hidden.
    <table className="w-full table-fixed text-[13px]">
      <thead>
        <tr className="border-b border-slate-100 text-left text-[12px] text-slate-500 [&>th]:py-2.5 [&>th]:font-medium">
          <th className="w-[98px] pl-4 pr-3 sm:w-[112px]">Дата</th>
          <th className="pr-3">За что</th>
          <th className="hidden w-[34%] pr-3 md:table-cell">Как оплатили</th>
          <th className="hidden w-[120px] pr-3 lg:table-cell">Записал</th>
          <th className="w-[104px] pr-4 text-right sm:w-[126px]">Сумма, $</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {batches(payments).map(g => {
          const batch = g.length > 1, first = g[0], isOpen = batch && open === first.id
          // The batch as one payment: the sums of its parts.
          const p = batch ? { ...first, amount: g.reduce((t, x) => t + Number(x.amount), 0), account_amount: g.reduce((t, x) => t + Number(x.account_amount ?? 0), 0) } : first
          const toggle = () => batch ? setOpen(isOpen ? null : first.id) : onOpen(first.id)
          return (
            <Fragment key={first.id}>
              <tr onClick={toggle} className="h-11 cursor-pointer hover:bg-slate-50/70">
                <td className="whitespace-nowrap py-2 pl-4 pr-3 tabular-nums text-slate-600">
                  <button type="button" onClick={e => { e.stopPropagation(); toggle() }} aria-expanded={batch ? isOpen : undefined}
                    aria-label={batch ? `Оплата от ${fmtDate(p.date)} за ${g.length} ${containersWord(g.length)}: показать контейнеры` : `Открыть оплату от ${fmtDate(p.date)}`}>{fmtDate(p.date)}</button>
                </td>
                <td className="py-2 pr-3">
                  <p className="flex items-center gap-1 font-semibold text-slate-900">
                    <span className="truncate">{batch ? `${g.length} ${containersWord(g.length)}` : p.description || [CUSTOMS_CATEGORY, p.shipment?.container_number].filter(Boolean).join(' ')}</span>
                    {batch && <ChevronDown className={cn('size-4 shrink-0 text-slate-400 transition-transform', isOpen && 'rotate-180')} />}
                  </p>
                  <div className="text-[12px] text-slate-400 md:hidden"><How p={p} /></div>
                </td>
                <td className="hidden py-2 pr-3 text-slate-600 md:table-cell"><How p={p} /></td>
                <td className="hidden truncate pr-3 text-slate-600 lg:table-cell">{p.author?.full_name || '—'}</td>
                <td className="whitespace-nowrap pr-4 text-right font-semibold tabular-nums text-slate-900">{sum(g.reduce((t, x) => t + paidUsd(x), 0), p)}</td>
              </tr>
              {isOpen && g.map(x => (
                <tr key={x.id} onClick={() => onOpen(x.id)} className="h-9 cursor-pointer bg-slate-50/70 hover:bg-slate-100/70">
                  <td />
                  <td className="whitespace-nowrap pr-3 text-slate-700">
                    <button type="button" onClick={e => { e.stopPropagation(); onOpen(x.id) }} aria-label={`Открыть оплату за ${x.shipment?.container_number ?? 'контейнер'}`} className="tabular-nums">{x.shipment?.container_number || x.description || 'Без контейнера'}</button>
                  </td>
                  <td className="hidden md:table-cell" /><td className="hidden lg:table-cell" />
                  <td className="whitespace-nowrap pr-4 text-right tabular-nums text-slate-700">{sum(paidUsd(x), x)}</td>
                </tr>
              ))}
            </Fragment>
          )
        })}
      </tbody>
      <tfoot>
        <tr className="border-t border-slate-200 bg-slate-50/60 font-semibold text-slate-900">
          <td className="py-3 pl-4 pr-3">Итого</td><td /><td className="hidden md:table-cell" /><td className="hidden lg:table-cell" />
          <td className="whitespace-nowrap pr-4 text-right tabular-nums">{usd(payments.reduce((t, p) => t + paidUsd(p), 0))}</td>
        </tr>
      </tfoot>
    </table>
  )
}

// «Оплатить» is built like «Принять оплату» (components/money-dialog). The debt is in dollars, so the payment is typed in dollars;
// from a tenge or dirham account the rate (or what left the account) is asked too.
// With `target` it pays for one container: the sum left for it is filled in and the operation is tied to the shipment.
export type PayTarget = { id: string; container_number: string | null; client: string | null; recipient: string | null; left: number | null }
// Without `target` the containers can be picked (`containers`): one operation per container, the receipt shared; none picked = a common payment.
export function PayCustoms({ debt, target, containers, onClose, onSaved }: { debt: number; target?: PayTarget; containers?: PayTarget[]; onClose: () => void; onSaved: () => void }) {
  const [accounts, setAccounts] = useState<{ id: string; name: string; currency: string }[]>([])
  const [f, setF] = useState({ amount: target?.left ? String(target.left) : '', account_id: '', rate: '', account_amount: '', date: new Date().toLocaleDateString('sv-SE'), description: '' })
  const [files, setFiles] = useState<File[]>([])
  const [items, setItems] = useState<MoneyItem[]>([])
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const set = (k: keyof typeof f) => (v: string) => { setError(''); setF(x => {
    const y = { ...x, [k]: v }
    if (k === 'account_id') { y.rate = ''; y.account_amount = '' } // another account, another currency
    if ((k === 'amount' || k === 'rate') && Number(y.amount) > 0 && Number(y.rate) > 0) y.account_amount = String(Math.round(Number(y.amount) * Number(y.rate) * 100) / 100)
    return y
  }) }
  useEffect(() => { createClient().from('accounts').select('id, name, currency').is('archived_at', null).order('name').then(({ data }) => setAccounts(data ?? [])) }, [])

  const account = accounts.find(a => a.id === f.account_id)
  const converted = !!account && account.currency !== 'USD'
  const sum = Math.round(items.reduce((t, i) => t + (Number(i.amount) || 0), 0) * 100) / 100
  const amount = items.length ? sum : Number(f.amount), owed = target ? target.left : debt
  const left = owed == null || !(amount > 0) ? null : Math.round((owed - amount) * 100) / 100

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (saving) return
    if (!account) return setError('Выберите, с какого счёта оплатили')
    if (items.some(i => !(Number(i.amount) > 0))) return setError('Укажите сумму за каждый контейнер')
    const r = bookedAmount(amount, 'USD', account.currency, f.rate ? Number(f.rate) : null, f.account_amount ? Number(f.account_amount) : null)
    if ('error' in r) return setError(r.error)
    setSaving(true)
    const db = createClient()
    const urls = await uploadReceipts(db, `${target?.id ?? 'customs'}/payments`, files)
    if (typeof urls === 'string') { setSaving(false); return setError(urls) }
    const { data: { user } } = await db.auth.getUser()
    const base = { type: 'expense', category: CUSTOMS_CATEGORY, date: f.date, currency: 'USD', rate: r.rate, account_id: account.id, files: urls, created_by: user?.id ?? null }
    const rows = items.length
      ? items.map(i => ({ ...base, amount: Number(i.amount), account_amount: Math.round(r.accountAmount * Number(i.amount) / amount * 100) / 100,
          description: f.description.trim() || `${CUSTOMS_CATEGORY} ${i.label.split(' · ')[0]}`, shipment_id: i.value }))
      : [{ ...base, amount, account_amount: r.accountAmount, shipment_id: target?.id ?? null,
          description: f.description.trim() || (target ? [CUSTOMS_CATEGORY, target.container_number].filter(Boolean).join(' ') : null) }]
    const { error } = await db.from('transactions').insert(rows)
    if (error) { setSaving(false); return setError('Не удалось записать: ' + error.message) }
    onSaved()
  }

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent className="gap-0 p-0 sm:max-w-[460px]">
        <DialogHeader className="gap-1 px-5 pb-4 pt-5">
          <DialogTitle className="font-heading text-[18px] font-bold leading-tight text-slate-900">Оплата растаможки</DialogTitle>
          <DialogDescription className="text-[13px] text-slate-500">
            {target ? [target.container_number || 'Без номера', target.client || 'без клиента', target.recipient].filter(Boolean).join(' · ') : items.length ? `${items.length} конт. — каждому своя оплата` : 'Общая оплата, вычитается из общего долга'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="min-w-0">
          <div className="max-h-[70vh] space-y-5 overflow-y-auto px-5 pb-5">
            <MoneyAmount label="Сумма оплаты" value={items.length ? String(sum) : f.amount} onChange={set('amount')} readOnly={!!items.length} currency={<MoneyCurrencyTag code="USD" />}
              side={owed == null ? 'нет цены по сетке' : <>{target ? 'осталось' : 'долг'} <span className="font-semibold tabular-nums text-slate-900">{usd(owed)}</span></>}
              note={<MoneyLeftNote left={left} fmt={usd} closed={target ? 'Контейнер будет оплачен полностью' : 'Долг будет закрыт полностью'} />} />
            {containers && <MoneyItems label="За какие контейнеры" items={items} onChange={its => { setError(''); setItems(its) }}
              options={containers.map(c => ({ value: c.id, label: [c.container_number || 'Без номера', c.client].filter(Boolean).join(' · '), amount: c.left }))} />}
            <AccountPicker label="С какого счёта" accounts={accounts} value={f.account_id} onChange={set('account_id')} />
            {converted && (
              <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-100 p-3">
                <label className="block"><span className={moneyLabelCls}>Курс</span><input className={moneyInputCls} type="number" step="any" min="0" value={f.rate} onChange={e => set('rate')(e.target.value)} placeholder={`${account.currency} за 1 $`} /></label>
                <label className="block"><span className={moneyLabelCls}>Списано, {account.currency}</span><input className={moneyInputCls} type="number" step="any" min="0" value={f.account_amount} onChange={e => set('account_amount')(e.target.value)} placeholder="по курсу" /></label>
              </div>
            )}
            <MoneyDetails date={f.date} onDate={set('date')} files={files} onFiles={setFiles}>
              <MoneyTextRow label="За что" value={f.description} onChange={set('description')} placeholder={target ? [CUSTOMS_CATEGORY, target.container_number].filter(Boolean).join(' ') : 'контейнеры за декабрь'} />
            </MoneyDetails>
            {error && <p role="alert" className="text-[13px] text-red-600">{error}</p>}
          </div>
          <MoneyFooter onCancel={onClose} saving={saving} label={amount > 0 ? `Оплатить ${usd(amount)}` : 'Оплатить'} />
        </form>
      </DialogContent>
    </Dialog>
  )
}
