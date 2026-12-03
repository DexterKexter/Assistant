'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useState, type FormEvent } from 'react'
import { Plus, Stamp, ShieldCheck, Truck, CircleCheck, X, Save, ArrowRight, FileText, Paperclip } from 'lucide-react'
import { safeName } from '@/lib/loading-sheet'
import { createClient } from '@/lib/supabase/client'
import { PageHeader, PageAction } from '@/components/page-header'
import { StatCard } from '@/components/stat-card'
import { FilterBar, FilterTabs, SearchInput } from '@/components/filter-bar'
import { SearchableSelect } from '@/components/searchable-select'
import { useShipmentModal } from '@/lib/shipment-modal'
import { useProfile } from '@/lib/useProfile'
import { CUSTOMS_STAGES, customsStage, stageDate, type CustomsStage } from '@/lib/customs-job'
import { cn, fmtDate } from '@/lib/utils'

type Job = {
  id: string; container_number: string | null; cargo_description: string | null; client: { name: string } | null
  destination_station: string | null; destination_city: string | null; price: number | null
  customs_date: string | null; release_date: string | null; truck_date: string | null; delivery_date: string | null; is_completed: boolean | null
}
type Opt = { value: string; label: string }

// A shipment whose packing list came in: the declarant makes the declaration from it.
type Decl = { id: string; container_number: string | null; container_size: number | null; origin: string | null; destination_station: string | null; destination_city: string | null; declarant_request_at: string; packing_list: unknown[] | null; client: { name: string } | null }
const DECL_COLS = 'id, container_number, container_size, origin, destination_station, destination_city, declarant_request_at, packing_list, client:clients(name)'
const COLS = 'id, container_number, cargo_description, client:clients(name), destination_station, destination_city, price, customs_date, release_date, truck_date, delivery_date, is_completed'
const ICONS: Record<CustomsStage, typeof Stamp> = { customs: Stamp, released: ShieldCheck, truck: Truck, delivered: CircleCheck }
const inp = 'h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-[13px] text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500/30 focus:border-indigo-300'
const label = 'mb-1 block text-[11px] font-medium uppercase tracking-wider text-slate-500'
const emptyDraft = { client_id: '', container_number: '', cargo: '', post: '', city: '', customs_date: new Date().toLocaleDateString('sv-SE'), price: '', customs_cost: '', truck_cost: '' }
const num = (v: string) => (v.trim() ? Number(v.replace(',', '.').replace(/\s/g, '')) : null)

// «Таможня»: customs-only jobs. We take the cargo at customs in Kazakhstan, clear it and send it on by truck
// (stays in KZ or goes to RF). Each job is a shipment with kind = 'customs', so the shipment window, documents
// and finance work for it as well; the list here shows only these jobs, by stage.
export default function CustomsJobsPage() {
  const [jobs, setJobs] = useState<Job[] | null>(null)
  const [stage, setStage] = useState<'all' | CustomsStage>('all')
  const [search, setSearch] = useState('')
  const [draft, setDraft] = useState<typeof emptyDraft | null>(null) // null = window closed
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [clients, setClients] = useState<Opt[]>([])
  const [refs, setRefs] = useState<Record<string, Opt[]>>({})
  const [version, setVersion] = useState(0)
  const { openShipment, selectedId } = useShipmentModal()
  const { hasRole } = useProfile()
  const canEdit = hasRole('admin', 'manager')
  const canDeclare = hasRole('admin', 'manager', 'declarant')
  const [decls, setDecls] = useState<Decl[]>([])
  useEffect(() => {
    createClient().from('shipments').select(DECL_COLS).not('declarant_request_at', 'is', null).is('declaration_at', null)
      .order('declarant_request_at').limit(200).then(({ data }) => setDecls((data as unknown as Decl[]) ?? []))
  }, [selectedId, version])
  // The declaration file goes into the shipment's documents; attaching it closes the card.
  const [uploading, setUploading] = useState<string | null>(null)
  const declared = async (id: string, file: File) => {
    setUploading(id); setError('')
    const db = createClient(), path = `${id}/declaration/${Date.now()}_${safeName(file.name)}`
    const up = await db.storage.from('shipment-docs').upload(path, file, { contentType: file.type || undefined })
    const { data: s } = up.error ? { data: null } : await db.from('shipments').select('excel_files').eq('id', id).single()
    const { error } = up.error ? up : await db.from('shipments').update({
      excel_files: [...(s?.excel_files ?? []), db.storage.from('shipment-docs').getPublicUrl(path).data.publicUrl],
      declaration_at: new Date().toLocaleDateString('sv-SE'),
    }).eq('id', id)
    setUploading(null)
    if (error) { setError(`Не сохранилось: ${error.message}`); return }
    setDecls(d => d.filter(x => x.id !== id))
  }

  useEffect(() => {
    createClient().from('shipments').select(COLS).eq('kind', 'customs').order('customs_date', { ascending: false, nullsFirst: true }).limit(1000)
      .then(({ data }) => setJobs((data as unknown as Job[]) ?? []))
  }, [selectedId, version]) // selectedId: dates may change in the shipment window

  // Lists for the new-job window, loaded when it first opens.
  useEffect(() => {
    if (!draft || clients.length) return
    const db = createClient()
    db.from('clients').select('id, name').order('name').then(({ data }) => setClients((data ?? []).map(c => ({ value: c.id, label: c.name }))))
    db.from('reference_items').select('category, name').in('category', ['cargo', 'station', 'city']).order('name').then(({ data }) =>
      setRefs(Object.groupBy((data ?? []).map(r => ({ category: r.category as string, value: r.name as string, label: r.name as string })), r => r.category) as Record<string, Opt[]>))
  }, [draft, clients.length])

  const addRef = (category: string) => async (name: string) => {
    const { error } = await createClient().from('reference_items').insert({ category, name })
    if (error) { setError(`Не удалось добавить в справочник: ${error.message}`); return }
    setRefs(r => ({ ...r, [category]: [...(r[category] ?? []), { value: name, label: name }].sort((a, b) => a.label.localeCompare(b.label, 'ru')) }))
  }

  const create = async (e: FormEvent) => {
    e.preventDefault()
    if (!draft) return
    if (!draft.client_id || !draft.post) { setError('Укажите клиента и таможенный пост'); return }
    setSaving(true); setError('')
    const { data, error } = await createClient().from('shipments').insert({
      kind: 'customs', client_id: draft.client_id, container_number: draft.container_number.trim().toUpperCase() || null,
      cargo_description: draft.cargo || null, destination_station: draft.post, destination_city: draft.city || null,
      customs_date: draft.customs_date || null, price: num(draft.price), customs_cost: num(draft.customs_cost), truck_cost: num(draft.truck_cost), is_completed: false,
    }).select('id').single()
    setSaving(false)
    if (error || !data) { setError(`Не удалось создать: ${error?.message}`); return }
    setDraft(null); setVersion(v => v + 1)
    openShipment(data.id)
  }

  const all = jobs ?? []
  const q = search.trim().toLowerCase()
  const visible = all.filter(j => (stage === 'all' || customsStage(j) === stage) && (!q || [j.container_number, j.client?.name].some(v => v?.toLowerCase().includes(q))))
  const count = (st: CustomsStage) => all.filter(j => customsStage(j) === st).length
  const set = (patch: Partial<typeof emptyDraft>) => setDraft(d => d && { ...d, ...patch })

  return (
    <div className="space-y-5 pb-6">
      <PageHeader title="Таможня" subtitle="Растаможка в Казахстане и авто до клиента">
        {canEdit && <PageAction icon={Plus} onClick={() => { setError(''); setDraft(emptyDraft) }}>Новый заказ</PageAction>}
      </PageHeader>

      {decls.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white">
          <div className="flex items-center gap-3 rounded-t-2xl border-b border-slate-100 bg-slate-50 px-4 py-2.5">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-white text-slate-600 shadow-sm"><FileText className="size-4" /></span>
            <h2 className="flex-1 text-[14px] font-semibold text-slate-900 font-heading">Ждут декларацию</h2>
            <span className="text-[12px] tabular-nums text-slate-500">{decls.length}</span>
          </div>
          <ul className="space-y-1.5 p-3">
            {decls.map(d => {
              const days = Math.floor((Date.now() - Date.parse(d.declarant_request_at)) / 86400000)
              return (
                <li key={d.id} className="flex items-center gap-3 rounded-xl bg-slate-100 px-3 py-2.5">
                  <button type="button" onClick={() => openShipment(d.id)} className="min-w-0 flex-1 text-left">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-[13px] font-medium text-slate-900">{d.client?.name || 'Без клиента'}</span>
                      <span className="shrink-0 rounded bg-white px-1.5 py-px font-mono text-[11px] text-slate-600">{d.container_number || 'без номера'}</span>
                    </span>
                    <span className="mt-0.5 block truncate text-[12px] text-slate-500">
                      {[d.origin, d.destination_station, d.destination_city].filter(Boolean).join(' → ') || '—'}{d.container_size ? ` · ${d.container_size} ft` : ''} · загрузочный лист {fmtDate(new Date(d.declarant_request_at).toLocaleDateString('sv-SE'))}{d.packing_list?.length ? ` · ${d.packing_list.length} поз.` : ''}
                    </span>
                  </button>
                  <span className="w-14 shrink-0 text-right text-[12px] tabular-nums text-slate-500">{days} дн.</span>
                  {canDeclare && (
                    <label className={cn('flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-[12px] font-medium text-white hover:bg-slate-800', uploading === d.id && 'pointer-events-none opacity-60')}>
                      <Paperclip className="size-3.5" /> {uploading === d.id ? 'Загружаем…' : 'Прикрепить декларацию'}
                      <input type="file" className="hidden" accept=".pdf,.xls,.xlsx,.doc,.docx,image/*" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) declared(d.id, f) }} />
                    </label>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {CUSTOMS_STAGES.map(s => <StatCard key={s.key} icon={ICONS[s.key]} label={s.label} value={count(s.key)} onClick={() => setStage(s.key)} />)}
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white">
        <FilterBar className="border-b border-slate-100 px-4 py-3">
          <FilterTabs label="Этап" value={stage} onChange={setStage} options={[{ key: 'all' as const, label: 'Все', count: all.length }, ...CUSTOMS_STAGES.map(s => ({ key: s.key, label: s.label, count: count(s.key) }))]} />
          <SearchInput value={search} onChange={setSearch} placeholder="Контейнер или клиент" />
        </FilterBar>
        {jobs === null ? (
          <div className="space-y-2 p-4">{[...Array(3)].map((_, i) => <div key={i} className="skeleton h-12 w-full rounded-lg" />)}</div>
        ) : visible.length === 0 ? (
          <p className="px-6 py-14 text-center text-[14px] font-medium text-slate-500">{q ? 'Ничего не найдено' : all.length ? 'На этом этапе заказов нет' : 'Заказов пока нет — нажмите «Новый заказ»'}</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {visible.map(j => {
              const st = customsStage(j)
              const Icon = ICONS[st]
              return (
                <li key={j.id}>
                  <button type="button" onClick={() => openShipment(j.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50/70">
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500"><Icon className="size-4" aria-hidden="true" /></div>
                    <div className="min-w-0 flex-1">
                      <p className="flex min-w-0 items-baseline gap-2">
                        <span className="shrink-0 text-[13px] font-semibold tabular-nums text-slate-900">{j.container_number || 'Без номера'}</span>
                        <span className="truncate text-[13px] text-slate-600">{j.client?.name || 'Без клиента'}</span>
                      </p>
                      <p className="flex min-w-0 items-center gap-1 truncate text-[12px] text-slate-400">
                        {j.destination_station || '—'}<ArrowRight className="size-3 shrink-0" aria-hidden="true" />{j.destination_city || '—'}{j.cargo_description && ` · ${j.cargo_description}`}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-[12px] font-medium text-slate-700">{CUSTOMS_STAGES.find(s => s.key === st)!.label}</p>
                      <p className="text-[11.5px] text-slate-400">{fmtDate(stageDate(j, st)) || '—'}</p>
                    </div>
                    <p className={cn('w-[88px] shrink-0 text-right text-[14px] font-semibold tabular-nums', j.price == null ? 'text-slate-300' : 'text-slate-900')}>
                      {j.price == null ? '—' : `$${j.price.toLocaleString('ru-RU')}`}
                    </p>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      {draft && (
        <div data-overlay className="fixed inset-0 z-[100] flex items-end justify-center md:items-center md:p-4" onClick={() => !saving && setDraft(null)}>
          <div className="absolute inset-0 bg-black/30 backdrop-blur-sm animate-in fade-in duration-150" />
          <form onSubmit={create} onClick={e => e.stopPropagation()}
            className="relative mx-3 mb-3 flex max-h-[92vh] w-full flex-col overflow-hidden rounded-[28px] border border-white/60 bg-gradient-to-br from-indigo-50/70 via-white/60 to-violet-50/70 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_12px_40px_-4px_rgba(79,70,229,0.25),0_4px_12px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_0_rgba(255,255,255,0.8)] backdrop-blur-[24px] backdrop-saturate-200 animate-in slide-in-from-bottom duration-200 md:mx-0 md:mb-0 md:max-w-[640px]">
            <div className="flex items-center justify-between border-b border-white/60 px-5 py-3">
              <p className="font-heading text-[15px] font-bold text-slate-900">Новый заказ · таможня</p>
              <button type="button" onClick={() => setDraft(null)} aria-label="Закрыть" className="flex size-8 items-center justify-center rounded-full bg-white/50 active:bg-white/80"><X className="size-4 text-slate-500" /></button>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              <div className="grid grid-cols-1 gap-3 rounded-2xl bg-white/60 p-4 ring-1 ring-white/80 sm:grid-cols-2">
                <div className="sm:col-span-2"><span className={label}>Клиент *</span><SearchableSelect placeholder="Выберите клиента" options={clients} value={draft.client_id} onChange={v => set({ client_id: v })} /></div>
                <label><span className={label}>Контейнер / фура</span><input className={inp} placeholder="MSKU1234567" value={draft.container_number} onChange={e => set({ container_number: e.target.value })} /></label>
                <div><span className={label}>Груз</span><SearchableSelect placeholder="Выберите..." onCreate={addRef('cargo')} options={refs.cargo ?? []} value={draft.cargo} onChange={v => set({ cargo: v })} /></div>
              </div>
              <div className="grid grid-cols-1 gap-3 rounded-2xl bg-white/60 p-4 ring-1 ring-white/80 sm:grid-cols-3">
                <div><span className={label}>Таможенный пост *</span><SearchableSelect placeholder="Пост / СВХ" onCreate={addRef('station')} options={refs.station ?? []} value={draft.post} onChange={v => set({ post: v })} /></div>
                <div><span className={label}>Куда</span><SearchableSelect placeholder="Город РК или РФ" onCreate={addRef('city')} options={refs.city ?? []} value={draft.city} onChange={v => set({ city: v })} /></div>
                <label><span className={label}>Прибыл на таможню</span><input type="date" className={inp} value={draft.customs_date} onChange={e => set({ customs_date: e.target.value })} /></label>
              </div>
              <div className="grid grid-cols-3 gap-3 rounded-2xl bg-white/60 p-4 ring-1 ring-white/80">
                <label><span className={label}>Цена клиенту, $</span><input inputMode="decimal" className={inp} placeholder="—" value={draft.price} onChange={e => set({ price: e.target.value })} /></label>
                <label><span className={label}>Растаможка, $</span><input inputMode="decimal" className={inp} placeholder="—" value={draft.customs_cost} onChange={e => set({ customs_cost: e.target.value })} /></label>
                <label><span className={label}>Авто, $</span><input inputMode="decimal" className={inp} placeholder="—" value={draft.truck_cost} onChange={e => set({ truck_cost: e.target.value })} /></label>
              </div>
              {error && <p role="alert" className="px-1 text-[13px] text-red-600">{error}</p>}
            </div>
            <div className="flex items-center gap-2 border-t border-white/60 bg-white/20 px-5 pt-3">
              <button type="button" onClick={() => setDraft(null)} className="h-10 flex-1 rounded-xl border border-white/80 bg-white/60 text-[13px] font-medium text-slate-600 active:bg-white/90">Отмена</button>
              <button type="submit" disabled={saving} className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 text-[13px] font-semibold text-white shadow-md shadow-indigo-500/25 active:bg-indigo-700 disabled:opacity-50">
                <Save className="size-3.5" /> {saving ? 'Сохраняем…' : 'Создать заказ'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
