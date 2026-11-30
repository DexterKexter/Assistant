'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useState, type FormEvent } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { FinanceTabs } from '@/components/finance-tabs'
import { PageHeader } from '@/components/page-header'
import { confirmDialog } from '@/components/confirm-dialog'
import { parseParts, partsSum, partsText } from '@/lib/customs'

type Row = { id: string; direction: string; container_size: number | null; weight_from: number | null; weight_t: number | null; parts: number[] | null; note: string | null }
type Extra = { id: string; label: string; amount: number | null }

const DIRECTIONS = ['РК', 'РФ', 'РК → РФ'] // sections, in this order; any other direction in the data gets its own section after them
const inp = 'h-9 w-full rounded-lg border border-transparent bg-transparent px-2.5 text-[13px] tabular-nums text-slate-800 outline-none placeholder:text-slate-300 hover:border-slate-200 focus:border-indigo-400 focus:bg-white focus:ring-1 focus:ring-indigo-400'
const newInp = 'h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-[13px] tabular-nums text-slate-800 outline-none placeholder:text-slate-400 hover:border-slate-300 focus:border-indigo-400 focus:ring-1 focus:ring-indigo-400'
const gridCols = 'grid grid-cols-[64px_64px_64px_minmax(0,1.4fr)_96px_minmax(0,1fr)_40px] items-center gap-2'
const extraCols = 'grid grid-cols-[minmax(0,1fr)_120px_40px] items-center gap-2'
const usd = (n: number) => `$${n.toLocaleString('ru-RU')}`
const n = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')))
const toRow = (r: Record<string, unknown>): Row => ({
  ...(r as Row), container_size: r.container_size == null ? null : Number(r.container_size),
  weight_from: r.weight_from == null ? null : Number(r.weight_from), weight_t: r.weight_t == null ? null : Number(r.weight_t),
  parts: (r.parts as (number | string)[] | null)?.map(Number) ?? null,
})
const byWeight = (a: Row, b: Row) => (a.container_size ?? 0) - (b.container_size ?? 0) || (a.weight_t ?? 0) - (b.weight_t ?? 0)
const emptyDraft = { container_size: '', weight_from: '', weight_t: '', parts: '', note: '' }

// Финансы → Растаможка: the director's price sheet — per direction, container and weight, the calculation «4300 + 500 + 600»
// and its total, plus a list of add-ons. Everything is edited in place. RLS lets only customs_access people in.
export default function CustomsPage() {
  const [allowed, setAllowed] = useState<boolean | null>(null)
  const [grid, setGrid] = useState<Row[]>([])
  const [extras, setExtras] = useState<Extra[]>([])
  const [drafts, setDrafts] = useState<Record<string, typeof emptyDraft>>({})
  const [extraDraft, setExtraDraft] = useState({ label: '', amount: '' })
  const [error, setError] = useState('')
  const db = createClient()

  useEffect(() => {
    db.rpc('can_see_customs').then(({ data }) => {
      setAllowed(!!data)
      if (!data) return
      db.from('customs_grid').select('id, direction, container_size, weight_from, weight_t, parts, note').then(({ data }) => setGrid((data ?? []).map(toRow)))
      db.from('customs_extras').select('id, label, amount').order('created_at').then(({ data }) => setExtras((data ?? []).map(e => ({ ...e, amount: e.amount == null ? null : Number(e.amount) }))))
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const fail = (what: string, e: { message: string } | null) => { setError(e ? `${what}: ${e.message}` : ''); return !!e }

  // Grid rows: a cell is saved when it loses focus. `amount` is kept equal to the sum of the parts.
  const save = async (id: string, patch: Partial<Row>) => {
    setGrid(g => g.map(r => (r.id === id ? { ...r, ...patch } : r)))
    const { error } = await db.from('customs_grid').update({ ...patch, ...(patch.parts && { amount: partsSum(patch.parts) }) }).eq('id', id)
    fail('Не сохранилось', error)
  }
  const add = async (e: FormEvent, direction: string) => {
    e.preventDefault()
    const d = drafts[direction] ?? emptyDraft
    const parts = parseParts(d.parts)
    if (!parts) { setError('Расчёт: числа через «+», например 4300 + 500 + 600'); return }
    const { data, error } = await db.from('customs_grid').insert({
      direction, container_size: n(d.container_size), weight_from: n(d.weight_from), weight_t: n(d.weight_t), parts, amount: partsSum(parts), currency: 'USD', note: d.note.trim() || null,
    }).select('id, direction, container_size, weight_from, weight_t, parts, note').single()
    if (fail('Не добавилось', error) || !data) return
    setGrid(g => [...g, toRow(data)])
    setDrafts(s => ({ ...s, [direction]: { ...emptyDraft, container_size: d.container_size } }))
  }
  const remove = async (r: Row) => {
    if (!(await confirmDialog('Удалить строку?', 'Удалить'))) return
    const { error } = await db.from('customs_grid').delete().eq('id', r.id)
    if (!fail('Не удалилось', error)) setGrid(g => g.filter(x => x.id !== r.id))
  }

  // Add-ons
  const saveExtra = async (id: string, patch: Partial<Extra>) => {
    setExtras(x => x.map(r => (r.id === id ? { ...r, ...patch } : r)))
    fail('Не сохранилось', (await db.from('customs_extras').update(patch).eq('id', id)).error)
  }
  const addExtra = async (e: FormEvent) => {
    e.preventDefault()
    if (!extraDraft.label.trim()) { setError('Укажите название доплаты'); return }
    const { data, error } = await db.from('customs_extras').insert({ label: extraDraft.label.trim(), amount: n(extraDraft.amount) }).select('id, label, amount').single()
    if (fail('Не добавилось', error) || !data) return
    setExtras(x => [...x, { ...data, amount: data.amount == null ? null : Number(data.amount) }])
    setExtraDraft({ label: '', amount: '' })
  }
  const removeExtra = async (r: Extra) => {
    if (!(await confirmDialog(`Удалить «${r.label}»?`, 'Удалить'))) return
    const { error } = await db.from('customs_extras').delete().eq('id', r.id)
    if (!fail('Не удалилось', error)) setExtras(x => x.filter(e => e.id !== r.id))
  }

  if (allowed === false) return (
    <div className="space-y-5 pb-6"><FinanceTabs /><p className="py-14 text-center text-[14px] text-slate-500">Нет доступа к этому разделу.</p></div>
  )

  const sections = [...DIRECTIONS, ...new Set(grid.map(r => r.direction).filter(d => !DIRECTIONS.includes(d)))]
  const del = (onClick: () => void) => (
    <button type="button" onClick={onClick} aria-label="Удалить строку"
      className="flex size-9 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 sm:opacity-0 sm:group-hover:opacity-100"><Trash2 className="size-4" /></button>
  )
  const plus = <button type="submit" aria-label="Добавить строку" className="flex size-9 items-center justify-center rounded-lg bg-slate-900 text-white hover:bg-slate-800"><Plus className="size-4" /></button>

  return (
    <div className="space-y-5 pb-6">
      <FinanceTabs />
      <PageHeader title="Растаможка" subtitle="Сетка по направлению, контейнеру и весу. Расчёт пишется как на бумаге: 4300 + 500 + 600" />
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-600">{error}</p>}
      {allowed === null && <div className="skeleton h-40 rounded-2xl" />}

      {allowed && sections.map(direction => {
        const rows = grid.filter(r => r.direction === direction).sort(byWeight)
        const d = drafts[direction] ?? emptyDraft
        const setD = (patch: Partial<typeof emptyDraft>) => setDrafts(s => ({ ...s, [direction]: { ...d, ...patch } }))
        return (
          <section key={direction} className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white">
            <div className="overflow-x-auto">
              <div className="min-w-[680px]">
                <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
                  <h2 className="text-[15px] font-semibold text-slate-900">{direction}</h2>
                  <span className="text-[12px] tabular-nums text-slate-400">{rows.length}</span>
                </div>
                <div className={`${gridCols} border-b border-slate-100 px-4 py-2 text-[12px] text-slate-500`}>
                  <span className="px-2.5" title="Контейнер, футов">Конт.</span><span className="px-2.5">Вес от</span><span className="px-2.5">Вес до</span>
                  <span className="px-2.5">Расчёт</span><span className="px-2.5 text-right">Итого</span><span className="px-2.5">Примечание</span><span />
                </div>
                <ul className="divide-y divide-slate-100">
                  {rows.map(r => (
                    // key carries the values so a row remounts with fresh inputs after it is saved
                    <li key={`${r.id}-${r.container_size}-${r.weight_from}-${r.weight_t}-${partsText(r.parts)}-${r.note}`} className={`${gridCols} group px-4 py-1.5`}>
                      <input inputMode="numeric" className={inp} defaultValue={r.container_size ?? ''} placeholder="—" aria-label="Контейнер, фт"
                        onBlur={e => { const v = n(e.target.value); if (v !== r.container_size) save(r.id, { container_size: v }) }} />
                      <input inputMode="decimal" className={inp} defaultValue={r.weight_from ?? ''} placeholder="—" aria-label="Вес от, т"
                        onBlur={e => { const v = n(e.target.value); if (v !== r.weight_from) save(r.id, { weight_from: v }) }} />
                      <input inputMode="decimal" className={inp} defaultValue={r.weight_t ?? ''} placeholder="—" aria-label="Вес до, т"
                        onBlur={e => { const v = n(e.target.value); if (v !== r.weight_t) save(r.id, { weight_t: v }) }} />
                      <input className={inp} defaultValue={partsText(r.parts)} placeholder="4300 + 500 + 600" aria-label="Расчёт"
                        onBlur={e => { const p = parseParts(e.target.value); if (!p) { if (e.target.value.trim()) setError('Расчёт: числа через «+»'); return } if (partsText(p) !== partsText(r.parts)) save(r.id, { parts: p }) }} />
                      <span className="px-2.5 text-right text-[14px] font-semibold tabular-nums text-slate-900">{r.parts ? usd(partsSum(r.parts)) : '—'}</span>
                      <input className={inp} defaultValue={r.note ?? ''} placeholder="—" aria-label="Примечание"
                        onBlur={e => { const v = e.target.value.trim() || null; if (v !== r.note) save(r.id, { note: v }) }} />
                      {del(() => remove(r))}
                    </li>
                  ))}
                  <li>
                    <form onSubmit={e => add(e, direction)} className={`${gridCols} bg-slate-50/60 px-4 py-2`}>
                      <input inputMode="numeric" placeholder="40" className={newInp} value={d.container_size} onChange={e => setD({ container_size: e.target.value })} aria-label="Контейнер, фт" />
                      <input inputMode="decimal" placeholder="от" className={newInp} value={d.weight_from} onChange={e => setD({ weight_from: e.target.value })} aria-label="Вес от, т" />
                      <input inputMode="decimal" placeholder="до" className={newInp} value={d.weight_t} onChange={e => setD({ weight_t: e.target.value })} aria-label="Вес до, т" />
                      <input placeholder="4300 + 500 + 600" className={newInp} value={d.parts} onChange={e => setD({ parts: e.target.value })} aria-label="Расчёт" />
                      <span className="px-2.5 text-right text-[14px] font-semibold tabular-nums text-slate-400">{parseParts(d.parts) ? usd(partsSum(parseParts(d.parts))) : '—'}</span>
                      <input placeholder="Примечание" className={newInp} value={d.note} onChange={e => setD({ note: e.target.value })} aria-label="Примечание" />
                      {plus}
                    </form>
                  </li>
                </ul>
              </div>
            </div>
          </section>
        )
      })}

      {allowed && (
        <section className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white">
          <div className="border-b border-slate-100 px-4 py-3"><h2 className="text-[15px] font-semibold text-slate-900">Доплаты</h2></div>
          <div className={`${extraCols} border-b border-slate-100 px-4 py-2 text-[12px] text-slate-500`}>
            <span className="px-2.5">Название</span><span className="px-2.5 text-right">Сумма, $</span><span />
          </div>
          <ul className="divide-y divide-slate-100">
            {extras.map(x => (
              <li key={`${x.id}-${x.label}-${x.amount}`} className={`${extraCols} group px-4 py-1.5`}>
                <input className={inp} defaultValue={x.label} aria-label="Название"
                  onBlur={e => { const v = e.target.value.trim(); if (v && v !== x.label) saveExtra(x.id, { label: v }) }} />
                <input inputMode="decimal" className={`${inp} text-right font-semibold`} defaultValue={x.amount ?? ''} placeholder="—" aria-label="Сумма"
                  onBlur={e => { const v = n(e.target.value); if (v !== x.amount) saveExtra(x.id, { amount: v }) }} />
                {del(() => removeExtra(x))}
              </li>
            ))}
            <li>
              <form onSubmit={addExtra} className={`${extraCols} bg-slate-50/60 px-4 py-2`}>
                <input placeholder="Например: Альтынколь — получатель" className={newInp} value={extraDraft.label} onChange={e => setExtraDraft({ ...extraDraft, label: e.target.value })} aria-label="Название" />
                <input inputMode="decimal" placeholder="Сумма" className={`${newInp} text-right`} value={extraDraft.amount} onChange={e => setExtraDraft({ ...extraDraft, amount: e.target.value })} aria-label="Сумма" />
                {plus}
              </form>
            </li>
          </ul>
        </section>
      )}
    </div>
  )
}
