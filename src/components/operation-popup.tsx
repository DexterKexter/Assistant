'use client'

import { confirmDialog } from '@/components/confirm-dialog'
import { useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { ArrowDownLeft, ArrowUpRight, Trash2, Send, PenLine, X, Pencil } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useShipmentModal } from '@/lib/shipment-modal'
import { CURRENCIES, money } from '@/lib/accounts'
import { bookedAmount } from '@/lib/income'
import { TRANSACTION_CATEGORIES } from '@/types/database'
import { SearchableSelect } from '@/components/searchable-select'
import { useProfile } from '@/lib/useProfile'
import { FilterTabs } from '@/components/filter-bar'
import { cn, fmtDate } from '@/lib/utils'

type Op = {
  id: string; account_id: string | null; client_id: string | null; type: string; amount: number; currency: string; rate: number | string | null; account_amount: number | string | null
  counterparty: string | null; category: string | null; description: string | null; date: string; created_at: string; source: string | null; shipment_usd: number | string | null; files: string[] | null
  client: { id: string; name: string } | null; account: { name: string; currency: string } | null
  shipment: { id: string; container_number: string | null } | null; author: { full_name: string | null } | null
}

// Edits and deletes go through the server so the «Финансы» group gets told; returns an error text or null.
async function opRequest(body: object): Promise<string | null> {
  const res = await fetch('/api/finance/operation', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return res.ok ? null : ((await res.json().catch(() => null))?.error ?? 'ошибка сервера')
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 px-4 py-3">
      <dt className="shrink-0 text-[13px] text-slate-500">{label}</dt>
      <dd className="min-w-0 text-right text-[13px] font-medium text-slate-900">{children}</dd>
    </div>
  )
}

// Operation details as a popup over the list (Операции, Контрагенты). `onDeleted` lets the list reload.
export function OperationModal({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const { openShipment } = useShipmentModal()
  const [op, setOp] = useState<Op | null | undefined>(undefined)
  const [deleting, setDeleting] = useState(false)
  const [editing, setEditing] = useState(false)
  const [reload, setReload] = useState(0)
  // Same rule as RLS on transactions: only the accountant and admins change operations.
  const { profile } = useProfile()
  const canEdit = profile?.role === 'accountant' || profile?.role === 'admin'

  useEffect(() => {
    createClient().from('transactions')
      .select('id, account_id, client_id, type, amount, currency, rate, account_amount, counterparty, category, description, date, created_at, source, shipment_usd, files, client:clients(id, name), account:accounts(name, currency), shipment:shipments(id, container_number), author:profiles(full_name)')
      .eq('id', id).maybeSingle()
      .then(({ data }) => setOp((data as unknown as Op) ?? null))
  }, [id, reload])

  const remove = async () => {
    if (!op || !(await confirmDialog('Удалить операцию? Остаток счёта пересчитается. Это нельзя отменить.'))) return
    setDeleting(true)
    const error = await opRequest({ action: 'delete', id: op.id })
    if (error) { setDeleting(false); alert('Не удалось удалить: ' + error); return }
    onChanged()
    onClose()
  }

  if (op === undefined) return <div className="p-5"><div className="skeleton h-40 w-full rounded-2xl" /></div>
  if (op === null) return <p className="px-5 py-14 text-center text-[14px] text-slate-500">Операция не найдена</p>

  if (editing) return <OperationEdit op={op} onCancel={() => setEditing(false)} onSaved={() => { setEditing(false); setReload(r => r + 1); onChanged() }} />

  const expense = op.type === 'expense'
  const Icon = expense ? ArrowUpRight : ArrowDownLeft
  const cur = op.account?.currency ?? op.currency
  const booked = Number(op.account_amount ?? op.amount)
  const converted = cur !== op.currency

  return (
    <>
      <div className="flex items-center justify-between border-b border-white/60 px-5 pb-3 pt-3">
        <p className="font-heading text-[15px] font-bold text-slate-900">{expense ? 'Расход' : 'Приход'} · {fmtDate(op.date)}</p>
        <button type="button" onClick={onClose} aria-label="Закрыть" className="flex h-8 w-8 items-center justify-center rounded-full bg-white/50 active:bg-white/80"><X className="h-4 w-4 text-slate-500" /></button>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">

      {/* Main figure: what reached the account; the original payment under it when it was in another currency. */}
      <div className="flex items-center gap-4 rounded-2xl bg-slate-100 p-5">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white text-slate-600 shadow-sm"><Icon className="h-5 w-5" /></div>
        <div className="min-w-0">
          <p className={cn('font-heading text-[26px] font-bold leading-tight tabular-nums', expense ? 'text-red-600' : 'text-emerald-600')}>{expense ? '−' : '+'}{money(booked, cur)}</p>
          <p className="truncate text-[13px] text-slate-500">
            {converted ? `${money(op.amount, op.currency)}${op.rate ? ` по курсу ${Number(op.rate)}` : ''}` : (op.account?.name ?? 'Без счёта')}
          </p>
        </div>
      </div>

      <dl className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200/70 bg-white">
        <Field label="Контрагент">
          {op.client ? <Link href={`/dashboard/clients/${op.client.id}`} onClick={onClose} className="text-indigo-600 hover:underline">{op.counterparty || op.client.name}</Link> : (op.counterparty || '—')}
          {!op.client && op.counterparty && <span className="block text-[12px] font-normal text-slate-400">нет в клиентах</span>}
        </Field>
        <Field label="Счёт">{op.account ? `${op.account.name} · ${op.account.currency}` : '—'}</Field>
        {converted && <Field label="Сумма платежа">{money(op.amount, op.currency)}</Field>}
        {converted && op.rate && <Field label="Курс">{Number(op.rate)}</Field>}
        <Field label="Зачислено на счёт">{money(booked, cur)}</Field>
        <Field label="Категория">{op.category || '—'}</Field>
        {op.shipment && (
          <Field label="Контейнер">
            <button type="button" onClick={() => { onClose(); openShipment(op.shipment!.id) }} className="font-mono text-indigo-600 hover:underline">{op.shipment.container_number || 'Перевозка'}</button>
          </Field>
        )}
        {op.shipment && op.shipment_usd != null && <Field label="Засчитано по перевозке">{money(Number(op.shipment_usd), 'USD')}</Field>}
        <Field label="Дата">{fmtDate(op.date)}</Field>
        <Field label="Источник">
          <span className="inline-flex items-center gap-1.5">
            {op.source === 'telegram' ? <><Send className="h-3.5 w-3.5 text-slate-400" /> Telegram-бот</> : <><PenLine className="h-3.5 w-3.5 text-slate-400" /> Вручную</>}
          </span>
        </Field>
        <Field label="Записал">{op.author?.full_name || '—'}</Field>
        <Field label="Создано">{new Date(op.created_at).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' })}</Field>
      </dl>

      {!!op.files?.length && (
        <div className="rounded-2xl border border-slate-200/70 bg-white p-4">
          <p className="mb-1.5 text-[12px] font-medium text-slate-500">Файлы</p>
          <ul className="space-y-1">
            {op.files.map(url => (
              <li key={url}><a href={url} target="_blank" rel="noreferrer" className="block truncate text-[13px] text-indigo-600 hover:underline">
                {decodeURIComponent(url.split('/').pop() ?? 'файл').replace(/^\d+_\d+_/, '')}
              </a></li>
            ))}
          </ul>
        </div>
      )}

      {op.description && (
        <div className="rounded-2xl border border-slate-200/70 bg-white p-4">
          <p className="mb-1.5 text-[12px] font-medium text-slate-500">{op.source === 'telegram' ? 'Сообщение в боте' : 'Описание'}</p>
          <p className="whitespace-pre-wrap text-[13px] text-slate-800">{op.description}</p>
        </div>
      )}
      </div>
      {canEdit && <div className="flex gap-2 border-t border-white/60 px-5 pt-3">
        <button type="button" onClick={() => setEditing(true)}
          className="inline-flex h-9 items-center gap-2 rounded-lg bg-slate-900 px-3 text-[13px] font-medium text-white hover:bg-slate-800">
          <Pencil className="h-4 w-4" /> Изменить
        </button>
        <button type="button" onClick={remove} disabled={deleting}
          className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-[13px] font-medium text-red-600 hover:bg-red-50 disabled:opacity-50">
          <Trash2 className="h-4 w-4" /> Удалить
        </button>
      </div>}
    </>
  )
}

// Shell: same glass sheet as the account window; bottom sheet on phones.
export function OperationPopup(props: { id: string; onClose: () => void; onChanged: () => void }) {
  return (
    <div data-overlay className="fixed inset-0 z-[100] flex items-end justify-center md:items-center md:p-4" onClick={props.onClose}
      onKeyDown={e => { if (e.key === 'Escape') props.onClose() }}>
      <div className="absolute inset-0 bg-black/30 backdrop-blur-sm animate-in fade-in duration-150" />
      <div role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}
        className="relative mx-3 mb-3 flex max-h-[92vh] w-full flex-col overflow-hidden rounded-[28px] border border-white/60 bg-gradient-to-br from-indigo-50/70 via-white/60 to-violet-50/70 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_12px_40px_-4px_rgba(79,70,229,0.25),0_4px_12px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_0_rgba(255,255,255,0.8)] backdrop-blur-[24px] backdrop-saturate-200 animate-in slide-in-from-bottom duration-200 md:mx-0 md:mb-0 md:max-w-[560px] md:zoom-in-95">
        <OperationModal {...props} />
      </div>
    </div>
  )
}

const labelCls = 'mb-1 block text-[11px] font-medium uppercase tracking-wider text-slate-500'
// Same field style as the new request window.
const inputCls = 'h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-[13px] text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500/30 focus:border-indigo-300'

// Edit form inside the same popup. Account amount follows the same rule as the bot (bookedAmount).
function OperationEdit({ op, onCancel, onSaved }: { op: Op; onCancel: () => void; onSaved: () => void }) {
  const [accounts, setAccounts] = useState<{ id: string; name: string; currency: string }[]>([])
  const [clients, setClients] = useState<{ id: string; name: string }[]>([])
  const [f, setF] = useState({
    type: op.type, date: op.date, counterparty: op.counterparty ?? '', client_id: op.client_id ?? '', account_id: op.account_id ?? '',
    amount: String(op.amount), currency: op.currency, rate: op.rate == null ? '' : String(Number(op.rate)),
    account_amount: op.account_amount == null ? '' : String(Number(op.account_amount)), category: op.category ?? '', description: op.description ?? '',
    shipment_id: op.shipment?.id ?? '', shipment_usd: op.shipment_usd == null ? '' : String(Number(op.shipment_usd)),
  })
  const [shipments, setShipments] = useState<{ id: string; container_number: string | null }[]>([])
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  // Changing the amount or the rate recomputes the account amount, so a stale one never wins over the new rate.
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF(x => {
    const y = { ...x, [k]: e.target.value }
    if ((k === 'amount' || k === 'rate') && Number(y.amount) > 0 && Number(y.rate) > 0) y.account_amount = String(Math.round(Number(y.amount) * Number(y.rate) * 100) / 100)
    return y
  })
  const pick = (k: keyof typeof f) => (value: string) => set(k)({ target: { value } })

  useEffect(() => {
    const db = createClient()
    Promise.all([
      db.from('accounts').select('id, name, currency').is('archived_at', null).order('name'),
      db.from('clients').select('id, name').order('name').limit(1000),
    ]).then(([a, c]) => { setAccounts(a.data ?? []); setClients(c.data ?? []) })
  }, [])

  // The payment goes to one shipment: the client's own ones when the client is known.
  useEffect(() => {
    let q = createClient().from('shipments').select('id, container_number').order('created_at', { ascending: false }).limit(1000)
    if (f.client_id) q = q.eq('client_id', f.client_id)
    q.then(({ data }) => setShipments(data ?? []))
  }, [f.client_id])

  const account = accounts.find(a => a.id === f.account_id)
  const converted = !!account && account.currency !== f.currency

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!account) return setError('Выберите счёт')
    const r = bookedAmount(Number(f.amount), f.currency, account.currency, f.rate ? Number(f.rate) : null, converted && f.account_amount ? Number(f.account_amount) : null)
    if ('error' in r) return setError(r.error)
    const paid = f.type === 'income' && f.shipment_id
    if (paid && !(Number(f.shipment_usd) > 0)) return setError('Впишите, сколько долларов засчитать по перевозке')
    setSaving(true)
    const error = await opRequest({ action: 'update', id: op.id, changes: {
      type: f.type, date: f.date, counterparty: f.counterparty.trim() || null, client_id: f.client_id || null, account_id: f.account_id,
      amount: Number(f.amount), currency: f.currency, rate: r.rate, account_amount: r.accountAmount, category: f.category || null, description: f.description || null,
      // An expense keeps the container it was paid for (customs); the form shows the link only for income.
      shipment_id: paid || (f.type === 'expense' && op.type === 'expense') ? f.shipment_id || null : null, shipment_usd: paid ? Number(f.shipment_usd) : null,
    } })
    setSaving(false)
    if (error) return setError('Не удалось сохранить: ' + error)
    onSaved()
  }

  return (
    <form onSubmit={save} className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between border-b border-white/60 px-5 pb-3 pt-3">
        <p className="font-heading text-[15px] font-bold text-slate-900">Изменить операцию</p>
        <button type="button" onClick={onCancel} aria-label="Отмена" className="flex h-8 w-8 items-center justify-center rounded-full bg-white/50 active:bg-white/80"><X className="h-4 w-4 text-slate-500" /></button>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
        <div className="flex">{/* flex: the segmented control keeps its own width instead of stretching */}
          <FilterTabs label="Тип операции" value={f.type} onChange={pick('type')} options={[{ key: 'income', label: 'Приход' }, { key: 'expense', label: 'Расход' }]} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="block"><span className={labelCls}>Контрагент</span><input className={inputCls} value={f.counterparty} onChange={set('counterparty')} /></label>
          <div><span className={labelCls}>Клиент в базе</span>
            <SearchableSelect placeholder="Не привязан" options={clients.map(c => ({ value: c.id, label: c.name }))} value={f.client_id} onChange={pick('client_id')} />
          </div>
        </div>
        <div><span className={labelCls}>Счёт *</span>
          <SearchableSelect placeholder="Выберите счёт" options={accounts.map(a => ({ value: a.id, label: `${a.name} · ${a.currency}` }))} value={f.account_id} onChange={pick('account_id')} />
        </div>
        <div className="grid grid-cols-[1fr_110px] gap-3">
          <label className="block"><span className={labelCls}>Сумма *</span><input className={inputCls} type="number" step="any" min="0" required value={f.amount} onChange={set('amount')} /></label>
          <div><span className={labelCls}>Валюта</span>
            <SearchableSelect options={CURRENCIES.map(c => ({ value: c, label: c }))} value={f.currency} onChange={pick('currency')} />
          </div>
        </div>
        {converted && (
          <div className="grid grid-cols-2 gap-3">
            <label className="block"><span className={labelCls}>Курс</span><input className={inputCls} type="number" step="any" min="0" value={f.rate} onChange={set('rate')} placeholder={`${account!.currency} за 1 ${f.currency}`} /></label>
            <label className="block"><span className={labelCls}>На счёт, {account!.currency}</span><input className={inputCls} type="number" step="any" min="0" value={f.account_amount} onChange={set('account_amount')}
              placeholder={f.rate && f.amount ? String(Math.round(Number(f.amount) * Number(f.rate) * 100) / 100) : 'по курсу'} /></label>
          </div>
        )}
        {f.type === 'income' && (
          <div className="grid grid-cols-[1fr_150px] gap-3">
            <div><span className={labelCls}>Оплата за перевозку</span>
              <SearchableSelect placeholder="Не привязана" options={shipments.map(s => ({ value: s.id, label: s.container_number || 'Без номера' }))} value={f.shipment_id} onChange={pick('shipment_id')} />
            </div>
            <label className="block"><span className={labelCls}>Засчитать, $</span><input className={inputCls} type="number" step="any" min="0" disabled={!f.shipment_id} value={f.shipment_usd} onChange={set('shipment_usd')}
              placeholder={f.currency === 'USD' ? f.amount : 'в долларах'} /></label>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <label className="block"><span className={labelCls}>Дата</span><input className={inputCls} type="date" required value={f.date} onChange={set('date')} /></label>
          <div><span className={labelCls}>Категория</span>
            <SearchableSelect options={[...new Set([...TRANSACTION_CATEGORIES, ...(f.category ? [f.category] : [])])].map(c => ({ value: c, label: c }))} value={f.category} onChange={pick('category')} />
          </div>
        </div>
        <label className="block"><span className={labelCls}>Описание</span>
          <textarea className={cn(inputCls, 'h-20 py-2')} value={f.description} onChange={set('description')} />
        </label>
        {error && <p role="alert" className="text-[13px] text-red-600">{error}</p>}
      </div>
      <div className="flex gap-2 border-t border-white/60 px-5 pt-3">
        <button type="submit" disabled={saving} className="inline-flex h-9 items-center rounded-lg bg-slate-900 px-4 text-[13px] font-medium text-white hover:bg-slate-800 disabled:opacity-50">{saving ? 'Сохраняю…' : 'Сохранить'}</button>
        <button type="button" onClick={onCancel} className="inline-flex h-9 items-center rounded-lg border border-slate-200 bg-white px-4 text-[13px] font-medium text-slate-700">Отмена</button>
      </div>
    </form>
  )
}
