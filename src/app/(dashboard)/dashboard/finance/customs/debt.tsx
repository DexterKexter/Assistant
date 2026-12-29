'use client'

import { Fragment, useEffect, useRef, useState } from 'react'
import { useShipmentModal } from '@/lib/shipment-modal'
import { Banknote, Check, Container, Plus, Stamp, Clock } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { StatCard } from '@/components/stat-card'
import { Chip, containerTypeTone } from '@/components/chip'
import { FilterBar, FilterTabs, SearchInput } from '@/components/filter-bar'
import { OperationPopup } from '@/components/operation-popup'
import { cn, fmtDate } from '@/lib/utils'
import { paidUsd } from '@/lib/supplier-debt'
import { customsAmount, customsDebt, customsLeft, netTons, noAmountReason, paidByShipment } from '@/lib/customs-debt'
import { loadPayments, PayCustoms, PaymentsTable, type Payment, type PayTarget } from './payments'

type Row = { id: string; container_number: string | null; container_size: number | null; container_type: string | null; release_date: string; weight_tons: number | null; estimate?: number | null; client: { name: string } | null; recipient: { name: string } | null }

const tons = (n: number) => n.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const usd = (n: number) => `$${Math.round(n).toLocaleString('ru-RU')}`

// Containers past customs: released, put on a truck or delivered. Without a release date the truck or delivery date stands in.
// Page by page (the database returns at most 1000 rows per request), with the grid price for those that have a weight.
export async function loadReleased(): Promise<Row[]> {
  const db = createClient()
  const out: Row[] = []
  for (let from = 0; ; from += 1000) {
    const { data } = await db.from('shipments').select('id, container_number, container_size, container_type, release_date, truck_date, delivery_date, weight_tons, client:clients(name), recipient:recipients(name)')
      .or('release_date.not.is.null,truck_date.not.is.null,delivery_date.not.is.null').order('id').range(from, from + 999)
    out.push(...((data as unknown as (Row & { truck_date: string | null; delivery_date: string | null })[]) ?? []).map(s => ({ ...s, release_date: s.release_date ?? s.truck_date ?? s.delivery_date! })))
    if (!data || data.length < 1000) break
  }
  out.sort((a, b) => b.release_date.localeCompare(a.release_date))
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
      className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-lg border border-dashed align-middle border-slate-300 px-2 text-[13px] font-normal text-slate-600 hover:border-indigo-400 hover:bg-indigo-50/60 hover:text-indigo-600">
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
// `paying`: the common «Оплатить» button lives in the page header; each row has its own one for that container.
export function CustomsDebt({ paying, onPayClose }: { paying: boolean; onPayClose: () => void }) {
  const { openShipment } = useShipmentModal()
  const [rows, setRows] = useState<Row[] | null>(null)
  const [payments, setPayments] = useState<Payment[] | null>(null)
  const [section, setSection] = useState<'containers' | 'payments'>('containers')
  const [openId, setOpenId] = useState<string | null>(null) // the payment opened from the table
  const [target, setTarget] = useState<PayTarget | null>(null) // the container being paid for
  const [tab, setTab] = useState<'all' | 'sum' | 'none'>('all')
  // Lazy rendering: 50 rows at first, 50 more each time the bottom comes near (as on «Договоры»).
  const [shown, setShown] = useState(50)
  const [search, setSearch] = useState('')
  const more = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const el = more.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setShown(n => n + 50), { root: el.closest('main'), rootMargin: '0px 0px 400px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [rows, tab, shown, section])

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
  const counted = (payments ?? []).map(p => ({ shipment_id: p.shipment_id, usd: paidUsd(p) }))
  const { debt, noAmount } = customsDebt(all, counted)
  const paidFor = paidByShipment(counted)
  const unpaid = all.filter(s => customsLeft(customsAmount(s), paidFor.get(s.id) ?? 0) !== 0).length
  const q = search.trim().toLowerCase()
  const filtered = all.filter(s => (tab === 'all' || (customsAmount(s) == null) === (tab === 'none')) &&
    (!q || [s.container_number, s.client?.name, s.recipient?.name].some(v => v?.toLowerCase().includes(q))))
  const visible = filtered.slice(0, shown)

  return (
    <>
      {/* Phone: two tiles a row, compact, without hints — as on «Перевозки». */}
      <div className="grid grid-cols-2 gap-2 sm:gap-3 max-sm:[&>div]:gap-2 max-sm:[&>div]:p-2.5 max-sm:[&>div>div:first-child]:size-8 max-sm:[&_p:first-child]:text-[16px] max-sm:[&_p>span]:hidden lg:max-xl:[&_p>span]:hidden">
        <StatCard icon={Stamp} label="Выпущено, не оплачено" value={unpaid} />
        <StatCard icon={Clock} label="Текущий долг" value={usd(debt)} />
      </div>

      <div className="flex gap-5 border-b border-slate-200/70">
        {([['containers', 'Контейнеры'], ['payments', 'Взаиморасчёты']] as const).map(([key, label]) => (
          <button key={key} type="button" aria-pressed={section === key} onClick={() => setSection(key)}
            className={cn('-mb-px border-b-2 pb-2.5 text-[13px]', section === key ? 'border-slate-900 font-semibold text-slate-900' : 'border-transparent font-medium text-slate-400 hover:text-slate-700')}>{label}</button>
        ))}
      </div>

      {section === 'payments' ? (
        <div className="rounded-2xl bg-slate-100 p-3"><div className="overflow-hidden rounded-xl bg-white">
          {payments === null ? <div className="skeleton m-4 h-10 rounded-lg" /> : <PaymentsTable payments={payments} onOpen={setOpenId} />}
        </div></div>
      ) : (
      // Gray panel, white table inside — never a white card on the white page.
      <div className="rounded-2xl bg-slate-100 pb-3">
        <FilterBar className="px-4 py-3">
          <div className="[&>div]:bg-slate-200/70"><FilterTabs label="Выпущенные контейнеры" value={tab} onChange={t => { setTab(t); setShown(50) }}
            options={[{ key: 'all', label: 'Все', count: all.length }, { key: 'sum', label: 'С ценой', count: all.length - noAmount }, { key: 'none', label: 'Нет цены', count: noAmount }]} /></div>
          <SearchInput value={search} onChange={v => { setSearch(v); setShown(50) }} placeholder="Номер, клиент" />
        </FilterBar>
        <div className="mx-3 overflow-hidden rounded-xl bg-white">
        {rows === null ? (
          <div className="space-y-2 p-4">{[...Array(3)].map((_, i) => <div key={i} className="skeleton h-10 w-full rounded-lg" />)}</div>
        ) : visible.length === 0 ? (
          <p className="px-6 py-10 text-center text-[14px] font-medium text-slate-500">{q ? 'Ничего не найдено' : { all: 'Выпущенных контейнеров пока нет', sum: 'Выпущенных контейнеров с ценой нет', none: 'У всех выпущенных есть цена' }[tab]}</p>
        ) : (
          // On narrow screens the date moves under the container number (on phones the client too) and the weight is hidden; «+ Вес» takes the place of the price.
          // Text: one size (13 px), two styles — number and price semibold slate-900, everything else regular slate-600.
          // Wide screens: columns share the width in percent, so no gap opens after the client.
          <>
          <table className="w-full table-fixed text-[13px]">
            <thead>
              <tr className="border-b border-slate-100 text-left text-[12px] text-slate-500 [&>th]:py-2.5 [&>th]:font-medium">
                <th className="pl-4 pr-3 sm:w-[160px] md:w-[190px] lg:w-[210px]">Контейнер</th>
                <th className="hidden w-[140px] pr-3 min-[1150px]:table-cell">Тип</th>
                <th className="hidden w-[100px] pr-3 lg:table-cell xl:w-[10%]">Выпущен</th>
                <th className="hidden pr-3 sm:table-cell">Клиент</th>
                <th className="hidden w-[92px] pr-3 text-right lg:table-cell xl:w-[9%]">Вес, т</th>
                <th className="w-[106px] pr-3 text-right sm:w-[120px] xl:w-[12%]">Цена, $</th>
                <th className="w-[52px] pr-4 text-right sm:w-[136px] xl:w-[14%]"><span className="hidden sm:inline">Оплата</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visible.map((s, i) => {
                const month = new Date(s.release_date).toLocaleString('ru-RU', { month: 'long', year: 'numeric' }).replace(' г.', '')
                const newMonth = i === 0 || s.release_date.slice(0, 7) !== visible[i - 1].release_date.slice(0, 7)
                const amount = customsAmount(s), weighed = Number(s.weight_tons) > 0
                const paidHere = paidFor.get(s.id) ?? 0, left = customsLeft(amount, paidHere)
                return (
                  <Fragment key={s.id}>
                  {/* The label spans the three columns every screen has; the empty cells stand for the columns that screen adds, so a phone gets no phantom columns. */}
                  {newMonth && <tr className="bg-slate-50"><td colSpan={3} className="whitespace-nowrap px-4 py-2 text-[12px] font-semibold capitalize text-slate-500">{month}<span className="ml-1.5 font-normal text-slate-400">{filtered.filter(r => r.release_date.slice(0, 7) === s.release_date.slice(0, 7)).length}</span></td><td className="hidden sm:table-cell" /><td className="hidden lg:table-cell" /><td className="hidden lg:table-cell" /><td className="hidden min-[1150px]:table-cell" /></tr>}
                  <tr onClick={() => openShipment(s.id)} className="cursor-pointer hover:bg-slate-50/70">
                    {/* Same cell as on Финансы → Перевозки: grey box with the container icon, number, chips under it. */}
                    <td className="py-3 pl-4 pr-3 md:py-2.5">
                      <div className="flex items-center gap-2.5">
                        <div className="hidden size-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500 md:flex"><Container className="size-4" aria-hidden="true" /></div>
                        <div className="min-w-0">
                          <p className={cn('whitespace-nowrap font-semibold tabular-nums max-md:text-[14px]', s.container_number ? 'text-slate-900' : 'text-slate-400')}>{s.container_number || 'Без номера'}</p>
                          <p className="mt-0.5 truncate text-[12px] tabular-nums text-slate-500 lg:hidden">{fmtDate(s.release_date)}{s.client && <span className="sm:hidden"> · {s.client.name}</span>}</p>
                          {(s.container_size || s.container_type) && <div className="mt-0.5 flex gap-1 min-[1150px]:hidden">
                            {s.container_size && <Chip>{s.container_size}ft</Chip>}
                            {s.container_type && <Chip tone={containerTypeTone(s.container_type)}>{s.container_type}</Chip>}
                          </div>}
                        </div>
                      </div>
                    </td>
                    {/* Wide screens: size and type get their own column, the container cell stays one line. */}
                    <td className="hidden pr-3 min-[1150px]:table-cell"><div className="flex gap-1">
                      {s.container_size && <Chip>{s.container_size}ft</Chip>}
                      {s.container_type && <Chip tone={containerTypeTone(s.container_type)}>{s.container_type}</Chip>}
                    </div></td>
                    <td className="hidden whitespace-nowrap pr-3 tabular-nums text-slate-600 lg:table-cell">{fmtDate(s.release_date)}</td>
                    <td className="hidden truncate pr-3 text-slate-600 sm:table-cell">{s.client?.name ?? <span className="text-slate-300">—</span>}</td>
                    <td onClick={weighed ? undefined : e => e.stopPropagation()} className="hidden whitespace-nowrap pr-3 text-right tabular-nums text-slate-600 lg:table-cell">{weighed ? tons(Number(s.weight_tons)) : <AddWeight onSave={t => saveWeight(s.id, t)} />}</td>
                    <td className="whitespace-nowrap pr-3 text-right font-semibold tabular-nums text-slate-900">
                      {amount != null ? usd(amount) : weighed ? <Chip tone="amber" className="align-middle">{noAmountReason(s)}</Chip> : <span className="hidden font-normal text-slate-300 lg:inline">—</span>}
                      {!weighed && <span onClick={e => e.stopPropagation()} className="lg:hidden"><AddWeight onSave={t => saveWeight(s.id, t)} /></span>}
                      {paidHere > 0 && left !== 0 && <span className="block text-[12px] font-normal text-slate-400">опл. {usd(paidHere)}</span>}
                    </td>
                    <td onClick={e => e.stopPropagation()} className="whitespace-nowrap pr-4 text-right">
                      {left === 0 ? (
                        <><Chip tone="green" className="hidden align-middle sm:inline-flex">Оплачен</Chip><Check className="ml-auto size-4 text-emerald-600 sm:hidden" aria-label="Оплачен" /></>
                      ) : (
                        <button type="button" disabled={!payments} onClick={() => setTarget({ id: s.id, container_number: s.container_number, client: s.client?.name ?? null, recipient: s.recipient?.name ?? null, left })}
                          title="Оплатить растаможку" aria-label={`Оплатить растаможку ${s.container_number ?? ''}`}
                          className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 align-middle text-[13px] text-slate-600 hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50 sm:px-2.5">
                          <Banknote className="size-4 text-slate-400" aria-hidden="true" /><span className="hidden sm:inline">Оплатить</span>
                        </button>
                      )}
                    </td>
                  </tr>
                  </Fragment>
                )
              })}
            </tbody>
          </table>
          {shown < filtered.length && <div ref={more} className="py-3 text-center text-[12px] text-slate-400">Загрузка…</div>}
          </>
        )}
        </div>
      </div>
      )}

      {paying && rows && payments && <PayCustoms debt={debt} containers={all.flatMap(s => { const left = customsLeft(customsAmount(s), paidFor.get(s.id) ?? 0); return left === 0 ? [] : [{ id: s.id, container_number: s.container_number, client: s.client?.name ?? null, recipient: s.recipient?.name ?? null, left }] })} onClose={onPayClose} onSaved={() => { onPayClose(); setSection('payments'); loadPayments().then(setPayments) }} />}
      {target && <PayCustoms debt={debt} target={target} onClose={() => setTarget(null)} onSaved={() => { setTarget(null); loadPayments().then(setPayments) }} />}
      {openId && <OperationPopup id={openId} onClose={() => setOpenId(null)} onChanged={() => loadPayments().then(setPayments)} />}
    </>
  )
}
