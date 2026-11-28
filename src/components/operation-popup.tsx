'use client'

import { useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { ArrowDownLeft, ArrowUpRight, Trash2, Send, PenLine, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useShipmentModal } from '@/lib/shipment-modal'
import { money } from '@/lib/accounts'
import { cn, fmtDate } from '@/lib/utils'

type Op = {
  id: string; type: string; amount: number; currency: string; rate: number | string | null; account_amount: number | string | null
  counterparty: string | null; category: string | null; description: string | null; date: string; created_at: string; source: string | null
  client: { id: string; name: string } | null; account: { name: string; currency: string } | null
  shipment: { id: string; container_number: string | null } | null; author: { full_name: string | null } | null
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
export function OperationModal({ id, onClose, onDeleted }: { id: string; onClose: () => void; onDeleted: () => void }) {
  const { openShipment } = useShipmentModal()
  const [op, setOp] = useState<Op | null | undefined>(undefined)
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    createClient().from('transactions')
      .select('id, type, amount, currency, rate, account_amount, counterparty, category, description, date, created_at, source, client:clients(id, name), account:accounts(name, currency), shipment:shipments(id, container_number), author:profiles(full_name)')
      .eq('id', id).maybeSingle()
      .then(({ data }) => setOp((data as unknown as Op) ?? null))
  }, [id])

  const remove = async () => {
    if (!op || !confirm('Удалить операцию? Остаток счёта пересчитается. Это нельзя отменить.')) return
    setDeleting(true)
    const { error } = await createClient().from('transactions').delete().eq('id', op.id)
    if (error) { setDeleting(false); alert('Не удалось удалить: ' + error.message); return }
    onDeleted()
    onClose()
  }

  if (op === undefined) return <div className="p-5"><div className="skeleton h-40 w-full rounded-2xl" /></div>
  if (op === null) return <p className="px-5 py-14 text-center text-[14px] text-slate-500">Операция не найдена</p>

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
        <Field label="Дата">{fmtDate(op.date)}</Field>
        <Field label="Источник">
          <span className="inline-flex items-center gap-1.5">
            {op.source === 'telegram' ? <><Send className="h-3.5 w-3.5 text-slate-400" /> Telegram-бот</> : <><PenLine className="h-3.5 w-3.5 text-slate-400" /> Вручную</>}
          </span>
        </Field>
        <Field label="Записал">{op.author?.full_name || '—'}</Field>
        <Field label="Создано">{new Date(op.created_at).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' })}</Field>
      </dl>

      {op.description && (
        <div className="rounded-2xl border border-slate-200/70 bg-white p-4">
          <p className="mb-1.5 text-[12px] font-medium text-slate-500">{op.source === 'telegram' ? 'Сообщение в боте' : 'Описание'}</p>
          <p className="whitespace-pre-wrap text-[13px] text-slate-800">{op.description}</p>
        </div>
      )}
      </div>
      <div className="border-t border-white/60 px-5 pt-3">
        <button type="button" onClick={remove} disabled={deleting}
          className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-[13px] font-medium text-red-600 hover:bg-red-50 disabled:opacity-50">
          <Trash2 className="h-4 w-4" /> Удалить
        </button>
      </div>
    </>
  )
}

// Shell: same glass sheet as the account window; bottom sheet on phones.
export function OperationPopup(props: { id: string; onClose: () => void; onDeleted: () => void }) {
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
