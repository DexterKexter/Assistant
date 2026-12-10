'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useState, type FormEvent } from 'react'
import { Truck, CircleCheck, ArrowRight, X, Save, ExternalLink, Camera, Phone, Send } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { PageHeader } from '@/components/page-header'
import { Chip, type ChipTone } from '@/components/chip'
import { PhotoViewer } from '@/components/photo-viewer'
import { FilterBar, FilterTabs, SearchInput } from '@/components/filter-bar'
import { SearchableSelect } from '@/components/searchable-select'
import { useShipmentModal } from '@/lib/shipment-modal'
import { useProfile } from '@/lib/useProfile'
import { AUTO_STAGES, autoStage, autoStageDate, type AutoStage } from '@/lib/auto-delivery'
import { shrinkAll } from '@/lib/shrink-image'
import { cn, fmtDate } from '@/lib/utils'

type Row = {
  id: string; kind: string | null; container_number: string | null; client: { name: string } | null
  destination_station: string | null; destination_city: string | null
  arrival_date: string | null; customs_date: string | null; release_date: string | null; truck_date: string | null; delivery_date: string | null; is_completed: boolean | null; bl_at: string | null; container_size: number | null; photos: string[] | null
  truck_number: string | null; truck_driver: string | null; truck_carrier_id: string | null; truck_cost: number | null
}

const COLS = 'id, kind, container_number, client:clients(name), destination_station, destination_city, arrival_date, customs_date, release_date, truck_date, delivery_date, is_completed, truck_number, truck_driver, truck_carrier_id, truck_cost, bl_at, container_size, photos'
// Truck photos live among the shipment's photos, in their own folder: the shipment window shows them too.
const truckPhotos = (r: Row) => (r.photos ?? []).filter(u => u.includes(`/${r.id}/truck/`))
// Two plates in one column, «голова / прицеп»: truck_number is plain text everywhere else it is shown.
const plates = (v: string | null) => { const [head = '', trailer = ''] = (v ?? '').split(' / '); return { head: head === '—' ? '' : head, trailer } }
const plateText = (head: string, trailer: string) => {
  const [h, t] = [head, trailer].map(v => v.trim().toUpperCase())
  return t ? `${h || '—'} / ${t}` : h || null
}
const today = () => new Date().toLocaleDateString('sv-SE')
const ORDER: AutoStage[] = ['waiting', 'soon', 'truck', 'delivered']

// What the row is waiting for right now. Waiting for a truck splits by customs: only a released container can leave.
function status(r: Row, st: AutoStage): { tone: ChipTone; text: string; date: string | null } {
  if (st === 'waiting' && r.release_date) return { tone: 'green', text: 'Выпущен', date: r.release_date }
  if (st === 'waiting') return { tone: 'amber', text: r.customs_date ? 'На таможне' : 'На границе', date: r.customs_date || r.arrival_date }
  if (st === 'truck') return { tone: 'indigo', text: 'В пути', date: r.truck_date }
  if (st === 'delivered') return { tone: 'green', text: 'Доставлен', date: r.delivery_date }
  return { tone: 'gray', text: 'Скоро на границе', date: null }
}

const label = 'mb-1 block text-[11px] font-medium uppercase tracking-wider text-slate-500'
const num = (v: string) => (v.trim() ? Number(v.replace(',', '.').replace(/\s/g, '')) : null)
const inp = 'h-9 shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 text-[13px] text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500/30 focus:border-indigo-300'

// «Авто»: the truck leg from the KZ border / customs to the client. Containers and customs-only jobs together:
// everything that has a bill of lading or reached the border and is not delivered, plus everything that ever got a truck date.
export default function AutoPage() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [carriers, setCarriers] = useState<Record<string, string>>({})
  const [stage, setStage] = useState<'all' | AutoStage>('waiting')
  const [search, setSearch] = useState('')
  // The «Авто» window of one row; null = closed. Money and dates are kept as typed.
  const [draft, setDraft] = useState<{ row: Row; truck_date: string; head: string; trailer: string; truck_driver: string; truck_carrier_id: string; truck_cost: string; delivery_date: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState<string | null>(null) // shipment id
  const [viewer, setViewer] = useState<{ urls: string[]; index: number } | null>(null)
  const { openShipment, selectedId } = useShipmentModal()
  const { hasRole } = useProfile()
  const canEdit = hasRole('admin', 'manager', 'auto')

  useEffect(() => {
    createClient().from('shipments').select(COLS)
      .or('truck_date.not.is.null,and(delivery_date.is.null,is_completed.not.is.true,or(arrival_date.not.is.null,customs_date.not.is.null,release_date.not.is.null,bl_at.not.is.null))')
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

  // Photos are saved at once, in the list and in the window alike. The list is re-read right before the write, so a photo
  // added elsewhere meanwhile is not lost.
  const editPhotos = async (id: string, change: (photos: string[]) => string[]) => {
    const { data, error } = await createClient().from('shipments').select('photos').eq('id', id).single()
    if (error) { alert(`Не удалось сохранить фото: ${error.message}`); return }
    const photos = change(data.photos ?? [])
    await save(id, { photos: photos.length ? photos : null })
  }
  const addPhotos = async (id: string, list: FileList | null) => {
    const picked = Array.from(list ?? [])
    if (!picked.length) return
    setUploading(id)
    const store = createClient().storage.from('shipment-docs')
    const urls: string[] = []
    let failed = ''
    for (const [i, file] of (await shrinkAll(picked)).entries()) {
      const path = `${id}/truck/${Date.now()}_${i}_${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`
      const { error } = await store.upload(path, file, { contentType: file.type || undefined })
      if (error) failed = error.message
      else urls.push(store.getPublicUrl(path).data.publicUrl)
    }
    if (urls.length) await editPhotos(id, p => [...p, ...urls])
    setUploading(null)
    if (failed) alert(`Не все фото загрузились: ${failed}`)
  }

  const open = (r: Row, preset: { truck_date?: string; delivery_date?: string } = {}) => setDraft({ row: r, truck_date: r.truck_date ?? '', ...plates(r.truck_number), truck_driver: r.truck_driver ?? '', truck_carrier_id: r.truck_carrier_id ?? '', truck_cost: r.truck_cost == null ? '' : String(r.truck_cost), delivery_date: r.delivery_date ?? '', ...preset })
  const set = (patch: Partial<NonNullable<typeof draft>>) => setDraft(d => d && { ...d, ...patch })
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!draft) return
    setSaving(true)
    const ok = await save(draft.row.id, {
      truck_date: draft.truck_date || null, truck_number: plateText(draft.head, draft.trailer), truck_driver: draft.truck_driver.trim() || null,
      truck_carrier_id: draft.truck_carrier_id || null, truck_cost: num(draft.truck_cost), delivery_date: draft.delivery_date || null,
      ...(draft.delivery_date && { is_completed: true }), // same rule as in the shipment window
    })
    setSaving(false)
    if (ok) setDraft(null)
  }

  const all = rows ?? []
  const q = search.trim().toLowerCase()
  // A search looks through every stage. Released containers first (they can be loaded now), then whoever waits longest.
  const rank = (r: Row) => ORDER.indexOf(autoStage(r)!) * 2 + (r.release_date ? 0 : 1)
  const visible = all.filter(r => q ? [r.container_number, r.client?.name, r.truck_number, r.truck_driver, r.destination_city].some(v => v?.toLowerCase().includes(q)) : stage === 'all' || autoStage(r) === stage)
    .sort((a, b) => {
      const st = autoStage(a)!, da = autoStageDate(a, st) ?? '', db = autoStageDate(b, autoStage(b)!) ?? ''
      return rank(a) - rank(b) || (st === 'delivered' ? db.localeCompare(da) : da.localeCompare(db))
    })
  const draftPhotos = draft ? truckPhotos(rows?.find(r => r.id === draft.row.id) ?? draft.row) : []
  const count = (st: AutoStage) => all.filter(r => autoStage(r) === st).length

  return (
    <div className="space-y-5 pb-6">
      <PageHeader title="Авто" subtitle="Доставка машиной от границы до клиента" />

      <FilterBar>
        <FilterTabs label="Этап" value={stage} onChange={setStage} options={[...ORDER.map(key => ({ key, label: AUTO_STAGES.find(s => s.key === key)!.label, count: count(key) })), { key: 'all' as const, label: 'Все', count: all.length }]} />
        <SearchInput value={search} onChange={setSearch} placeholder="Контейнер, клиент, машина" />
      </FilterBar>

      {rows === null ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{[...Array(6)].map((_, i) => <div key={i} className="skeleton h-[200px] w-full rounded-2xl" />)}</div>
      ) : visible.length === 0 ? (
        <p className="rounded-2xl border border-slate-200/70 bg-white px-6 py-14 text-center text-[14px] font-medium text-slate-500">{q ? 'Ничего не найдено' : all.length ? 'На этом этапе ничего нет' : 'На границе сейчас нет контейнеров'}</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map(r => {
            const st = autoStage(r)!
            const { tone, text, date } = status(r, st)
            const photos = truckPhotos(r)
            const phone = r.truck_driver?.match(/\+?\d[\d\s()-]{8,}\d/)?.[0]
            const { head, trailer } = plates(r.truck_number)
            const assigned = !!(r.truck_number || r.truck_driver)
            const carrier = r.truck_carrier_id && carriers[r.truck_carrier_id]
            return (
              <li key={r.id} className="flex min-w-0 flex-col rounded-2xl border border-slate-200/70 bg-white">
                <button type="button" onClick={() => open(r)} className="block min-w-0 flex-1 rounded-t-2xl px-4 pb-3 pt-3.5 text-left hover:bg-slate-50/70">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-[14px] font-semibold tabular-nums text-slate-900">{r.container_number || 'Без номера'}</span>
                    <Chip tone={tone}>{text}{date && ` ${fmtDate(date).slice(0, 5)}`}</Chip>
                  </span>
                  <span className="mt-1 block truncate text-[13px] text-slate-600">{r.client?.name || 'Без клиента'}</span>
                  <span className="mt-0.5 flex items-center gap-1 text-[12px] text-slate-500">
                    <span className="truncate">{r.destination_station || '—'}</span><ArrowRight className="size-3 shrink-0" aria-hidden="true" /><span className="truncate">{r.destination_city || '—'}</span>
                    {r.container_size && <Chip className="ml-auto">{r.container_size} фут</Chip>}
                  </span>
                </button>

                <div className="flex min-h-12 items-center gap-2 border-t border-slate-100 px-4 py-2">
                  <Truck className="size-4 shrink-0 text-slate-400" aria-hidden="true" />
                  <div className="min-w-0 flex-1 text-[13px]">
                    {assigned ? (
                      <>
                        {r.truck_number && <p className="truncate font-semibold text-slate-900">{[head && `Голова ${head}`, trailer && `Прицеп ${trailer}`].filter(Boolean).join(' · ')}</p>}
                        {(r.truck_driver || carrier) && <p className="truncate text-slate-500">{[r.truck_driver, carrier].filter(Boolean).join(' · ')}</p>}
                      </>
                    ) : <p className="text-slate-400">Машины пока нет</p>}
                  </div>
                  {phone && <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} aria-label={`Позвонить водителю ${phone}`} title="Позвонить водителю" className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"><Phone className="size-4" /></a>}
                </div>

                <div className="flex items-center gap-2 border-t border-slate-100 px-4 py-3">
                  {photos.length > 0 && (
                    <button type="button" onClick={() => setViewer({ urls: photos, index: 0 })} aria-label={`Фото машины: ${photos.length}`} className="relative size-9 shrink-0 overflow-hidden rounded-lg bg-slate-100">
                      {/* eslint-disable-next-line @next/next/no-img-element -- files from storage, any size */}
                      <img src={photos[0]} alt="" loading="lazy" className="size-full object-cover" />
                      {photos.length > 1 && <span className="absolute inset-0 flex items-center justify-center bg-slate-900/50 text-[12px] font-semibold text-white">{photos.length}</span>}
                    </button>
                  )}
                  {canEdit && (
                    <>
                      <label title="Прикрепить фото" className={cn('flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-700 focus-within:ring-2 focus-within:ring-indigo-500/30 hover:bg-slate-50', uploading && 'pointer-events-none opacity-50')}>
                        <Camera className="size-4" aria-hidden="true" /> {uploading === r.id ? 'Загрузка…' : 'Фото'}
                        <input type="file" accept="image/*" multiple className="sr-only" disabled={!!uploading} onChange={e => { const input = e.currentTarget; addPhotos(r.id, input.files).finally(() => { input.value = '' }) }} />
                      </label>
                      {st !== 'delivered' && (() => {
                        const [Icon, name, preset] = st === 'truck' ? [CircleCheck, 'Доставлен', { delivery_date: today() }] as const
                          : assigned && st === 'waiting' ? [Send, 'Выехал', { truck_date: today() }] as const
                          : [Truck, assigned ? 'Изменить' : 'Назначить', {}] as const
                        return (
                          <button type="button" onClick={() => open(r, preset)} className="ml-auto flex h-9 min-w-0 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 text-[13px] font-medium text-white hover:bg-slate-800">
                            <Icon className="size-4 shrink-0" aria-hidden="true" /> {name}
                          </button>
                        )
                      })()}
                    </>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {draft && (
        <div data-overlay className="fixed inset-0 z-[100] flex items-end justify-center md:items-center md:p-4" onClick={() => !saving && setDraft(null)}>
          <div className="absolute inset-0 bg-black/30 backdrop-blur-sm animate-in fade-in duration-150" />
          <form onSubmit={submit} onClick={e => e.stopPropagation()}
            className="relative mx-3 mb-3 flex max-h-[92vh] w-full flex-col overflow-hidden rounded-[24px] bg-white pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_12px_40px_-4px_rgba(15,23,42,0.25)] animate-in slide-in-from-bottom duration-200 md:mx-0 md:mb-0 md:max-w-[560px] md:pb-3">
            <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate font-heading text-[15px] font-bold text-slate-900">Авто · {draft.row.container_number || 'Без номера'}</p>
                <p className="flex min-w-0 items-center gap-1 truncate text-[12px] text-slate-500">
                  {draft.row.client?.name || 'Без клиента'} · {draft.row.destination_station || '—'}<ArrowRight className="size-3 shrink-0" aria-hidden="true" />{draft.row.destination_city || '—'}
                </p>
              </div>
              <button type="button" onClick={() => { openShipment(draft.row.id); setDraft(null) }} title="Открыть перевозку" aria-label="Открыть перевозку" className="flex size-8 shrink-0 items-center justify-center rounded-full hover:bg-slate-100"><ExternalLink className="size-4 text-slate-500" /></button>
              <button type="button" onClick={() => setDraft(null)} aria-label="Закрыть" className="flex size-8 shrink-0 items-center justify-center rounded-full hover:bg-slate-100"><X className="size-4 text-slate-500" /></button>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            <fieldset disabled={!canEdit} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="grid grid-cols-2 gap-3 sm:col-span-2">
                  <label><span className={label}>Голова</span><input className={cn(inp, 'w-full uppercase placeholder:normal-case')} placeholder="Номер тягача" value={draft.head} onChange={e => set({ head: e.target.value })} /></label>
                  <label><span className={label}>Прицеп</span><input className={cn(inp, 'w-full uppercase placeholder:normal-case')} placeholder="Номер прицепа" value={draft.trailer} onChange={e => set({ trailer: e.target.value })} /></label>
                </div>
                <label><span className={label}>Водитель, телефон</span><input className={cn(inp, 'w-full')} placeholder="Имя, +7…" value={draft.truck_driver} onChange={e => set({ truck_driver: e.target.value })} /></label>
                <div><span className={label}>Авто-перевозчик</span><SearchableSelect placeholder="Выберите..." options={Object.entries(carriers).map(([value, label]) => ({ value, label }))} value={draft.truck_carrier_id} onChange={v => set({ truck_carrier_id: v })} /></div>
                <label className="sm:col-span-2"><span className={label}>Стоимость авто, $</span><input inputMode="decimal" className={cn(inp, 'w-full')} placeholder="—" value={draft.truck_cost} onChange={e => set({ truck_cost: e.target.value })} /></label>
              </div>
              <div className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-4">
                <label><span className={label}>Авто отправлено</span><input type="date" className={cn(inp, 'w-full')} value={draft.truck_date} onChange={e => set({ truck_date: e.target.value })} /></label>
                <label><span className={label}>Доставлен клиенту</span><input type="date" className={cn(inp, 'w-full')} value={draft.delivery_date} onChange={e => set({ delivery_date: e.target.value })} /></label>
              </div>
            </fieldset>
              {(canEdit || draftPhotos.length > 0) && (
                <div className="border-t border-slate-100 pt-4">
                  <span className={label}>Фото: голова и прицеп</span>
                  <div className="flex flex-wrap gap-2">
                    {draftPhotos.map((u, i) => (
                      <div key={u} className="relative size-20">
                        <button type="button" onClick={() => setViewer({ urls: draftPhotos, index: i })} aria-label={`Фото ${i + 1}`} className="size-full overflow-hidden rounded-xl bg-slate-100">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={u} alt="" loading="lazy" className="size-full object-cover" />
                        </button>
                        {canEdit && <button type="button" onClick={() => confirm('Убрать это фото?') && editPhotos(draft.row.id, p => p.filter(x => x !== u))} aria-label={`Убрать фото ${i + 1}`} className="absolute right-1 top-1 flex size-6 items-center justify-center rounded-full bg-slate-900/60 text-white hover:bg-slate-900"><X className="size-3.5" /></button>}
                      </div>
                    ))}
                    {canEdit && (
                      <label className={cn('flex size-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-slate-300 text-[11px] font-medium text-slate-500 focus-within:ring-2 focus-within:ring-indigo-500/30 hover:bg-slate-50', uploading && 'pointer-events-none opacity-50')}>
                        <Camera className="size-5" aria-hidden="true" /> {uploading === draft.row.id ? 'Загрузка…' : 'Добавить'}
                        <input type="file" accept="image/*" multiple className="sr-only" disabled={!!uploading} onChange={e => { const input = e.currentTarget; addPhotos(draft.row.id, input.files).finally(() => { input.value = '' }) }} />
                      </label>
                    )}
                  </div>
                </div>
              )}
            </div>
            {canEdit && (
              <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-5 pt-3">
                <button type="button" onClick={() => setDraft(null)} className="h-9 rounded-lg border border-slate-200 bg-white px-4 text-[13px] font-medium text-slate-700 hover:bg-slate-50 max-md:flex-1">Отмена</button>
                <button type="submit" disabled={saving} className="flex h-9 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 text-[13px] font-medium text-white hover:bg-slate-800 disabled:opacity-50 max-md:flex-1">
                  <Save className="size-3.5" /> {saving ? 'Сохраняем…' : 'Сохранить'}
                </button>
              </div>
            )}
          </form>
        </div>
      )}
      {viewer && <PhotoViewer urls={viewer.urls} index={viewer.index} onClose={() => setViewer(null)} />}
    </div>
  )
}
