'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Plus, Stamp, Receipt, Wallet, Clock } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { StatCard } from '@/components/stat-card'
import { Chip } from '@/components/chip'
import { FilterBar, FilterTabs } from '@/components/filter-bar'
import { OperationPopup } from '@/components/operation-popup'
import { cn, fmtDate } from '@/lib/utils'
import { paidUsd } from '@/lib/supplier-debt'
import { CUSTOMS_CATEGORY, customsAmount, customsDebt, netTons, noAmountReason } from '@/lib/customs-debt'
import { loadPayments, PayCustoms, PaymentsTable, type Payment } from './payments'

type Row = { id: string; container_number: string | null; release_date: string; weight_tons: number | null; estimate?: number | null; client: { name: string } | null }

const tons = (n: number) => n.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const usd = (n: number) => `$${Math.round(n).toLocaleString('ru-RU')}`

// Released containers, page by page (the database returns at most 1000 rows per request), with the grid price for those that have a weight.
export async function loadReleased(): Promise<Row[]> {
  const db = createClient()
  const out: Row[] = []
  for (let from = 0; ; from += 1000) {
    const { data } = await db.from('shipments').select('id, container_number, release_date, weight_tons, client:clients(name)')
      .not('release_date', 'is', null).order('release_date', { ascending: false }).order('id').range(from, from + 999)
    out.push(...((data as unknown as Row[]) ?? []))
    if (!data || data.length < 1000) break
  }
  const missing = out.filter(s => Number(s.weight_tons) > 0).map(s => s.id)
  if (!missing.length) return out
  const { data: est } = await db.rpc('customs_estimates', { ids: missing })
  const byId = new Map((est as { id: string; amount: number }[] | null ?? []).map(e => [e.id, Number(e.amount)]))
  return out.map(s => ({ ...s, estimate: byId.get(s.id) ?? null }))
}

// Dashed «+ Вес» in a row without a weight: the net weight is typed in kg, as in the shipment card. Enter or leaving the field saves, Esc cancels.
function AddWeight({ onSave }: { onSave: (tons: number) => Promise<string | null> }) {
  const [value, setValue] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const save = async () => {
    if (value === null || saving) return
    if (!value.trim()) { setValue(null); setError(''); return }
    const tons = netTons(value)
    if (tons == null) { setError('Введите вес в кг, например 24860'); return }
    setSaving(true)
    setError(await onSave(tons) ?? '')
    setSaving(false)
  }
  if (value === null) return (
    <button type="button" onClick={() => setValue('')}
      className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-lg border border-dashed align-middle border-slate-300 px-2 text-[12px] font-medium text-slate-500 hover:border-indigo-400 hover:bg-indigo-50/60 hover:text-indigo-600">
      <Plus className="size-3.5" aria-hidden="true" />Вес
    </button>
  )
  return (
    <>
      <input autoFocus inputMode="decimal" value={value} disabled={saving} placeholder="кг" aria-label="Вес нетто, кг" aria-invalid={!!error}
        onChange={e => { setValue(e.target.value); setError('') }} onBlur={save}
        onKeyDown={e => { if (e.key === 'Enter') save(); if (e.key === 'Escape') { setValue(null); setError('') } }}
        className="h-7 w-[84px] rounded-lg border border-slate-300 bg-white px-2 text-right text-[13px] font-normal tabular-nums text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-1 focus:ring-indigo-400 disabled:opacity-50" />
      {error && <span role="alert" className="block whitespace-normal pt-0.5 text-[11px] font-normal leading-tight text-red-600">{error}</span>}
    </>
  )
}

// Долг за растаможку: released containers × grid price by weight, minus expense operations with the «Растаможка» category.
// `paying`: the «Оплатить» button lives in the page header.
export function CustomsDebt({ paying, onPayClose }: { paying: boolean; onPayClose: () => void }) {
  const router = useRouter()
  const [rows, setRows] = useState<Row[] | null>(null)
  const [payments, setPayments] = useState<Payment[] | null>(null)
  const [section, setSection] = useState<'containers' | 'payments'>('containers')
  const [openId, setOpenId] = useState<string | null>(null) // the payment opened from the table
  const [tab, setTab] = useState<'all' | 'sum' | 'none'>('all')

  useEffect(() => {
    loadReleased().then(setRows)
    loadPayments().then(setPayments)
  }, [])

  // The database prices the container from the grid as soon as the weight is saved (customs_charges), so the price is read back.
  const saveWeight = async (id: string, tons: number) => {
    const db = createClient()
    const { data, error } = await db.from('shipments').update({ weight_tons: tons }).eq('id', id).select('id')
    if (error || !data?.length) return `Не сохранилось${error ? `: ${error.message}` : ''}`
    const { data: est } = await db.rpc('customs_estimates', { ids: [id] })
    const amount = (est as { amount: number }[] | null)?.[0]?.amount
    setRows(rs => rs && rs.map(s => (s.id === id ? { ...s, weight_tons: tons, estimate: amount == null ? null : Number(amount) } : s)))
    return null
  }

  const all = rows ?? []
  const paid = (payments ?? []).reduce((t, p) => t + paidUsd(p), 0)
  const { accrued, debt, noAmount } = customsDebt(all, paid)
  const visible = tab === 'all' ? all : all.filter(s => (customsAmount(s) == null) === (tab === 'none'))

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard icon={Stamp} label="Выпущено контейнеров" value={all.length} hint={noAmount ? `${noAmount} без цены` : undefined} />
        <StatCard icon={Receipt} label="Начислено" value={usd(accrued)} hint="по весу и сетке" />
        <StatCard icon={Wallet} label="Оплачено" value={usd(paid)} hint={`расходы «${CUSTOMS_CATEGORY}»`} />
        <StatCard icon={Clock} label="Текущий долг" value={usd(debt)} hint="начислено минус оплаты" />
      </div>

      <div className="flex gap-5 border-b border-slate-200/70">
        {([['containers', 'Контейнеры'], ['payments', 'Взаиморасчёты']] as const).map(([key, label]) => (
          <button key={key} type="button" aria-pressed={section === key} onClick={() => setSection(key)}
            className={cn('-mb-px border-b-2 pb-2.5 text-[13px]', section === key ? 'border-slate-900 font-semibold text-slate-900' : 'border-transparent font-medium text-slate-400 hover:text-slate-700')}>{label}</button>
        ))}
      </div>

      {section === 'payments' ? (
        <div className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white">
          {payments === null ? <div className="skeleton m-4 h-10 rounded-lg" /> : <PaymentsTable payments={payments} onOpen={setOpenId} />}
        </div>
      ) : (
      <div className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white">
        <FilterBar className="border-b border-slate-100 px-4 py-3">
          <FilterTabs label="Выпущенные контейнеры" value={tab} onChange={setTab}
            options={[{ key: 'all', label: 'Все', count: all.length }, { key: 'sum', label: 'С ценой', count: all.length - noAmount }, { key: 'none', label: 'Нет цены', count: noAmount }]} />
        </FilterBar>
        {rows === null ? (
          <div className="space-y-2 p-4">{[...Array(3)].map((_, i) => <div key={i} className="skeleton h-10 w-full rounded-lg" />)}</div>
        ) : visible.length === 0 ? (
          <p className="px-6 py-10 text-center text-[14px] font-medium text-slate-500">{{ all: 'Выпущенных контейнеров пока нет', sum: 'Выпущенных контейнеров с ценой нет', none: 'У всех выпущенных есть цена' }[tab]}</p>
        ) : (
          // On narrow screens the date moves under the container number and the weight is hidden; «+ Вес» takes the place of the «нет веса» chip.
          <table className="w-full table-fixed text-[13px]">
            <thead>
              <tr className="border-b border-slate-100 text-left text-[12px] text-slate-500 [&>th]:py-2.5 [&>th]:font-medium">
                <th className="w-[136px] pl-4 pr-3 sm:w-[160px]">Контейнер</th>
                <th className="hidden w-[112px] pr-3 lg:table-cell">Выпущен</th>
                <th className="pr-3">Клиент</th>
                <th className="hidden w-[112px] pr-3 text-right lg:table-cell">Вес, т</th>
                <th className="w-[118px] pr-4 text-right sm:w-[140px]">Цена, $</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visible.map(s => {
                const amount = customsAmount(s), href = `/dashboard/shipments/${s.id}`, weighed = Number(s.weight_tons) > 0
                return (
                  <tr key={s.id} onClick={() => router.push(href)} className="h-11 cursor-pointer hover:bg-slate-50/70">
                    <td className="whitespace-nowrap py-2 pl-4 pr-3">
                      <Link href={href} onClick={e => e.stopPropagation()} className="font-semibold tabular-nums text-slate-900">{s.container_number || 'без номера'}</Link>
                      <span className="block text-[12px] tabular-nums text-slate-400 lg:hidden">{fmtDate(s.release_date)}</span>
                    </td>
                    <td className="hidden whitespace-nowrap pr-3 tabular-nums text-slate-500 lg:table-cell">{fmtDate(s.release_date)}</td>
                    <td className="truncate pr-3 font-medium text-slate-800">{s.client?.name ?? <span className="text-slate-300">—</span>}</td>
                    <td onClick={weighed ? undefined : e => e.stopPropagation()} className="hidden whitespace-nowrap pr-3 text-right font-medium tabular-nums text-slate-800 lg:table-cell">{weighed ? tons(Number(s.weight_tons)) : <AddWeight onSave={t => saveWeight(s.id, t)} />}</td>
                    <td className="whitespace-nowrap pr-4 text-right font-semibold tabular-nums text-slate-900">
                      {amount != null ? usd(amount) : <Chip tone="amber" className={weighed ? 'align-middle' : 'hidden align-middle lg:inline-flex'}>{noAmountReason(s)}</Chip>}
                      {!weighed && <span onClick={e => e.stopPropagation()} className="lg:hidden"><AddWeight onSave={t => saveWeight(s.id, t)} /></span>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
      )}

      {paying && rows && payments && <PayCustoms debt={debt} onClose={onPayClose} onSaved={() => { onPayClose(); setSection('payments'); loadPayments().then(setPayments) }} />}
      {openId && <OperationPopup id={openId} onClose={() => setOpenId(null)} onChanged={() => loadPayments().then(setPayments)} />}
    </>
  )
}
