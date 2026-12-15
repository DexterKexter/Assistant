'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { createClient } from '@/lib/supabase/client'
import { bookedAmount } from '@/lib/income'
import { money } from '@/lib/accounts'
import { paidUsd } from '@/lib/supplier-debt'
import { CUSTOMS_CATEGORY } from '@/lib/customs-debt'
import { Chip } from '@/components/chip'
import { SearchableSelect } from '@/components/searchable-select'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn, fmtDate } from '@/lib/utils'

export type Payment = {
  id: string; date: string; amount: number; currency: string; rate: number | null; account_amount: number | null; description: string | null
  account: { name: string; currency: string } | null; author: { full_name: string | null } | null
}

const usd = (n: number) => `$${n.toLocaleString('ru-RU', { maximumFractionDigits: 2 })}`

// Payments for customs = expense operations with the «Растаможка» category, newest first.
export async function loadPayments(): Promise<Payment[]> {
  const { data } = await createClient().from('transactions')
    .select('id, date, amount, currency, rate, account_amount, description, account:accounts(name, currency), author:profiles(full_name)')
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
export function PaymentsTable({ payments, onOpen }: { payments: Payment[]; onOpen: (id: string) => void }) {
  if (!payments.length) return <p className="px-6 py-14 text-center text-[14px] font-medium text-slate-500">Оплат пока нет. Запишите первую кнопкой «Оплатить».</p>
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
        {payments.map(p => {
          const paid = paidUsd(p)
          return (
            <tr key={p.id} onClick={() => onOpen(p.id)} className="h-11 cursor-pointer hover:bg-slate-50/70">
              <td className="whitespace-nowrap py-2 pl-4 pr-3 tabular-nums text-slate-500">
                <button type="button" onClick={e => { e.stopPropagation(); onOpen(p.id) }} aria-label={`Открыть оплату от ${fmtDate(p.date)}`}>{fmtDate(p.date)}</button>
              </td>
              <td className="py-2 pr-3">
                <p className="truncate font-medium text-slate-800">{p.description || CUSTOMS_CATEGORY}</p>
                <div className="text-[12px] text-slate-400 md:hidden"><How p={p} /></div>
              </td>
              <td className="hidden py-2 pr-3 text-slate-600 md:table-cell"><How p={p} /></td>
              <td className="hidden truncate pr-3 text-slate-600 lg:table-cell">{p.author?.full_name || '—'}</td>
              {/* Written elsewhere in tenge or dirhams, with no dollar figure: not counted until it is corrected in the operation. */}
              <td className="whitespace-nowrap pr-4 text-right font-semibold tabular-nums text-slate-900">
                {paid > 0 ? usd(paid) : <Chip tone="amber" className="align-middle" title={`${money(p.amount, p.currency)} — в долг не засчитано, нет суммы в долларах`}>не в $</Chip>}
              </td>
            </tr>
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

const labelCls = 'mb-1 block text-[12px] font-medium text-slate-500'
const inputCls = 'h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-[13px] text-slate-800 placeholder:text-slate-400 focus:border-indigo-300 focus:outline-none focus:ring-1 focus:ring-indigo-500/30'

// «Оплатить»: the debt is in dollars, so the payment is typed in dollars; from a tenge or dirham account the rate (or what left the account) is asked too.
export function PayCustoms({ debt, onClose, onSaved }: { debt: number; onClose: () => void; onSaved: () => void }) {
  const [accounts, setAccounts] = useState<{ id: string; name: string; currency: string }[]>([])
  const [f, setF] = useState({ amount: '', account_id: '', rate: '', account_amount: '', date: new Date().toLocaleDateString('sv-SE'), description: '' })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const set = (k: keyof typeof f, v: string) => { setError(''); setF(x => {
    const y = { ...x, [k]: v }
    if (k === 'account_id') { y.rate = ''; y.account_amount = '' } // another account, another currency
    if ((k === 'amount' || k === 'rate') && Number(y.amount) > 0 && Number(y.rate) > 0) y.account_amount = String(Math.round(Number(y.amount) * Number(y.rate) * 100) / 100)
    return y
  }) }
  useEffect(() => { createClient().from('accounts').select('id, name, currency').is('archived_at', null).order('name').then(({ data }) => setAccounts(data ?? [])) }, [])

  const account = accounts.find(a => a.id === f.account_id)
  const converted = !!account && account.currency !== 'USD'
  const amount = Number(f.amount), left = debt - amount

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (saving) return
    if (!account) return setError('Выберите, с какого счёта оплатили')
    const r = bookedAmount(amount, 'USD', account.currency, f.rate ? Number(f.rate) : null, f.account_amount ? Number(f.account_amount) : null)
    if ('error' in r) return setError(r.error)
    setSaving(true)
    const db = createClient()
    const { data: { user } } = await db.auth.getUser()
    const { error } = await db.from('transactions').insert({
      type: 'expense', category: CUSTOMS_CATEGORY, date: f.date, amount, currency: 'USD', rate: r.rate,
      account_id: account.id, account_amount: r.accountAmount, description: f.description.trim() || null, created_by: user?.id ?? null,
    })
    if (error) { setSaving(false); return setError('Не удалось записать: ' + error.message) }
    onSaved()
  }

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent className="gap-0 p-0 sm:max-w-[440px]">
        <DialogHeader className="gap-1 px-5 pb-4 pt-5">
          <DialogTitle className="font-heading text-[18px] font-bold leading-tight text-slate-900">Оплата растаможки</DialogTitle>
          <DialogDescription className="text-[13px] text-slate-500">Текущий долг <span className="font-semibold tabular-nums text-slate-900">{usd(debt)}</span></DialogDescription>
        </DialogHeader>
        <form onSubmit={save}>
          <div className="max-h-[70vh] space-y-4 overflow-y-auto px-5 pb-5">
            <label className="block"><span className={labelCls}>Сумма, $</span>
              <input autoFocus type="number" step="any" min="0" required inputMode="decimal" placeholder="0" value={f.amount} onChange={e => set('amount', e.target.value)} className={cn(inputCls, 'h-12 text-[20px] font-bold tabular-nums')} />
              {amount > 0 && <span className={cn('mt-1.5 block text-[12px]', left < 0 ? 'text-amber-600' : 'text-slate-500')}>
                {left > 0 ? `После оплаты останется долг ${usd(left)}` : left === 0 ? 'Долг будет закрыт полностью' : `Больше текущего долга на ${usd(-left)}`}
              </span>}
            </label>
            <label className="block"><span className={labelCls}>За что</span>
              <input className={inputCls} value={f.description} onChange={e => set('description', e.target.value)} placeholder="Например: контейнеры за декабрь" />
            </label>
            <div><span className={labelCls}>С какого счёта</span>
              <SearchableSelect placeholder="Выберите счёт" options={accounts.map(a => ({ value: a.id, label: `${a.name} · ${a.currency}` }))} value={f.account_id} onChange={v => set('account_id', v)} />
            </div>
            {converted && (
              <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-100 p-3">
                <label className="block"><span className={labelCls}>Курс</span><input className={inputCls} type="number" step="any" min="0" value={f.rate} onChange={e => set('rate', e.target.value)} placeholder={`${account.currency} за 1 $`} /></label>
                <label className="block"><span className={labelCls}>Списано, {account.currency}</span><input className={inputCls} type="number" step="any" min="0" value={f.account_amount} onChange={e => set('account_amount', e.target.value)} placeholder="по курсу" /></label>
              </div>
            )}
            <label className="block"><span className={labelCls}>Дата оплаты</span><input type="date" required className={cn(inputCls, 'tabular-nums')} value={f.date} onChange={e => set('date', e.target.value)} /></label>
            {error && <p role="alert" className="text-[13px] text-red-600">{error}</p>}
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-4">
            <button type="button" onClick={onClose} className="inline-flex h-10 items-center rounded-lg border border-slate-200 bg-white px-4 text-[13px] font-medium text-slate-700 hover:bg-slate-50">Отмена</button>
            <button type="submit" disabled={saving} className="inline-flex h-10 items-center rounded-lg bg-slate-900 px-5 text-[13px] font-semibold text-white hover:bg-slate-800 disabled:opacity-50">{saving ? 'Записываю…' : amount > 0 ? `Оплатить ${usd(amount)}` : 'Оплатить'}</button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
