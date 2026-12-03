'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useState, type FormEvent } from 'react'
import { Clock, Truck, CircleCheck, ArrowRight, X, Save, ExternalLink } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { PageHeader } from '@/components/page-header'
import { StatCard } from '@/components/stat-card'
import { FilterBar, FilterTabs, SearchInput } from '@/components/filter-bar'
import { SearchableSelect } from '@/components/searchable-select'
import { useShipmentModal } from '@/lib/shipment-modal'
import { useProfile } from '@/lib/useProfile'
import { AUTO_STAGES, autoStage, autoStageDate, type AutoStage } from '@/lib/auto-delivery'
import { cn, fmtDate } from '@/lib/utils'

type Row = {
  id: string; kind: string | null; container_number: string | null; client: { name: string } | null
  destination_station: string | null; destination_city: string | null
  arrival_date: string | null; customs_date: string | null; release_date: string | null; truck_date: string | null; delivery_date: string | null; is_completed: boolean | null
  truck_number: string | null; truck_driver: string | null; truck_carrier_id: string | null; truck_cost: number | null
}

const COLS = 'id, kind, container_number, client:clients(name), destination_station, destination_city, arrival_date, customs_date, release_date, truck_date, delivery_date, is_completed, truck_number, truck_driver, truck_carrier_id, truck_cost'
const ICONS: Record<AutoStage, typeof Truck> = { waiting: Clock, truck: Truck, delivered: CircleCheck }
const label = 'mb-1 block text-[11px] font-medium uppercase tracking-wider text-slate-500'
const num = (v: string) => (v.trim() ? Number(v.replace(',', '.').replace(/\s/g, '')) : null)
const inp = 'h-9 shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 text-[13px] text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500/30 focus:border-indigo-300'

// «Авто»: the truck leg from the KZ border / customs to the client. Containers and customs-only jobs together:
// everything that reached the border and is not delivered, plus everything that ever got a truck date.
export default function AutoPage() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [carriers, setCarriers] = useState<Record<string, string>>({})
  const [stage, setStage] = useState<'all' | AutoStage>('all')
  const [search, setSearch] = useState('')
  // The «Авто» window of one row; null = closed. Money and dates are kept as typed.
  const [draft, setDraft] = useState<{ row: Row; truck_date: string; truck_number: string; truck_driver: string; truck_carrier_id: string; truck_cost: string; delivery_date: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const { openShipment, selectedId } = useShipmentModal()
  const { hasRole } = useProfile()
  const canEdit = hasRole('admin', 'manager')

  useEffect(() => {
    createClient().from('shipments').select(COLS)
      .or('truck_date.not.is.null,and(delivery_date.is.null,is_completed.not.is.true,or(arrival_date.not.is.null,customs_date.not.is.null,release_date.not.is.null))')
      .order('truck_date', { ascending: false, nullsFirst: true }).limit(1000)
      .then(({ data }) => setRows(((data as unknown as Row[]) ?? []).filter(autoStage)))
  }, [selectedId]) // selectedId: the truck fields may change in the shipment window

  // truck_carrier_id has no foreign key (see the migration), so the names come from the list.
  useEffect(() => {
    createClient().from('carriers').select('id, name').then(({ data }) => setCarriers(Object.fromEntries((data ?? []).map(c => [c.id, c.name]))))
  }, [])

  const save = async (id: string, patch: Partial<Row>) => {
    const { error } = await createClient().from('shipments').update(patch).eq('id', id)
    if (error) { alert(`Не удалось сохранить: ${error.message}`); return false }
    setRows(rs => rs && rs.map(r => (r.id === id ? { ...r, ...patch } : r)))
    return true
  }

  const open = (r: Row) => setDraft({ row: r, truck_date: r.truck_date ?? '', truck_number: r.truck_number ?? '', truck_driver: r.truck_driver ?? '', truck_carrier_id: r.truck_carrier_id ?? '', truck_cost: r.truck_cost == null ? '' : String(r.truck_cost), delivery_date: r.delivery_date ?? '' })
  const set = (patch: Partial<NonNullable<typeof draft>>) => setDraft(d => d && { ...d, ...patch })
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!draft) return
    setSaving(true)
    const ok = await save(draft.row.id, {
      truck_date: draft.truck_date || null, truck_number: draft.truck_number.trim().toUpperCase() || null, truck_driver: draft.truck_driver.trim() || null,
      truck_carrier_id: draft.truck_carrier_id || null, truck_cost: num(draft.truck_cost), delivery_date: draft.delivery_date || null,
      ...(draft.delivery_date && { is_completed: true }), // same rule as in the shipment window
    })
    setSaving(false)
    if (ok) setDraft(null)
  }

  const all = rows ?? []
  const q = search.trim().toLowerCase()
  const visible = all.filter(r => (stage === 'all' || autoStage(r) === stage) && (!q || [r.container_number, r.client?.name, r.truck_number, r.truck_driver].some(v => v?.toLowerCase().includes(q))))
  const count = (st: AutoStage) => all.filter(r => autoStage(r) === st).length

  return (
    <div className="space-y-5 pb-6">
      <PageHeader title="Авто" subtitle="Доставка машиной от границы до клиента" />

      <div className="grid gap-3 sm:grid-cols-3">
        {AUTO_STAGES.map(s => <StatCard key={s.key} icon={ICONS[s.key]} label={s.label} value={count(s.key)} onClick={() => setStage(s.key)} />)}
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white">
        <FilterBar className="border-b border-slate-100 px-4 py-3">
          <FilterTabs label="Этап" value={stage} onChange={setStage} options={[{ key: 'all' as const, label: 'Все', count: all.length }, ...AUTO_STAGES.map(s => ({ key: s.key, label: s.label, count: count(s.key) }))]} />
          <SearchInput value={search} onChange={setSearch} placeholder="Контейнер, клиент, машина" />
        </FilterBar>
        {rows === null ? (
          <div className="space-y-2 p-4">{[...Array(3)].map((_, i) => <div key={i} className="skeleton h-12 w-full rounded-lg" />)}</div>
        ) : visible.length === 0 ? (
          <p className="px-6 py-14 text-center text-[14px] font-medium text-slate-500">{q ? 'Ничего не найдено' : all.length ? 'На этом этапе ничего нет' : 'На границе сейчас нет контейнеров'}</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {visible.map(r => {
              const st = autoStage(r)!
              const Icon = ICONS[st]
              const who = [r.truck_driver, r.truck_carrier_id && carriers[r.truck_carrier_id]].filter(Boolean).join(' · ')
              return (
                <li key={r.id} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50/70">
                  <button type="button" onClick={() => open(r)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500"><Icon className="size-4" aria-hidden="true" /></div>
                    <div className="min-w-0 flex-1">
                      <p className="flex min-w-0 items-baseline gap-2">
                        <span className="shrink-0 text-[13px] font-semibold tabular-nums text-slate-900">{r.container_number || 'Без номера'}</span>
                        <span className="truncate text-[13px] text-slate-600">{r.client?.name || 'Без клиента'}</span>
                      </p>
                      <p className="flex min-w-0 items-center gap-1 truncate text-[12px] text-slate-400">
                        {r.destination_station || '—'}<ArrowRight className="size-3 shrink-0" aria-hidden="true" />{r.destination_city || '—'}{who && ` · ${who}`}
                      </p>
                    </div>
                    <div className="hidden shrink-0 text-right md:block">
                      <p className="text-[12px] font-medium text-slate-700">{AUTO_STAGES.find(s => s.key === st)!.label}</p>
                      <p className="text-[11.5px] text-slate-400">{fmtDate(autoStageDate(r, st)) || '—'}</p>
                    </div>
                  </button>
                  {canEdit ? (
                    <>
                      <input key={r.truck_number} aria-label="Номер машины" placeholder="Машина" defaultValue={r.truck_number ?? ''} className={cn(inp, 'hidden w-[120px] uppercase placeholder:normal-case sm:block')}
                        onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()}
                        onBlur={e => { const v = e.target.value.trim().toUpperCase() || null; if (v !== r.truck_number) save(r.id, { truck_number: v }) }} />
                      <input type="date" aria-label="Дата отправки авто" title="Дата отправки авто" value={r.truck_date ?? ''} className={cn(inp, 'w-[132px]', !r.truck_date && 'text-slate-400')}
                        onChange={e => save(r.id, { truck_date: e.target.value || null })} />
                    </>
                  ) : (
                    <p className="shrink-0 text-right text-[12px] text-slate-600">{r.truck_number || '—'}<br /><span className="text-slate-400">{fmtDate(r.truck_date) || '—'}</span></p>
                  )}
                  <p className={cn('hidden w-[72px] shrink-0 text-right text-[14px] font-semibold tabular-nums lg:block', r.truck_cost == null ? 'text-slate-300' : 'text-slate-900')}>
                    {r.truck_cost == null ? '—' : `$${r.truck_cost.toLocaleString('ru-RU')}`}
                  </p>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      {draft && (
        <div data-overlay className="fixed inset-0 z-[100] flex items-end justify-center md:items-center md:p-4" onClick={() => !saving && setDraft(null)}>
          <div className="absolute inset-0 bg-black/30 backdrop-blur-sm animate-in fade-in duration-150" />
          <form onSubmit={submit} onClick={e => e.stopPropagation()}
            className="relative mx-3 mb-3 flex max-h-[92vh] w-full flex-col overflow-hidden rounded-[28px] border border-white/60 bg-gradient-to-br from-indigo-50/70 via-white/60 to-violet-50/70 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_12px_40px_-4px_rgba(79,70,229,0.25),0_4px_12px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_0_rgba(255,255,255,0.8)] backdrop-blur-[24px] backdrop-saturate-200 animate-in slide-in-from-bottom duration-200 md:mx-0 md:mb-0 md:max-w-[560px]">
            <div className="flex items-center gap-3 border-b border-white/60 px-5 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate font-heading text-[15px] font-bold text-slate-900">Авто · {draft.row.container_number || 'Без номера'}</p>
                <p className="flex min-w-0 items-center gap-1 truncate text-[12px] text-slate-500">
                  {draft.row.client?.name || 'Без клиента'} · {draft.row.destination_station || '—'}<ArrowRight className="size-3 shrink-0" aria-hidden="true" />{draft.row.destination_city || '—'}
                </p>
              </div>
              <button type="button" onClick={() => { openShipment(draft.row.id); setDraft(null) }} title="Открыть перевозку" aria-label="Открыть перевозку" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white/50 active:bg-white/80"><ExternalLink className="size-4 text-slate-500" /></button>
              <button type="button" onClick={() => setDraft(null)} aria-label="Закрыть" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white/50 active:bg-white/80"><X className="size-4 text-slate-500" /></button>
            </div>
            <fieldset disabled={!canEdit} className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              <div className="grid grid-cols-1 gap-3 rounded-2xl bg-white/60 p-4 ring-1 ring-white/80 sm:grid-cols-2">
                <label><span className={label}>Номер машины</span><input className={cn(inp, 'w-full uppercase placeholder:normal-case')} placeholder="123ABC02" value={draft.truck_number} onChange={e => set({ truck_number: e.target.value })} /></label>
                <label><span className={label}>Водитель, телефон</span><input className={cn(inp, 'w-full')} placeholder="Имя, +7…" value={draft.truck_driver} onChange={e => set({ truck_driver: e.target.value })} /></label>
                <div><span className={label}>Авто-перевозчик</span><SearchableSelect placeholder="Выберите..." options={Object.entries(carriers).map(([value, label]) => ({ value, label }))} value={draft.truck_carrier_id} onChange={v => set({ truck_carrier_id: v })} /></div>
                <label><span className={label}>Стоимость авто, $</span><input inputMode="decimal" className={cn(inp, 'w-full')} placeholder="—" value={draft.truck_cost} onChange={e => set({ truck_cost: e.target.value })} /></label>
              </div>
              <div className="grid grid-cols-2 gap-3 rounded-2xl bg-white/60 p-4 ring-1 ring-white/80">
                <label><span className={label}>Авто отправлено</span><input type="date" className={cn(inp, 'w-full')} value={draft.truck_date} onChange={e => set({ truck_date: e.target.value })} /></label>
                <label><span className={label}>Доставлен клиенту</span><input type="date" className={cn(inp, 'w-full')} value={draft.delivery_date} onChange={e => set({ delivery_date: e.target.value })} /></label>
              </div>
            </fieldset>
            {canEdit && (
              <div className="flex items-center gap-2 border-t border-white/60 bg-white/20 px-5 pt-3">
                <button type="button" onClick={() => setDraft(null)} className="h-10 flex-1 rounded-xl border border-white/80 bg-white/60 text-[13px] font-medium text-slate-600 active:bg-white/90">Отмена</button>
                <button type="submit" disabled={saving} className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 text-[13px] font-semibold text-white shadow-md shadow-indigo-500/25 active:bg-indigo-700 disabled:opacity-50">
                  <Save className="size-3.5" /> {saving ? 'Сохраняем…' : 'Сохранить'}
                </button>
              </div>
            )}
          </form>
        </div>
      )}
    </div>
  )
}
