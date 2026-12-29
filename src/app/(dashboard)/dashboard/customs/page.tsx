'use client'

export const dynamic = 'force-dynamic'

import { createElement, Fragment, useEffect, useState, type FormEvent } from 'react'
import { Plus, Ship, Stamp, ShieldCheck, Truck, CircleCheck, X, Save, ArrowRight, FileText, Paperclip, ChevronDown, Building2, MapPin, Container, Weight } from 'lucide-react'
import { safeName } from '@/lib/loading-sheet'
import { createClient } from '@/lib/supabase/client'
import { PageHeader, PageAction } from '@/components/page-header'
import { StatCard } from '@/components/stat-card'
import { FilterBar, FilterTabs, SearchInput } from '@/components/filter-bar'
import { SearchableSelect } from '@/components/searchable-select'
import { useShipmentModal } from '@/lib/shipment-modal'
import { useProfile } from '@/lib/useProfile'
import { CUSTOMS_STAGES, customsStage, stageDate, type CustomsStage } from '@/lib/customs-job'
import { packingNeeds, type PackingShip } from '@/lib/packing-status'
import { cn, fmtDate } from '@/lib/utils'
import { Chip, type ChipTone } from '@/components/chip'
import { PhotoViewer } from '@/components/photo-viewer'

// Jobs still waiting for the 7-day rule (no stage yet) are filtered out below; stageOf is only used on real stages.
const stageOf = (j: Parameters<typeof customsStage>[0]): CustomsStage => customsStage(j) ?? 'soon'

type Job = {
  id: string; container_number: string | null; cargo_description: string | null; client: { name: string } | null; recipient: { name: string } | null
  destination_station: string | null; destination_city: string | null
  customs_corridor: Corridor | null; pre_border_at: string | null; bl_at: string | null; arrival_date: string | null; customs_date: string | null; release_date: string | null; truck_date: string | null; delivery_date: string | null; is_completed: boolean | null
  container_size: number | null; gross_kg: number | null; photos: string[] | null; declaration_at: string | null
}
type Opt = { value: string; label: string }
type Corridor = 'green' | 'yellow' | 'red'
// The corridor the risk system gave the declaration.
const CORRIDORS: Record<Corridor, { label: string; tone: ChipTone }> = {
  green: { label: 'Зелёный', tone: 'green' }, yellow: { label: 'Жёлтый', tone: 'amber' }, red: { label: 'Красный', tone: 'red' },
}
const CORRIDOR_DOT: Record<Corridor, string> = { green: 'bg-emerald-500', yellow: 'bg-amber-500', red: 'bg-red-500' }

// A shipment whose papers started coming in (packing list, invoice or bill of lading): the declarant makes the declaration from them.
type Decl = PackingShip & { id: string; container_number: string | null; container_size: number | null; origin: string | null; destination_station: string | null; destination_city: string | null; declarant_request_at: string; bl_at: string | null; client: { name: string } | null; papers: string }
const DECL_COLS = 'id, container_number, container_size, origin, destination_station, destination_city, declarant_request_at, packing_list, packing_at, invoice_at, excel_files, bl_at, client:clients(name)'
const COLS = 'id, container_number, cargo_description, client:clients(name), recipient:recipients(name), destination_station, destination_city, customs_corridor, pre_border_at, bl_at, arrival_date, customs_date, release_date, truck_date, delivery_date, is_completed, container_size, gross_kg, photos, declaration_at'
const STAGES = (['customs', 'border', 'soon', 'released'] as const).map(key => CUSTOMS_STAGES.find(s => s.key === key)!)
const ICONS: Record<CustomsStage, typeof Stamp> = { soon: Ship, border: MapPin, customs: Stamp, released: ShieldCheck, truck: Truck, delivered: CircleCheck }
const TONES: Record<CustomsStage, ChipTone> = { soon: 'gray', border: 'amber', customs: 'amber', released: 'green', truck: 'indigo', delivered: 'green' }
const ic = 'size-3.5 shrink-0 text-slate-400'
const inp = 'h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-[13px] text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500/30 focus:border-indigo-300'
const label = 'mb-1 block text-[11px] font-medium uppercase tracking-wider text-slate-500'
const emptyDraft = { client_id: '', container_number: '', cargo: '', post: '', city: '', customs_date: new Date().toLocaleDateString('sv-SE'), price: '', customs_cost: '', truck_cost: '' }
const num = (v: string) => (v.trim() ? Number(v.replace(',', '.').replace(/\s/g, '')) : null)

// «Таможня»: customs-only jobs. We take the cargo at customs in Kazakhstan, clear it and send it on by truck
// (stays in KZ or goes to RF). Each job is a shipment with kind = 'customs', so the shipment window, documents
// and finance work for it as well; the list here shows only these jobs, by stage.
export default function CustomsJobsPage() {
  const [jobs, setJobs] = useState<Job[] | null>(null)
  const [stage, setStage] = useState<'all' | CustomsStage>('customs')
  const [search, setSearch] = useState('')
  const [draft, setDraft] = useState<typeof emptyDraft | null>(null) // null = window closed
  const [saving, setSaving] = useState(false)
  const [viewer, setViewer] = useState<{ urls: string[]; index: number } | null>(null)
  const [error, setError] = useState('')
  const [clients, setClients] = useState<Opt[]>([])
  const [refs, setRefs] = useState<Record<string, Opt[]>>({})
  const [version, setVersion] = useState(0)
  const { openShipment, selectedId } = useShipmentModal()
  const { hasRole } = useProfile()
  const canEdit = hasRole('admin', 'manager')
  // Customs results (corridor, release, declaration) — declarants and admins only; the database enforces it too.
  const canDeclare = hasRole('admin', 'declarant')
  const [decls, setDecls] = useState<Decl[]>([])
  const [declsOpen, setDeclsOpen] = useState(true)
  const [declSearch, setDeclSearch] = useState('')
  const dq = declSearch.trim().toLowerCase()
  const declsShown = dq ? decls.filter(d => [d.client?.name, d.container_number, d.origin, d.destination_station, d.destination_city].some(v => v?.toLowerCase().includes(dq))) : decls
  useEffect(() => {
    // The card closes when the declaration is marked ready, the container is released or delivered; the newest request is on top.
    const db = createClient()
    db.from('shipments').select(DECL_COLS).not('declarant_request_at', 'is', null).is('declaration_at', null).is('release_date', null).is('delivery_date', null)
      .order('declarant_request_at', { ascending: false }).limit(200).then(async ({ data }) => {
        const rows = (data as unknown as Omit<Decl, 'papers'>[]) ?? []
        const { data: links } = rows.length ? await db.from('loading_links').select('shipment_id, submitted_at, expires_at').not('submitted_at', 'is', null).in('shipment_id', rows.map(r => r.id)) : { data: [] }
        // What is really in, by the rules of «Списки» — the card is opened by a bill of lading too, without any list.
        setDecls(rows.map(r => {
          const n = packingNeeds(r, (links ?? []).filter(l => l.shipment_id === r.id))
          return { ...r, papers: [n.list === 'have' && 'загрузочный лист', n.invoice && 'инвойс', r.bl_at && 'коносамент'].filter(Boolean).join(', ') }
        }))
      })
  }, [selectedId, version])
  // The declaration files (one or several) go into the shipment's documents, labelled «Таможенная декларация N»; attaching them closes the card.
  const [uploading, setUploading] = useState<string | null>(null)
  const declared = async (id: string, files: File[]) => {
    setUploading(id); setError('')
    const db = createClient()
    const paths = files.map((f, n) => `${id}/declaration/${Date.now() + n}_${safeName(f.name)}`)
    const ups = await Promise.all(files.map((f, n) => db.storage.from('shipment-docs').upload(paths[n], f, { contentType: f.type || undefined })))
    const up = ups.find(u => u.error) ?? ups[0]
    const { data: s } = up.error ? { data: null } : await db.from('shipments').select('excel_files').eq('id', id).single()
    const { error } = up.error ? up : await db.from('shipments').update({
      excel_files: [...(s?.excel_files ?? []), ...paths.map(p => db.storage.from('shipment-docs').getPublicUrl(p).data.publicUrl)],
      declaration_at: new Date().toLocaleDateString('sv-SE'),
    }).eq('id', id)
    setUploading(null)
    if (error) { setError(`Не сохранилось: ${error.message}`); return }
    setDecls(d => d.filter(x => x.id !== id))
  }
  const patchJob = async (id: string, patch: Partial<Pick<Job, 'customs_corridor' | 'release_date' | 'customs_date' | 'declaration_at'>>, what: string) => {
    setJobs(js => js && js.map(j => (j.id === id ? { ...j, ...patch } : j)))
    const { error } = await createClient().from('shipments').update(patch).eq('id', id)
    if (error) setError(`${what} не сохранился: ${error.message}`)
    if (error || patch.release_date) setVersion(x => x + 1) // a release takes the card off «Ждут декларацию»
  }
  const today = () => new Date().toLocaleDateString('sv-SE')
  // Released = the declaration is done: mark it (unless already marked), so nobody is still asked to make it.
  const declDone = (j: Job, date: string) => (j.declaration_at ? {} : { declaration_at: date })
  // Green corridor = no checks, the goods are released right away: it also sets today's release date.
  const setCorridor = (j: Job, v: Corridor | null) =>
    patchJob(j.id, v === 'green' && !j.release_date ? { customs_corridor: v, release_date: today(), ...declDone(j, today()) } : { customs_corridor: v }, 'Коридор')
  const setRelease = (id: string, d: string | null) => patchJob(id, { release_date: d }, 'Выпуск')
  // «Выпущен»: a window to attach the release documents (one or several); they go into the shipment's files and set the release date.
  const [releasing, setReleasing] = useState<{ job: Job; date: string; files: File[] } | null>(null)
  const [releaseSaving, setReleaseSaving] = useState(false)
  const release = async (e: FormEvent) => {
    e.preventDefault()
    if (!releasing?.files.length) return
    const { job, date, files } = releasing
    setReleaseSaving(true); setError('')
    const db = createClient()
    const paths = files.map((f, n) => `${job.id}/release/${Date.now() + n}_${safeName(f.name)}`)
    const ups = await Promise.all(files.map((f, n) => db.storage.from('shipment-docs').upload(paths[n], f, { contentType: f.type || undefined })))
    const up = ups.find(u => u.error) ?? ups[0]
    const { data: s } = up.error ? { data: null } : await db.from('shipments').select('excel_files').eq('id', job.id).single()
    const { error } = up.error ? up : await db.from('shipments').update({
      excel_files: [...(s?.excel_files ?? []), ...paths.map(p => db.storage.from('shipment-docs').getPublicUrl(p).data.publicUrl)],
      release_date: date, ...declDone(job, date),
    }).eq('id', job.id)
    setReleaseSaving(false)
    if (error) { setError(`Не сохранилось: ${error.message}`); return }
    setJobs(js => js && js.map(j => (j.id === job.id ? { ...j, release_date: date, ...declDone(job, date) } : j)))
    setDecls(d => d.filter(x => x.id !== job.id))
    setReleasing(null)
  }

  // Customs-only jobs plus our own shipments near or past the border (BL / pre-border tracking / arrival) and not delivered yet.
  useEffect(() => {
    createClient().from('shipments').select(COLS).or('kind.eq.customs,and(kind.eq.shipment,delivery_date.is.null,is_completed.eq.false,or(arrival_date.not.is.null,customs_date.not.is.null,release_date.not.is.null,pre_border_at.not.is.null,bl_at.not.is.null))').order('customs_date', { ascending: false, nullsFirst: true }).limit(1000)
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

  // Customs only: once the truck leaves, the job moves to «Авто» and drops off here.
  const all = (jobs ?? []).filter(j => customsStage(j) !== null && STAGES.some(s => s.key === customsStage(j)))
  const q = search.trim().toLowerCase()
  // «Все»: grouped by stage (at customs first), each group under its own header.
  const order = (j: Job) => STAGES.findIndex(s => s.key === stageOf(j))
  // A search looks through all stages, whatever tab is open.
  const grouped = stage === 'all' || !!q
  const visible = all.filter(j => q ? [j.container_number, j.recipient?.name, j.client?.name].some(v => v?.toLowerCase().includes(q)) : stage === 'all' || stageOf(j) === stage).sort((a, b) => order(a) - order(b))
  const count = (st: CustomsStage) => all.filter(j => stageOf(j) === st).length
  const set = (patch: Partial<typeof emptyDraft>) => setDraft(d => d && { ...d, ...patch })

  // Release: a button while at customs, then the date (tap to correct).
  const releaseControl = (j: Job, st: CustomsStage) => canDeclare && j.release_date ? (
    <label title="Дата выпуска — нажмите, чтобы изменить" className="relative inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-[12px] text-slate-600 hover:bg-slate-100">
      <ShieldCheck aria-hidden="true" className="size-3.5 text-emerald-600" />Выпуск {fmtDate(j.release_date)}
      <input type="date" aria-label="Дата выпуска" value={j.release_date} onChange={e => setRelease(j.id, e.target.value || null)} className="absolute inset-0 cursor-pointer opacity-0" />
    </label>
  ) : canDeclare && st === 'customs' ? (
    <button type="button" onClick={() => { setError(''); setReleasing({ job: j, date: today(), files: [] }) }} title="Таможня выпустила груз — приложить документ о выпуске"
      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-[12px] font-medium text-slate-700 shadow-sm hover:border-slate-300 hover:bg-slate-50">
      <ShieldCheck aria-hidden="true" className="size-3.5 text-slate-400" />Выпущен
    </button>
  ) : canDeclare && st === 'border' ? (
    // At the border → entered customs today (the date can be corrected in the shipment window).
    <button type="button" onClick={() => patchJob(j.id, { customs_date: today() }, 'Дата таможни')} title="Контейнер заехал на таможню сегодня"
      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-[12px] font-medium text-slate-700 shadow-sm hover:border-slate-300 hover:bg-slate-50">
      <Stamp aria-hidden="true" className="size-3.5 text-slate-400" />На таможне
    </button>
  ) : j.release_date && <span className="text-[12px] text-slate-500">Выпуск {fmtDate(j.release_date)}</span>
  const corridorControl = (j: Job, st: CustomsStage) => canDeclare && st === 'customs' ? ( // once released the corridor is history: a chip, not a control
    // A control, not a label: bordered button with a chevron; the native select on top does the picking.
    <label title="Выбрать коридор" className="relative inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-[12px] font-medium text-slate-700 shadow-sm transition-colors hover:border-slate-300 hover:bg-slate-50 focus-within:ring-2 focus-within:ring-indigo-500/30">
      <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', j.customs_corridor ? CORRIDOR_DOT[j.customs_corridor] : 'border border-dashed border-slate-400')} />
      <span className={j.customs_corridor ? undefined : 'text-slate-500'}>{j.customs_corridor ? CORRIDORS[j.customs_corridor].label : 'Коридор'}</span>
      <ChevronDown aria-hidden="true" className="size-3.5 text-slate-400" />
      <select aria-label="Коридор" value={j.customs_corridor ?? ''} onChange={e => setCorridor(j, (e.target.value || null) as Corridor | null)}
        className="absolute inset-0 cursor-pointer opacity-0">
        <option value="">Не назначен</option>
        {(Object.keys(CORRIDORS) as Corridor[]).map(k => <option key={k} value={k}>{CORRIDORS[k].label}</option>)}
      </select>
    </label>
  ) : j.customs_corridor && <Chip tone={CORRIDORS[j.customs_corridor].tone} className="max-lg:bg-white">{CORRIDORS[j.customs_corridor].label}</Chip>

  return (
    <div className="space-y-5 pb-6">
      <PageHeader title="Таможня" subtitle="Растаможка в Казахстане">
        {canEdit && <PageAction icon={Plus} onClick={() => { setError(''); setDraft(emptyDraft) }}>Новый заказ</PageAction>}
      </PageHeader>
      {error && !draft && <p role="alert" className="text-[13px] text-red-600">{error}</p>}

      {decls.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white">
          <button type="button" onClick={() => setDeclsOpen(o => !o)} aria-expanded={declsOpen}
            className={cn('flex w-full items-center gap-3 rounded-t-2xl bg-slate-50 px-4 py-2.5 text-left', declsOpen ? 'border-b border-slate-100' : 'rounded-b-2xl')}>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-white text-slate-600 shadow-sm"><FileText className="size-4" /></span>
            <h2 className="flex-1 text-[14px] font-semibold text-slate-900 font-heading">Ждут декларацию</h2>
            <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-slate-900 px-2 text-[12px] font-semibold tabular-nums text-white">{decls.length}</span>
            <ChevronDown className={cn('size-4 text-slate-400 transition-transform', !declsOpen && '-rotate-90')} />
          </button>
          {declsOpen && <div className="space-y-2 p-3">
          <SearchInput value={declSearch} onChange={setDeclSearch} placeholder="Клиент, контейнер, город" className="sm:w-full" />
          {!declsShown.length && <p className="py-4 text-center text-[13px] text-slate-400">Ничего не найдено</p>}
          <ul className="space-y-1.5">
            {declsShown.map(d => {
              const days = Math.floor((Date.now() - Date.parse(d.declarant_request_at)) / 86400000)
              return (
                <li key={d.id} className="flex items-center gap-3 rounded-xl bg-slate-100 px-3 py-2.5">
                  <button type="button" onClick={() => openShipment(d.id)} className="min-w-0 flex-1 text-left">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-[13px] font-medium text-slate-900">{d.client?.name || 'Без клиента'}</span>
                      <Chip mono className="bg-white">{d.container_number || 'без номера'}</Chip>
                    </span>
                    <span className="mt-0.5 block truncate text-[12px] text-slate-500">
                      {[d.origin, d.destination_station, d.destination_city].filter(Boolean).join(' → ') || '—'}{d.container_size ? ` · ${d.container_size} ft` : ''} · {d.papers ? `есть: ${d.papers}` : 'документов ещё нет'}{d.packing_list?.length ? ` (${d.packing_list.length} поз.)` : ''} · с {fmtDate(new Date(d.declarant_request_at).toLocaleDateString('sv-SE'))}
                    </span>
                  </button>
                  <span className="w-14 shrink-0 text-right text-[12px] tabular-nums text-slate-500">{days} дн.</span>
                  {canDeclare && (
                    <label className={cn('flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-[12px] font-medium text-white hover:bg-slate-800', uploading === d.id && 'pointer-events-none opacity-60')}>
                      <Paperclip className="size-3.5" /> {uploading === d.id ? 'Загружаем…' : 'Прикрепить декларации'}
                      <input type="file" multiple className="hidden" accept=".pdf,.xls,.xlsx,.doc,.docx,image/*" onChange={e => { const fs = Array.from(e.target.files ?? []); e.target.value = ''; if (fs.length) declared(d.id, fs) }} />
                    </label>
                  )}
                </li>
              )
            })}
          </ul>
          </div>}
        </section>
      )}

      <div className="hidden gap-3 sm:grid sm:grid-cols-4">{/* phone: the tabs below already show these counts */}
        {STAGES.map(s => <StatCard key={s.key} icon={ICONS[s.key]} label={s.label} value={count(s.key)} onClick={() => setStage(s.key)} />)}
      </div>

      <div className="space-y-3 lg:space-y-5">
        <FilterBar>
          <FilterTabs label="Этап" value={stage} onChange={setStage} options={[...STAGES.map(s => ({ key: s.key, label: s.label, count: count(s.key) })), { key: 'all' as const, label: 'Все', count: all.length }]} />
          <SearchInput value={search} onChange={setSearch} placeholder="Контейнер, получатель, клиент" />
        </FilterBar>
        {jobs === null ? (
          <div className="space-y-2 p-4">{[...Array(3)].map((_, i) => <div key={i} className="skeleton h-12 w-full rounded-lg" />)}</div>
        ) : visible.length === 0 ? (
          <p className="px-6 py-14 text-center text-[14px] font-medium text-slate-500">{q ? 'Ничего не найдено' : all.length ? 'На этом этапе заказов нет' : 'Заказов пока нет — нажмите «Новый заказ»'}</p>
        ) : (<>
          <ul className="grid gap-3 sm:grid-cols-2 lg:hidden">
            {visible.map((j, i) => {
              const st = stageOf(j), date = stageDate(j, st), photos = j.photos ?? []
              const header = grouped && (i === 0 || stageOf(visible[i - 1]) !== st)
              const name = CUSTOMS_STAGES.find(s => s.key === st)!.label
              const release = canDeclare && releaseControl(j, st), corridor = corridorControl(j, st) // the chip already shows the release date
              return (
                <Fragment key={j.id}>
                {header && <li className="col-span-full px-1 text-[12px] font-medium text-slate-600">{name} · {visible.filter(v => stageOf(v) === st).length}</li>}
                {/* The whole card opens the shipment: the container button's ::after covers it; the photo and the controls sit on top. */}
                <li className="relative flex min-w-0 gap-3.5 rounded-2xl bg-slate-100 p-3.5 transition-colors focus-within:ring-2 focus-within:ring-indigo-500/30 hover:bg-slate-200/70">
                  {photos.length ? (
                    <button type="button" onClick={() => setViewer({ urls: photos, index: 0 })} aria-label={`Посмотреть фото: ${photos.length}`} className="relative z-10 size-16 shrink-0 overflow-hidden rounded-xl bg-white">
                      {/* eslint-disable-next-line @next/next/no-img-element -- files from storage, any size */}
                      <img src={photos[0]} alt="" loading="lazy" className="size-full object-cover" />
                      {photos.length > 1 && <span className="absolute bottom-1 right-1 rounded-md bg-slate-900/70 px-1.5 text-[11px] font-medium leading-[18px] tabular-nums text-white">{photos.length}</span>}
                    </button>
                  ) : (
                    <div className="flex size-16 shrink-0 items-center justify-center rounded-xl bg-white text-slate-400">{createElement(ICONS[st], { className: 'size-6', strokeWidth: 1.75, 'aria-hidden': true })}</div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                      <button type="button" onClick={() => openShipment(j.id)} className="shrink-0 text-left font-heading text-[15px] font-bold leading-5 tabular-nums text-slate-900 outline-none after:absolute after:inset-0 after:rounded-2xl">{j.container_number || 'Без номера'}</button>
                      <Chip tone={TONES[st]} className="bg-white">{st === 'soon' ? 'Скоро' : name}{date && ` ${fmtDate(date).slice(0, 5)}`}</Chip>
                    </div>
                    <p className="mt-1 flex items-center gap-1.5 text-[13px] font-medium leading-[18px] text-slate-700"><Building2 className={ic} aria-hidden="true" /><span className="truncate">{j.recipient?.name || j.client?.name || 'Без получателя'}</span></p>
                    <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[13px] leading-[18px] text-slate-500">
                      <MapPin className={ic} aria-hidden="true" /><span className="truncate">{j.destination_station || '—'}</span><ArrowRight className="size-3.5 shrink-0" aria-hidden="true" /><span className="truncate">{j.destination_city || '—'}</span>
                    </p>
                    {(j.container_size || j.gross_kg) && (
                      <p className="mt-0.5 flex flex-wrap gap-x-3 text-[13px] leading-[18px] tabular-nums text-slate-500">
                        {j.container_size && <span className="flex items-center gap-1.5"><Container className={ic} aria-hidden="true" />{j.container_size} фут</span>}
                        {j.gross_kg && <span className="flex items-center gap-1.5"><Weight className={ic} aria-hidden="true" />Брутто {Number(j.gross_kg).toLocaleString('ru-RU')} кг</span>}
                      </p>
                    )}
                    {(release || corridor) && <div className="relative z-10 mt-2 flex w-fit flex-wrap items-center gap-2">{release}{corridor}</div>}
                  </div>
                </li>
                </Fragment>
              )
            })}
          </ul>
          <div className="hidden rounded-2xl bg-slate-100 p-2 pt-0 lg:block">
          <table className="w-full table-fixed text-[13px]">
            <colgroup><col className="w-[200px]" /><col /><col /><col className="w-[150px]" />{canDeclare && <col className="w-[165px] xl:w-[290px]" />}</colgroup>
            <thead>
              <tr className="text-left text-[12px] text-slate-500">
                <th className="px-4 py-2.5 font-medium">Контейнер</th>
                <th className="px-3 py-2.5 font-medium">Получатель</th>
                <th className="px-3 py-2.5 font-medium">Маршрут</th>
                <th className="px-3 py-2.5 font-medium">Статус</th>
                {canDeclare && <th className="px-4 py-2.5 font-medium">Выпуск и коридор</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 [&_td]:bg-white [&_tr:first-child>td:first-child]:rounded-tl-xl [&_tr:first-child>td:last-child]:rounded-tr-xl [&_tr:last-child>td:first-child]:rounded-bl-xl [&_tr:last-child>td:last-child]:rounded-br-xl">
              {visible.map((j, i) => {
                const st = stageOf(j), date = stageDate(j, st), photos = j.photos ?? []
                const header = grouped && (i === 0 || stageOf(visible[i - 1]) !== st)
                const name = CUSTOMS_STAGES.find(s => s.key === st)!.label
                return (
                  <Fragment key={j.id}>
                  {header && <tr><td colSpan={canDeclare ? 5 : 4} className="bg-slate-50! px-4 py-1.5 text-[12px] font-medium text-slate-600">{name} · {visible.filter(v => stageOf(v) === st).length}</td></tr>}
                  <tr onClick={() => openShipment(j.id)} className="cursor-pointer hover:[&>td]:bg-slate-50!">
                    <td className="px-4 py-2">
                      <div className="flex items-center gap-2.5">
                        {photos.length ? (
                          <button type="button" onClick={e => { e.stopPropagation(); setViewer({ urls: photos, index: 0 }) }} aria-label={`Посмотреть фото: ${photos.length}`} title={`Фото: ${photos.length}`} className="size-9 shrink-0 overflow-hidden rounded-lg bg-slate-100">
                            {/* eslint-disable-next-line @next/next/no-img-element -- files from storage, any size */}
                            <img src={photos[0]} alt="" loading="lazy" className="size-full object-cover" />
                          </button>
                        ) : (
                          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-400">{createElement(ICONS[st], { className: 'size-4', 'aria-hidden': true })}</div>
                        )}
                        <div className="min-w-0">
                          <button type="button" onClick={e => { e.stopPropagation(); openShipment(j.id) }} className="block max-w-full whitespace-nowrap text-left font-semibold tabular-nums text-slate-900">{j.container_number || 'Без номера'}</button>
                          <p className="truncate text-[11.5px] tabular-nums text-slate-500">{[j.container_size && `${j.container_size} фут`, j.gross_kg && `${Number(j.gross_kg).toLocaleString('ru-RU')} кг`].filter(Boolean).join(' · ')}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <p className="truncate font-medium text-slate-800" title={j.recipient?.name || j.client?.name}>{j.recipient?.name || j.client?.name || 'Без получателя'}</p>
                      {j.cargo_description && <p className="truncate text-[11.5px] text-slate-500" title={j.cargo_description}>{j.cargo_description}</p>}
                    </td>
                    <td className="px-3 py-2">
                      <p className="truncate text-slate-800">{j.destination_city || '—'}</p>
                      <p className="truncate text-[11.5px] text-slate-500">граница: {j.destination_station || '—'}</p>
                    </td>
                    <td className="px-3 py-2"><div className="flex flex-col items-start gap-1">
                      <Chip tone={TONES[st]}>{st === 'soon' ? 'Скоро' : name}{date && ` ${fmtDate(date).slice(0, 5)}`}</Chip>
                      {!canDeclare && corridorControl(j, st)}
                    </div></td>
                    {canDeclare && <td className="px-4 py-2" onClick={e => e.stopPropagation()}><div className="flex flex-col items-start gap-1.5 xl:flex-row xl:items-center xl:gap-2">{releaseControl(j, st)}{corridorControl(j, st)}</div></td>}
                  </tr>
                  </Fragment>
                )
              })}
            </tbody>
          </table>
          </div>
        </>)}
      </div>

      {viewer && <PhotoViewer urls={viewer.urls} index={viewer.index} onClose={() => setViewer(null)} />}
      {releasing && (
        <div data-overlay className="fixed inset-0 z-[100] flex items-end justify-center md:items-center md:p-4" onClick={() => !releaseSaving && setReleasing(null)}>
          <div className="absolute inset-0 bg-black/30 backdrop-blur-sm animate-in fade-in duration-150" />
          <form onSubmit={release} onClick={e => e.stopPropagation()}
            className="relative mx-3 mb-3 flex w-full flex-col overflow-hidden rounded-[28px] border border-white/60 bg-gradient-to-br from-indigo-50/70 via-white/60 to-violet-50/70 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_12px_40px_-4px_rgba(79,70,229,0.25),0_4px_12px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_0_rgba(255,255,255,0.8)] backdrop-blur-[24px] backdrop-saturate-200 animate-in slide-in-from-bottom duration-200 md:mx-0 md:mb-0 md:max-w-[440px]">
            <div className="flex items-center justify-between border-b border-white/60 px-5 py-3">
              <div className="min-w-0">
                <p className="font-heading text-[15px] font-bold text-slate-900">Выпуск с таможни</p>
                <p className="whitespace-nowrap font-mono text-[12px] text-slate-500">{releasing.job.container_number ?? '—'}</p>
              </div>
              <button type="button" onClick={() => setReleasing(null)} aria-label="Закрыть" className="flex size-8 items-center justify-center rounded-full bg-white/50 active:bg-white/80"><X className="size-4 text-slate-500" /></button>
            </div>
            <div className="space-y-3 px-5 py-4">
              <label className="block"><span className={label}>Дата выпуска</span><input type="date" required className={inp} value={releasing.date} onChange={e => setReleasing({ ...releasing, date: e.target.value })} /></label>
              <label className="block">
                <span className={label}>Документы о выпуске *</span>
                <span className="flex h-20 cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-200 bg-white/60 px-3 text-[13px] text-slate-500 hover:border-indigo-300">
                  {releasing.files.length ? <><FileText className="size-4 shrink-0 text-slate-600" /><span className="truncate text-slate-700">{releasing.files.length === 1 ? releasing.files[0].name : `Файлов: ${releasing.files.length} · ${releasing.files.map(f => f.name).join(', ')}`}</span></> : <><Paperclip className="size-4" />Выбрать файлы</>}
                </span>
                <input type="file" required multiple accept="image/*,.pdf,.doc,.docx,.xls,.xlsx" className="sr-only" onChange={e => setReleasing({ ...releasing, files: Array.from(e.target.files ?? []) })} />
              </label>
              {error && <p role="alert" className="px-1 text-[13px] text-red-600">{error}</p>}
            </div>
            <div className="flex items-center gap-2 border-t border-white/60 bg-white/20 px-5 pt-3">
              <button type="button" onClick={() => setReleasing(null)} className="h-10 flex-1 rounded-xl border border-white/80 bg-white/60 text-[13px] font-medium text-slate-600 active:bg-white/90">Отмена</button>
              <button type="submit" disabled={releaseSaving || !releasing.files.length} className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 text-[13px] font-semibold text-white shadow-md shadow-indigo-500/25 active:bg-indigo-700 disabled:opacity-50">
                <ShieldCheck className="size-3.5" /> {releaseSaving ? 'Сохраняем…' : 'Выпущен'}
              </button>
            </div>
          </form>
        </div>
      )}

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
                {!hasRole('manager') && <><label><span className={label}>Растаможка, $</span><input inputMode="decimal" className={inp} placeholder="—" value={draft.customs_cost} onChange={e => set({ customs_cost: e.target.value })} /></label>
                <label><span className={label}>Авто, $</span><input inputMode="decimal" className={inp} placeholder="—" value={draft.truck_cost} onChange={e => set({ truck_cost: e.target.value })} /></label></>}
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
