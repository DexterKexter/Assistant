'use client'

import { useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { ArrowLeft, ArrowDownLeft, ArrowUpRight, Trash2, Send, PenLine } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useShipmentModal } from '@/lib/shipment-modal'
import { PageHeader, PageAction } from '@/components/page-header'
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

export default function OperationPage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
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
    router.push('/dashboard/finance')
  }

  const back = (
    <Link href="/dashboard/finance" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-slate-500 hover:text-slate-800">
      <ArrowLeft className="h-4 w-4" /> Операции
    </Link>
  )
  if (op === undefined) return <div className="space-y-4">{back}<div className="skeleton h-40 w-full rounded-2xl" /></div>
  if (op === null) return <div className="space-y-4">{back}<p className="py-14 text-center text-[14px] text-slate-500">Операция не найдена</p></div>

  const expense = op.type === 'expense'
  const Icon = expense ? ArrowUpRight : ArrowDownLeft
  const cur = op.account?.currency ?? op.currency
  const booked = Number(op.account_amount ?? op.amount)
  const converted = cur !== op.currency

  return (
    <div className="mx-auto max-w-2xl space-y-5 pb-6">
      {back}
      <PageHeader title={expense ? 'Расход' : 'Приход'} subtitle={fmtDate(op.date)}>
        <PageAction icon={Trash2} variant="secondary" onClick={remove} disabled={deleting}>Удалить</PageAction>
      </PageHeader>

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
          {op.client ? <Link href={`/dashboard/clients/${op.client.id}`} className="text-indigo-600 hover:underline">{op.counterparty || op.client.name}</Link> : (op.counterparty || '—')}
          {!op.client && op.counterparty && <span className="block text-[12px] font-normal text-slate-400">нет в клиентах</span>}
        </Field>
        <Field label="Счёт">{op.account ? `${op.account.name} · ${op.account.currency}` : '—'}</Field>
        {converted && <Field label="Сумма платежа">{money(op.amount, op.currency)}</Field>}
        {converted && op.rate && <Field label="Курс">{Number(op.rate)}</Field>}
        <Field label="Зачислено на счёт">{money(booked, cur)}</Field>
        <Field label="Категория">{op.category || '—'}</Field>
        {op.shipment && (
          <Field label="Контейнер">
            <button type="button" onClick={() => openShipment(op.shipment!.id)} className="font-mono text-indigo-600 hover:underline">{op.shipment.container_number || 'Перевозка'}</button>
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
  )
}
