'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useState } from 'react'
import { Calculator, Plus, Scale, Trash2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { FinanceTabs } from '@/components/finance-tabs'
import { PageHeader, PageAction } from '@/components/page-header'
import { StatCard } from '@/components/stat-card'
import { SearchableSelect } from '@/components/searchable-select'
import { confirmDialog } from '@/components/confirm-dialog'
import { CURRENCIES, money } from '@/lib/accounts'
import { customsCost, type CustomsRow } from '@/lib/customs'

const inp = 'h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-[13px] tabular-nums text-slate-800 outline-none hover:border-slate-300 focus:border-indigo-400 focus:ring-1 focus:ring-indigo-400'

// Финансы → Растаможка: the customs clearance grid and a calculator over it. RLS lets only customs_access people in.
export default function CustomsPage() {
  const [allowed, setAllowed] = useState<boolean | null>(null)
  const [grid, setGrid] = useState<CustomsRow[]>([])
  const [weight, setWeight] = useState('')
  const [error, setError] = useState('')
  const db = createClient()

  useEffect(() => {
    db.rpc('can_see_customs').then(({ data }) => {
      setAllowed(!!data)
      if (data) db.from('customs_grid').select('id, weight_t, amount, currency').order('weight_t')
        .then(({ data }) => setGrid((data ?? []).map(r => ({ ...r, weight_t: Number(r.weight_t), amount: Number(r.amount) }))))
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Every edit is saved right away; the list stays sorted by weight.
  const save = async (id: string, patch: Partial<CustomsRow>) => {
    setGrid(g => g.map(r => (r.id === id ? { ...r, ...patch } : r)))
    const { error } = await db.from('customs_grid').update(patch).eq('id', id)
    setError(error ? `Не сохранилось: ${error.message}` : '')
  }
  const add = async () => {
    const last = grid.at(-1)
    const { data, error } = await db.from('customs_grid').insert({ weight_t: (last?.weight_t ?? 18) + 2, amount: 0, currency: last?.currency ?? 'KZT' })
      .select('id, weight_t, amount, currency').single()
    if (error || !data) { setError(`Не добавилось: ${error?.message}`); return }
    setGrid(g => [...g, { ...data, weight_t: Number(data.weight_t), amount: Number(data.amount) }])
  }
  const remove = async (r: CustomsRow) => {
    if (!(await confirmDialog(`Удалить строку «до ${r.weight_t} т»?`, 'Удалить'))) return
    const { error } = await db.from('customs_grid').delete().eq('id', r.id)
    if (error) { setError(`Не удалилось: ${error.message}`); return }
    setGrid(g => g.filter(x => x.id !== r.id))
  }

  const tonnes = Number(weight.replace(',', '.'))
  const hit = customsCost(grid, tonnes)
  const max = Math.max(0, ...grid.map(r => r.weight_t))

  if (allowed === false) return (
    <div className="space-y-5 pb-6"><FinanceTabs /><p className="py-14 text-center text-[14px] text-slate-500">Раздел доступен только директору.</p></div>
  )

  return (
    <div className="space-y-5 pb-6">
      <FinanceTabs />
      <PageHeader title="Растаможка" subtitle="Сетка по весу: вес округляется вверх до ближайшей строки">
        <PageAction icon={Plus} onClick={add}>Строка</PageAction>
      </PageHeader>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="flex h-full flex-col justify-center gap-1.5 rounded-2xl bg-slate-100/70 p-4">
          <span className="flex items-center gap-1.5 text-[12px] font-medium text-slate-500"><Scale className="size-3.5" />Вес груза, тонн</span>
          <input inputMode="decimal" placeholder="например 21.5" className={inp} value={weight} onChange={e => setWeight(e.target.value)} />
        </label>
        <StatCard icon={Calculator} label={hit ? `Растаможка · по строке до ${hit.weight_t} т` : 'Растаможка'}
          value={hit ? money(hit.amount, hit.currency) : '—'}
          hint={!weight ? 'Введите вес' : tonnes > max ? `Тяжелее сетки (до ${max} т) — добавьте строку` : undefined} />
      </div>

      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-600">{error}</p>}

      <div className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white">
        <div className="grid grid-cols-[1fr_1.4fr_110px_40px] gap-3 border-b border-slate-100 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          <span>До, тонн</span><span>Сумма</span><span>Валюта</span><span />
        </div>
        {allowed === null ? <div className="skeleton m-4 h-12 rounded-lg" />
          : grid.length === 0 ? <p className="px-6 py-14 text-center text-[14px] text-slate-500">Сетка пустая — нажмите «Строка» и внесите вес и сумму</p>
          : (
            <ul className="divide-y divide-slate-100">
              {grid.map(r => (
                <li key={r.id} className={`grid grid-cols-[1fr_1.4fr_110px_40px] items-center gap-3 px-4 py-2 ${hit?.id === r.id ? 'bg-indigo-50/60' : ''}`}>
                  <input type="number" min={0} step="any" className={inp} defaultValue={r.weight_t} aria-label="До, тонн"
                    onBlur={e => { const v = Number(e.target.value); if (v > 0 && v !== r.weight_t) save(r.id, { weight_t: v }) }} />
                  <input type="number" min={0} step="any" className={inp} defaultValue={r.amount} aria-label="Сумма"
                    onBlur={e => { const v = Number(e.target.value); if (v >= 0 && v !== r.amount) save(r.id, { amount: v }) }} />
                  <SearchableSelect options={CURRENCIES.map(c => ({ value: c, label: c }))} value={r.currency} onChange={v => v && save(r.id, { currency: v })} />
                  <button type="button" onClick={() => remove(r)} aria-label="Удалить строку" className="flex size-9 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600"><Trash2 className="size-4" /></button>
                </li>
              ))}
            </ul>
          )}
      </div>
    </div>
  )
}
