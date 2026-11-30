'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { FinanceTabs } from '@/components/finance-tabs'
import { PageHeader } from '@/components/page-header'
import { SearchableSelect } from '@/components/searchable-select'
import { confirmDialog } from '@/components/confirm-dialog'
import { CURRENCIES } from '@/lib/accounts'

type Row = { id: string; weight_t: number; amount: number; currency: string }

const inp = 'h-9 w-full rounded-lg border border-transparent bg-transparent px-2.5 text-[13px] tabular-nums text-slate-800 outline-none hover:border-slate-200 focus:border-indigo-400 focus:bg-white focus:ring-1 focus:ring-indigo-400'
const newInp = 'h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-[13px] tabular-nums text-slate-800 outline-none placeholder:text-slate-400 hover:border-slate-300 focus:border-indigo-400 focus:ring-1 focus:ring-indigo-400'
const cols = 'grid grid-cols-[1fr_1.4fr_120px_44px] items-center gap-2'
const num = (r: { id: string; weight_t: number | string; amount: number | string; currency: string }): Row => ({ ...r, weight_t: Number(r.weight_t), amount: Number(r.amount) })

// Финансы → Растаможка: the customs clearance grid «up to N tonnes → amount», edited in place.
// RLS lets only the people in customs_access read or change it.
export default function CustomsPage() {
  const [allowed, setAllowed] = useState<boolean | null>(null)
  const [grid, setGrid] = useState<Row[]>([])
  const [draft, setDraft] = useState({ weight_t: '', amount: '', currency: 'KZT' })
  const [error, setError] = useState('')
  const db = createClient()
  const sorted = (rows: Row[]) => [...rows].sort((a, b) => a.weight_t - b.weight_t)

  useEffect(() => {
    db.rpc('can_see_customs').then(({ data }) => {
      setAllowed(!!data)
      if (data) db.from('customs_grid').select('id, weight_t, amount, currency').order('weight_t')
        .then(({ data }) => setGrid((data ?? []).map(num)))
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // A cell is saved when it loses focus; the grid stays sorted by weight.
  const save = async (id: string, patch: Partial<Row>) => {
    setGrid(g => sorted(g.map(r => (r.id === id ? { ...r, ...patch } : r))))
    const { error } = await db.from('customs_grid').update(patch).eq('id', id)
    setError(error ? `Не сохранилось: ${error.message}` : '')
  }
  const add = async () => {
    const weight_t = Number(draft.weight_t.replace(',', '.')), amount = Number(draft.amount.replace(',', '.'))
    if (!(weight_t > 0) || !(amount >= 0) || draft.amount === '') { setError('Укажите вес и сумму'); return }
    const { data, error } = await db.from('customs_grid').insert({ weight_t, amount, currency: draft.currency }).select('id, weight_t, amount, currency').single()
    if (error || !data) { setError(`Не добавилось: ${error?.message}`); return }
    setGrid(g => sorted([...g, num(data)]))
    setDraft(d => ({ weight_t: '', amount: '', currency: d.currency }))
    setError('')
  }
  const remove = async (r: Row) => {
    if (!(await confirmDialog(`Удалить строку «до ${r.weight_t} т»?`, 'Удалить'))) return
    const { error } = await db.from('customs_grid').delete().eq('id', r.id)
    if (error) { setError(`Не удалилось: ${error.message}`); return }
    setGrid(g => g.filter(x => x.id !== r.id))
  }

  if (allowed === false) return (
    <div className="space-y-5 pb-6"><FinanceTabs /><p className="py-14 text-center text-[14px] text-slate-500">Нет доступа к этому разделу.</p></div>
  )

  return (
    <div className="space-y-5 pb-6">
      <FinanceTabs />
      <PageHeader title="Растаможка" subtitle="Стоимость растаможки по весу груза" />
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-600">{error}</p>}

      <div className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white">
        <div className={`${cols} border-b border-slate-100 px-4 py-2.5 text-[12px] text-slate-500`}>
          <span className="px-2.5">До, тонн</span><span className="px-2.5">Сумма</span><span className="px-2.5">Валюта</span><span />
        </div>
        {allowed === null ? <div className="skeleton m-4 h-12 rounded-lg" /> : (
          <ul className="divide-y divide-slate-100">
            {grid.map(r => (
              // key includes the values so a re-sorted row remounts with fresh inputs
              <li key={`${r.id}-${r.weight_t}-${r.amount}`} className={`${cols} group px-4 py-1.5`}>
                <input type="number" min={0} step="any" className={inp} defaultValue={r.weight_t} aria-label="До, тонн"
                  onBlur={e => { const v = Number(e.target.value); if (v > 0 && v !== r.weight_t) save(r.id, { weight_t: v }) }} />
                <input type="number" min={0} step="any" className={inp} defaultValue={r.amount} aria-label="Сумма"
                  onBlur={e => { const v = Number(e.target.value); if (e.target.value !== '' && v >= 0 && v !== r.amount) save(r.id, { amount: v }) }} />
                <SearchableSelect options={CURRENCIES.map(c => ({ value: c, label: c }))} value={r.currency} onChange={v => v && save(r.id, { currency: v })} />
                <button type="button" onClick={() => remove(r)} aria-label="Удалить строку"
                  className="flex size-9 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 sm:opacity-0 sm:group-hover:opacity-100"><Trash2 className="size-4" /></button>
              </li>
            ))}
            {/* Always-present empty row: fill weight and amount, press Enter or «+». */}
            <li>
              <form onSubmit={e => { e.preventDefault(); add() }} className={`${cols} bg-slate-50/60 px-4 py-2`}>
                <input inputMode="decimal" placeholder="Вес, т" className={newInp} value={draft.weight_t} onChange={e => setDraft({ ...draft, weight_t: e.target.value })} />
                <input inputMode="decimal" placeholder="Сумма" className={newInp} value={draft.amount} onChange={e => setDraft({ ...draft, amount: e.target.value })} />
                <SearchableSelect options={CURRENCIES.map(c => ({ value: c, label: c }))} value={draft.currency} onChange={v => v && setDraft({ ...draft, currency: v })} />
                <button type="submit" aria-label="Добавить строку" className="flex size-9 items-center justify-center rounded-lg bg-slate-900 text-white hover:bg-slate-800"><Plus className="size-4" /></button>
              </form>
            </li>
          </ul>
        )}
      </div>
    </div>
  )
}
