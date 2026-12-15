'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useState, type FormEvent } from 'react'
import { Banknote, Plus, Table2, Trash2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { FinanceTabs } from '@/components/finance-tabs'
import { PageAction, PageHeader } from '@/components/page-header'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { SearchableSelect } from '@/components/searchable-select'
import { confirmDialog } from '@/components/confirm-dialog'
import { CustomsDebt } from './debt'

type Row = { id: string; direction: string; container_size: number | null; container_owner: string | null; weight_t: number | null; amount: number }

const DIRECTIONS = ['РК', 'РФ', 'РК → РФ'].map(v => ({ value: v, label: v }))
// The grid knows two kinds; a shipment's container type is folded into them by customs_owner() in the database.
const OWNERS = ['Собственный', 'Арендованный'].map(v => ({ value: v, label: v }))
const SIZES = ['20', '40', '45'].map(v => ({ value: v, label: `${v} фт` }))
const inp = 'h-9 w-full rounded-lg border border-transparent bg-transparent px-2.5 text-[13px] tabular-nums text-slate-800 outline-none placeholder:text-slate-300 hover:border-slate-200 focus:border-indigo-400 focus:bg-white focus:ring-1 focus:ring-indigo-400'
const newInp = 'h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-[13px] tabular-nums text-slate-800 outline-none placeholder:text-slate-400 hover:border-slate-300 focus:border-indigo-400 focus:ring-1 focus:ring-indigo-400'
const cols = 'grid grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,1.2fr)_minmax(0,0.8fr)_minmax(0,1fr)_40px] items-center gap-2'
const n = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.').replace(/\s/g, '')))
const toRow = (r: Record<string, unknown>): Row => ({
  ...(r as Row), container_size: r.container_size == null ? null : Number(r.container_size), weight_t: r.weight_t == null ? null : Number(r.weight_t), amount: Number(r.amount),
})
const order = (a: Row, b: Row) => DIRECTIONS.findIndex(d => d.value === a.direction) - DIRECTIONS.findIndex(d => d.value === b.direction)
  || (a.container_size ?? 0) - (b.container_size ?? 0) || (a.container_owner ?? '').localeCompare(b.container_owner ?? '') || (a.weight_t ?? 0) - (b.weight_t ?? 0)
const COLS = 'id, direction, container_size, container_owner, weight_t, amount'
const emptyDraft = { direction: 'РК', container_size: '40', container_owner: '', weight_t: '', amount: '' }

// Финансы → Растаможка: what we owe for released containers; «Сетка цен» opens one flat price table — destination, container size, ownership (ours or rented), weight, price (USD).
// Every cell is edited in place; the last row adds a new one. RLS lets only customs_access people in.
export default function CustomsPage() {
  const [allowed, setAllowed] = useState<boolean | null>(null)
  const [grid, setGrid] = useState<Row[]>([])
  const [draft, setDraft] = useState(emptyDraft)
  const [error, setError] = useState('')
  const [gridOpen, setGridOpen] = useState(false)
  const [paying, setPaying] = useState(false)
  const db = createClient()

  useEffect(() => {
    db.rpc('can_see_customs').then(({ data }) => {
      setAllowed(!!data)
      if (data) db.from('customs_grid').select(COLS).then(({ data }) => setGrid((data ?? []).map(toRow)))
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const fail = (what: string, e: { message: string } | null) => { setError(e ? `${what}: ${e.message}` : ''); return !!e }
  const save = async (id: string, patch: Partial<Row>) => {
    setGrid(g => g.map(r => (r.id === id ? { ...r, ...patch } : r)))
    // A typed price replaces the old «4300 + 500 + 600» breakdown.
    fail('Не сохранилось', (await db.from('customs_grid').update({ ...patch, ...('amount' in patch && { parts: null }) }).eq('id', id)).error)
  }
  const add = async (e: FormEvent) => {
    e.preventDefault()
    const amount = n(draft.amount)
    if (amount == null || !(amount >= 0)) { setError('Укажите цену'); return }
    const { data, error } = await db.from('customs_grid').insert({
      direction: draft.direction, container_size: n(draft.container_size), container_owner: draft.container_owner || null, weight_t: n(draft.weight_t), amount, currency: 'USD',
    }).select(COLS).single()
    if (fail('Не добавилось', error) || !data) return
    setGrid(g => [...g, toRow(data)])
    setDraft(d => ({ ...d, weight_t: '', amount: '' })) // keep destination, size and ownership for the next row
  }
  const remove = async (r: Row) => {
    if (!(await confirmDialog('Удалить строку?', 'Удалить'))) return
    if (!fail('Не удалилось', (await db.from('customs_grid').delete().eq('id', r.id)).error)) setGrid(g => g.filter(x => x.id !== r.id))
  }

  if (allowed === false) return (
    <div className="space-y-5 pb-6"><FinanceTabs /><p className="py-14 text-center text-[14px] text-slate-500">Нет доступа к этому разделу.</p></div>
  )

  return (
    <div className="space-y-5 pb-6">
      <FinanceTabs />
      <PageHeader title="Растаможка" subtitle="Только контейнеры, выпущенные с таможни">
        {allowed && <PageAction icon={Table2} variant="secondary" onClick={() => setGridOpen(true)}>Сетка цен</PageAction>}
        {allowed && <PageAction icon={Banknote} onClick={() => setPaying(true)}>Оплатить</PageAction>}
      </PageHeader>
      {allowed && <CustomsDebt paying={paying} onPayClose={() => setPaying(false)} />}
      {/* The price grid is edited in a popup. No initial focus: it would drop open the first row's list. */}
      <Dialog open={gridOpen} onOpenChange={setGridOpen}>
        <DialogContent initialFocus={false} className="flex max-h-[88dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl">
          <DialogTitle className="shrink-0 border-b border-slate-100 px-6 py-4 text-[16px] font-semibold text-slate-900">Сетка цен</DialogTitle>
          {error && <p role="alert" className="mx-4 mt-3 rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-600">{error}</p>}
          <div className="min-h-0 overflow-auto">
            <div className="min-w-[860px] sm:min-w-[640px]">
              <div className={`${cols} sticky top-0 z-10 border-b border-slate-100 bg-white px-4 py-2.5 text-[12px] font-medium text-slate-500`}>
                <span className="px-2.5">Пункт назначения</span><span className="px-2.5">Контейнер</span><span className="px-2.5">Собственность</span>
                <span className="px-2.5">Вес до, т</span><span className="px-2.5 text-right">Цена, $</span><span />
              </div>
              {allowed === null ? <div className="skeleton m-4 h-12 rounded-lg" /> : (
                <ul className="divide-y divide-slate-100">
                  {[...grid].sort(order).map(r => (
                    // key carries the values so a row remounts with fresh inputs after it is saved
                    <li key={`${r.id}-${r.weight_t}-${r.amount}`} className={`${cols} group px-4 py-1.5`}>
                      <SearchableSelect options={DIRECTIONS} value={r.direction} onChange={v => v && save(r.id, { direction: v })} />
                      <SearchableSelect options={SIZES} value={r.container_size == null ? '' : String(r.container_size)} placeholder="—" onChange={v => save(r.id, { container_size: v ? Number(v) : null })} />
                      <SearchableSelect options={OWNERS} value={r.container_owner ?? ''} placeholder="—" onChange={v => save(r.id, { container_owner: v || null })} />
                      <input inputMode="decimal" className={inp} defaultValue={r.weight_t ?? ''} placeholder="—" aria-label="Вес до, т"
                        onBlur={e => { const v = n(e.target.value); if (v !== r.weight_t) save(r.id, { weight_t: v }) }} />
                      <input inputMode="decimal" className={`${inp} text-right font-semibold`} defaultValue={r.amount} aria-label="Цена, $"
                        onBlur={e => { const v = n(e.target.value); if (v != null && v >= 0 && v !== r.amount) save(r.id, { amount: v }) }} />
                      <button type="button" onClick={() => remove(r)} aria-label="Удалить строку"
                        className="flex size-9 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 sm:opacity-0 sm:group-hover:opacity-100"><Trash2 className="size-4" /></button>
                    </li>
                  ))}
                  {/* Always-present empty row: fill it and press Enter or «+». */}
                  <li>
                    <form onSubmit={add} className={`${cols} bg-slate-50/60 px-4 py-2`}>
                      <SearchableSelect options={DIRECTIONS} value={draft.direction} onChange={v => v && setDraft({ ...draft, direction: v })} />
                      <SearchableSelect options={SIZES} value={draft.container_size} placeholder="Контейнер" onChange={v => setDraft({ ...draft, container_size: v })} />
                      <SearchableSelect options={OWNERS} value={draft.container_owner} placeholder="Собственность" onChange={v => setDraft({ ...draft, container_owner: v })} />
                      <input inputMode="decimal" placeholder="Вес до" className={newInp} value={draft.weight_t} onChange={e => setDraft({ ...draft, weight_t: e.target.value })} aria-label="Вес до, т" />
                      <input inputMode="decimal" placeholder="Цена" className={`${newInp} text-right`} value={draft.amount} onChange={e => setDraft({ ...draft, amount: e.target.value })} aria-label="Цена, $" />
                      <button type="submit" aria-label="Добавить строку" className="flex size-9 items-center justify-center rounded-lg bg-slate-900 text-white hover:bg-slate-800"><Plus className="size-4" /></button>
                    </form>
                  </li>
                </ul>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
