'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Truck, ArrowRight, X, Save, ExternalLink, Camera, Phone, FileText, Upload, User, MapPin, Container, Weight, PackageCheck, Hourglass, CheckCircle2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { PageHeader } from '@/components/page-header'
import { Chip, type ChipTone } from '@/components/chip'
import { PhotoViewer } from '@/components/photo-viewer'
import { StatCard } from '@/components/stat-card'
import { FilterBar, FilterTabs, SearchInput } from '@/components/filter-bar'
import { docLabels } from '@/lib/doc-label'
import { useShipmentModal } from '@/lib/shipment-modal'
import { useProfile } from '@/lib/useProfile'
import { AUTO_STAGES, autoStage, autoStageDate, plates, plateText, type AutoStage } from '@/lib/auto-delivery'
import type { AutoEvent } from '@/lib/auto-notify'
import { shrinkAll } from '@/lib/shrink-image'
import { cn, fmtDate } from '@/lib/utils'
import { confirmDialog } from '@/components/confirm-dialog'

type Row = {
  id: string; kind: string | null; container_number: string | null; client: { name: string } | null
  destination_station: string | null; destination_city: string | null
  arrival_date: string | null; customs_date: string | null; release_date: string | null; truck_date: string | null; delivery_date: string | null; is_completed: boolean | null; bl_at: string | null; container_size: number | null; gross_kg: number | null; photos: string[] | null; excel_files: string[] | null
  truck_number: string | null; truck_driver: string | null; truck_cost: number | null; updated_at: string
}

const COLS = 'id, kind, container_number, client:clients(name), destination_station, destination_city, arrival_date, customs_date, release_date, truck_date, delivery_date, is_completed, truck_number, truck_driver, truck_cost, bl_at, container_size, gross_kg, photos, excel_files, updated_at'
// Truck photos live among the shipment's photos, in their own folder: the shipment window shows them too.
const isTruck = (r: Row) => (u: string) => u.includes(`/${r.id}/truck/`)
const truckPhotos = (r: Row) => (r.photos ?? []).filter(isTruck(r))
const cargoPhotos = (r: Row) => (r.photos ?? []).filter(u => !isTruck(r)(u))
// What a truck job usually adds; the key goes into the file name, where docLabel reads it.
const DOC_TYPES = [['nakladnaya', 'Накладная'], ['snt', 'СНТ'], ['tax_letter', 'Сопроводительное письмо'], ['other', 'Другой документ']] as const
// Cargo + container, what the truck will carry.
const gross = (r: Row) => (r.gross_kg ? `Брутто ${Number(r.gross_kg).toLocaleString('ru-RU')} кг` : null)
const ORDER: AutoStage[] = ['waiting', 'soon', 'truck', 'delivered']

const today = () => new Date().toLocaleDateString('sv-SE')
// Whole days from a date till today.
const daysSince = (date: string) => Math.round((Date.parse(today()) - Date.parse(date.slice(0, 10))) / 86400000)
const maxDays = (dates: (string | null)[]) => Math.max(0, ...dates.map(d => (d ? daysSince(d) : 0)))

// What the row is waiting for right now. Waiting for a truck splits by customs: only a released container can leave.
function status(r: Row, st: AutoStage): { tone: ChipTone; text: string; date: string | null } {
  if (st === 'waiting' && r.release_date) return { tone: 'green', text: 'Выпущен', date: r.release_date }
  if (st === 'waiting') return { tone: 'amber', text: r.customs_date ? 'На таможне' : 'На границе', date: r.customs_date || r.arrival_date }
  if (st === 'truck') {
    const days = daysSince(r.truck_date!) // a date still ahead is shown as it is
    return { tone: 'indigo', text: days > 0 ? `В пути ${days} дн.` : days === 0 ? 'Выехал сегодня' : 'В пути', date: days < 0 ? r.truck_date : null }
  }
  if (st === 'delivered') return { tone: 'green', text: 'Доставлен', date: r.delivery_date }
  return { tone: 'gray', text: 'Скоро на границе', date: null }
}

// What both the phone card and the desktop row show.
function view(r: Row) {
  const { head, trailer } = plates(r.truck_number)
  const plate = [head, trailer].filter(Boolean).join(' · ')
  return {
    ...status(r, autoStage(r)!), photos: [...truckPhotos(r), ...cargoPhotos(r)], plate, truck: [plate, r.truck_driver].filter(Boolean).join(' · '),
    phone: r.truck_driver?.match(/\+?\d[\d\s()-]{8,}\d/)?.[0],
  }
}

const ic = 'size-3.5 shrink-0 text-slate-400'
const label = 'mb-1 block text-[11px] font-medium uppercase tracking-wider text-slate-500'
const num = (v: string) => (v.trim() ? Number(v.replace(',', '.').replace(/\s/g, '')) : null)
const small = 'ml-1.5 text-[12px] font-normal tracking-normal text-slate-500'
// A count with how long the oldest one has been waiting.
const withDays = (n: number, days: number) => <>{n}{days > 0 && <span className={small}>до {days} дн.</span>}</>
const inp = 'h-9 shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 text-[13px] text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500/30 focus:border-indigo-300'

// «Авто»: the truck leg from the KZ border / customs to the client. Containers and customs-only jobs together:
// everything that has a bill of lading or reached the border and is not delivered, plus everything that ever got a truck date.
export default function AutoPage() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [stage, setStage] = useState<'all' | AutoStage>('waiting')
  const [search, setSearch] = useState('')
  // The «Авто» window of one row; null = closed. Money and dates are kept as typed.
  const [draft, setDraft] = useState<{ row: Row; truck_date: string; head: string; trailer: string; truck_driver: string; truck_cost: string; delivery_date: string } | null>(null)
  const [tab, setTab] = useState<'truck' | 'docs'>('truck')
  const [docType, setDocType] = useState<string>(DOC_TYPES[0][0])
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

  const save = async (id: string, patch: Partial<Row>) => {
    const { error } = await createClient().from('shipments').update(patch).eq('id', id)
    if (error) { alert(`Не удалось сохранить: ${error.message}`); return false }
    setRows(rs => rs && rs.map(r => (r.id === id ? { ...r, ...patch } : r)))
    return true
  }

  // Tells the «Авто перевозка» Telegram group. The data is already saved, so a failure is only reported.
  // One at a time: each message replaces the container's previous one, so two at once would miss each other.
  const sending = useRef(Promise.resolve())
  const notify = (id: string, event: AutoEvent) => {
    sending.current = sending.current.then(() => fetch('/api/telegram/auto', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, event }) }))
      .then(res => { if (!res.ok) throw new Error() })
      .catch(() => alert('Сохранено, но сообщение в группу «Авто перевозка» не ушло'))
  }

  // Photos and documents are saved at once, in the list and in the window alike. The list is re-read right before the
  // write, so a file added elsewhere meanwhile is not lost.
  const editFiles = async (id: string, col: 'photos' | 'excel_files', change: (urls: string[]) => string[]) => {
    const { data, error } = await createClient().from('shipments').select('photos, excel_files').eq('id', id).single()
    if (error) { alert(`Не удалось сохранить файл: ${error.message}`); return false }
    const urls = change(data[col] ?? [])
    return save(id, { [col]: urls.length ? urls : null })
  }
  const addFiles = async (id: string, col: 'photos' | 'excel_files', list: FileList | null) => {
    const picked = Array.from(list ?? [])
    if (!picked.length) return
    setUploading(id)
    const store = createClient().storage.from('shipment-docs')
    const urls: string[] = []
    let failed = ''
    for (const [i, file] of (await shrinkAll(picked)).entries()) {
      const name = file.name.replace(/[^a-zA-Z0-9._-]/g, '_')
      const path = `${id}/${col === 'photos' ? `truck/${Date.now()}_${i}` : `files/${Date.now() + i}_${docType}`}_${name}`
      const { error } = await store.upload(path, file, { contentType: file.type || undefined })
      if (error) failed = error.message
      else urls.push(store.getPublicUrl(path).data.publicUrl)
    }
    const ok = urls.length > 0 && await editFiles(id, col, p => [...p, ...urls])
    setUploading(null)
    if (ok && col === 'photos') notify(id, 'photo')
    if (failed) alert(`Не все файлы загрузились: ${failed}`)
  }

  const open = (r: Row) => { setTab('truck'); setDraft({ row: r, truck_date: r.truck_date ?? '', ...plates(r.truck_number), truck_driver: r.truck_driver ?? '', truck_cost: r.truck_cost == null ? '' : String(r.truck_cost), delivery_date: r.delivery_date ?? '' }) }
  const set = (patch: Partial<NonNullable<typeof draft>>) => setDraft(d => d && { ...d, ...patch })
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!draft) return
    setSaving(true)
    const ok = await save(draft.row.id, {
      truck_date: draft.truck_date || null, truck_number: plateText(draft.head, draft.trailer), truck_driver: draft.truck_driver.trim() || null,
      truck_cost: num(draft.truck_cost), delivery_date: draft.delivery_date || null,
      ...(draft.delivery_date && { is_completed: true }), // same rule as in the shipment window
    })
    setSaving(false)
    if (!ok) return
    setDraft(null)
    // One message per save: the furthest thing that just happened.
    const was = draft.row, event = draft.delivery_date && !was.delivery_date ? 'delivered' : draft.truck_date && !was.truck_date ? 'left'
      : (draft.head || draft.trailer || draft.truck_driver) && (plateText(draft.head, draft.trailer) !== was.truck_number || (draft.truck_driver.trim() || null) !== was.truck_driver) ? 'assigned' : null
    if (event) notify(was.id, event)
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
  const live = draft && (rows?.find(r => r.id === draft.row.id) ?? draft.row)
  const draftPhotos = live ? truckPhotos(live) : []
  const cargo = live ? cargoPhotos(live) : []
  const docs = live?.excel_files ?? []
  // Waiting splits by customs: released ones can be taken now, the rest are still at the border.
  const waiting = all.filter(r => autoStage(r) === 'waiting')
  const ready = waiting.filter(r => r.release_date), held = waiting.filter(r => !r.release_date)
  const readyDays = maxDays(ready.map(r => r.release_date)), heldDays = maxDays(held.map(r => r.customs_date || r.arrival_date))
  // Quick look: who left last (a date has no time, so the same day goes by the last edit) and who has waited for a truck longest.
  const left = all.filter(r => autoStage(r) === 'truck').sort((a, b) => b.truck_date!.localeCompare(a.truck_date!) || b.updated_at.localeCompare(a.updated_at))
  const longest = [...ready].sort((a, b) => a.release_date!.localeCompare(b.release_date!))
  const quick = [
    { title: 'Недавно отправленные', Icon: Truck, key: 'truck' as const, items: left, empty: 'В пути никого нет' },
    { title: 'Ждут машину', Icon: Hourglass, key: 'waiting' as const, items: longest, empty: 'Все выпущенные уехали' },
  ]
  const roadDays = maxDays(left.map(r => r.truck_date))
  const month = all.filter(r => autoStage(r) === 'delivered' && r.delivery_date?.startsWith(today().slice(0, 7))).length
  const count = (st: AutoStage) => all.filter(r => autoStage(r) === st).length

  return (
    <div className="space-y-5 pb-6">
      <PageHeader title="Авто" subtitle="Доставка машиной от границы до клиента" />

      {rows && (
        <div className="grid grid-cols-2 gap-2 md:gap-3 lg:grid-cols-4">
          <StatCard icon={PackageCheck} label="Выпущены" value={withDays(ready.length, readyDays)} onClick={() => setStage('waiting')} />
          <StatCard icon={Hourglass} label="Не выпущены" value={withDays(held.length, heldDays)} onClick={() => setStage('waiting')} />
          <StatCard icon={Truck} label="В пути" value={withDays(count('truck'), roadDays)} onClick={() => setStage('truck')} />
          <StatCard icon={CheckCircle2} label="Доставлено" value={<>{month}<span className={small}>за месяц</span></>} onClick={() => setStage('delivered')} />
        </div>
      )}

      {rows && !q && (
        <div className="grid gap-3 lg:grid-cols-2">
          {quick.map(({ title, Icon, key, items, empty }) => (
            <section key={key} className="flex min-w-0 flex-col rounded-2xl bg-slate-100 p-2">
              <div className="flex h-9 items-center gap-2 px-2">
                <Icon className="size-4 shrink-0 text-slate-500" aria-hidden="true" />
                <h2 className="font-heading text-[14px] font-semibold text-slate-900">{title}</h2>
                {items.length > 3 && <button type="button" onClick={() => setStage(key)} className="ml-auto h-7 rounded-md px-2 text-[12px] font-medium text-slate-600 hover:bg-slate-200/70 hover:text-slate-900">Все {items.length}</button>}
              </div>
              {items.length === 0 ? <p className="flex flex-1 items-center justify-center py-6 text-[13px] text-slate-500">{empty}</p> : (
                <div className="mt-1 space-y-1.5">
                  {items.slice(0, 3).map(r => {
                    const { tone, text, photos, plate } = view(r), days = r.release_date ? daysSince(r.release_date) : 0
                    return (
                      <button key={r.id} type="button" onClick={() => open(r)} className="flex w-full items-center gap-3 rounded-xl bg-white p-2 pr-3 text-left shadow-sm transition-shadow hover:shadow-md">
                        <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100 text-slate-400">
                          {/* eslint-disable-next-line @next/next/no-img-element -- files from storage, any size */}
                          {photos.length ? <img src={photos[0]} alt="" loading="lazy" className="size-full object-cover" /> : <Truck className="size-4" aria-hidden="true" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-semibold tabular-nums text-slate-900">{r.container_number || 'Без номера'}{key === 'truck' && plate && <span className="max-sm:hidden font-medium text-slate-500"> · {plate}</span>}</span>
                          <span className="block truncate text-[12px] text-slate-500">{r.client?.name || 'Без клиента'} → {r.destination_city || '—'}</span>
                        </span>
                        {key === 'truck' ? <Chip tone={tone}>{text}</Chip> : <Chip tone="amber">{days > 0 ? `Ждёт ${days} дн.` : 'С сегодня'}</Chip>}
                      </button>
                    )
                  })}
                </div>
              )}
            </section>
          ))}
        </div>
      )}

      <FilterBar>
        <FilterTabs label="Этап" value={stage} onChange={setStage} options={[...ORDER.map(key => ({ key, label: AUTO_STAGES.find(s => s.key === key)!.label, count: count(key) })), { key: 'all' as const, label: 'Все', count: all.length }]} />
        <SearchInput value={search} onChange={setSearch} placeholder="Контейнер, клиент, машина" />
      </FilterBar>

      {rows === null ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{[...Array(6)].map((_, i) => <div key={i} className="skeleton h-[100px] w-full rounded-2xl" />)}</div>
      ) : visible.length === 0 ? (
        <p className="rounded-2xl border border-slate-200/70 bg-white px-6 py-14 text-center text-[14px] font-medium text-slate-500">{q ? 'Ничего не найдено' : all.length ? 'На этом этапе ничего нет' : 'На границе сейчас нет контейнеров'}</p>
      ) : (<>
        <div className="hidden rounded-2xl bg-slate-100 p-2 pt-0 lg:block">
          <table className="w-full table-fixed text-[13px]">
            <colgroup><col className="w-[200px]" /><col /><col /><col /><col className="w-[150px]" /></colgroup>
            <thead>
              <tr className="text-left text-[12px] text-slate-500">
                <th className="px-4 py-2.5 font-medium">Контейнер</th>
                <th className="px-3 py-2.5 font-medium">Клиент</th>
                <th className="px-3 py-2.5 font-medium">Маршрут</th>
                <th className="px-3 py-2.5 font-medium">Машина</th>
                <th className="px-3 py-2.5 font-medium">Статус</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 [&_td]:bg-white [&_tr:first-child>td:first-child]:rounded-tl-xl [&_tr:first-child>td:last-child]:rounded-tr-xl [&_tr:last-child>td:first-child]:rounded-bl-xl [&_tr:last-child>td:last-child]:rounded-br-xl">
              {visible.map(r => {
                const { tone, text, date, photos, phone, plate } = view(r)
                return (
                  <tr key={r.id} onClick={() => open(r)} className="cursor-pointer hover:[&>td]:bg-slate-50!">
                    <td className="px-4 py-2">
                      <div className="flex items-center gap-2.5">
                        {photos.length ? (
                          <button type="button" onClick={e => { e.stopPropagation(); setViewer({ urls: photos, index: 0 }) }} aria-label={`Посмотреть фото: ${photos.length}`} title={`Фото: ${photos.length}`} className="size-9 shrink-0 overflow-hidden rounded-lg bg-slate-100">
                            {/* eslint-disable-next-line @next/next/no-img-element -- files from storage, any size */}
                            <img src={photos[0]} alt="" loading="lazy" className="size-full object-cover" />
                          </button>
                        ) : (
                          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-400"><Truck className="size-4" aria-hidden="true" /></div>
                        )}
                        <div className="min-w-0">
                          <button type="button" onClick={e => { e.stopPropagation(); open(r) }} className="block max-w-full whitespace-nowrap text-left font-semibold tabular-nums text-slate-900">{r.container_number || 'Без номера'}</button>
                          <p className="truncate text-[11.5px] tabular-nums text-slate-500">{[r.container_size && `${r.container_size} фут`, r.gross_kg && `${Number(r.gross_kg).toLocaleString('ru-RU')} кг`].filter(Boolean).join(' · ')}</p>
                        </div>
                      </div>
                    </td>
                    <td className="truncate px-3 py-2 font-medium text-slate-800" title={r.client?.name}>{r.client?.name || 'Без клиента'}</td>
                    <td className="px-3 py-2">
                      <p className="truncate text-slate-800">{r.destination_city || '—'}</p>
                      <p className="truncate text-[11.5px] text-slate-500">граница: {r.destination_station || '—'}</p>
                    </td>
                    <td className="px-3 py-2">
                      {plate || r.truck_driver ? (
                        <div className="flex items-center gap-2">
                          <div className="min-w-0 flex-1">
                            {plate && <p className="truncate font-medium text-slate-900">{plate}</p>}
                            {r.truck_driver && <p className="truncate text-[11.5px] text-slate-500" title={r.truck_driver}>{r.truck_driver}</p>}
                          </div>
                          {phone && <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} onClick={e => e.stopPropagation()} aria-label={`Позвонить водителю ${phone}`} title="Позвонить водителю" className="flex size-8 shrink-0 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100"><Phone className="size-4" /></a>}
                        </div>
                      ) : <span className="text-slate-400">—</span>}
                    </td>
                    <td className="px-3 py-2"><Chip tone={tone}>{text}{date && ` ${fmtDate(date).slice(0, 5)}`}</Chip></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <ul className="grid gap-3 sm:grid-cols-2 lg:hidden">
          {visible.map(r => {
            const { tone, text, date, photos, phone, truck } = view(r)
            return (
              // The whole card opens the window: the container button's ::after covers it; the photo and the call sit on top.
              <li key={r.id} className="relative flex min-w-0 gap-3.5 rounded-2xl bg-slate-100 p-3.5 transition-colors focus-within:ring-2 focus-within:ring-indigo-500/30 hover:bg-slate-200/70">
                {photos.length ? (
                  <button type="button" onClick={() => setViewer({ urls: photos, index: 0 })} aria-label={`Посмотреть фото: ${photos.length}`} className="relative z-10 size-16 shrink-0 overflow-hidden rounded-xl bg-white">
                    {/* eslint-disable-next-line @next/next/no-img-element -- files from storage, any size */}
                    <img src={photos[0]} alt="" loading="lazy" className="size-full object-cover" />
                    {photos.length > 1 && <span className="absolute bottom-1 right-1 rounded-md bg-slate-900/70 px-1.5 text-[11px] font-medium leading-[18px] tabular-nums text-white">{photos.length}</span>}
                  </button>
                ) : (
                  <div className="flex size-16 shrink-0 items-center justify-center rounded-xl bg-white text-slate-400"><Truck className="size-6" strokeWidth={1.75} aria-hidden="true" /></div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                    <button type="button" onClick={() => open(r)} className="shrink-0 text-left font-heading text-[15px] font-bold leading-5 tabular-nums text-slate-900 outline-none after:absolute after:inset-0 after:rounded-2xl">{r.container_number || 'Без номера'}</button>
                    <Chip tone={tone} className="bg-white">{text}{date && ` ${fmtDate(date).slice(0, 5)}`}</Chip>
                  </div>
                  <p className="mt-1 flex items-center gap-1.5 text-[13px] font-medium leading-[18px] text-slate-700"><User className={ic} aria-hidden="true" /><span className="truncate">{r.client?.name || 'Без клиента'}</span></p>
                  <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[13px] leading-[18px] text-slate-500">
                    <MapPin className={ic} aria-hidden="true" /><span className="truncate">{r.destination_station || '—'}</span><ArrowRight className="size-3.5 shrink-0" aria-hidden="true" /><span className="truncate">{r.destination_city || '—'}</span>
                  </p>
                  {(r.container_size || r.gross_kg) && (
                    <p className="mt-0.5 flex flex-wrap gap-x-3 text-[13px] leading-[18px] tabular-nums text-slate-500">
                      {r.container_size && <span className="flex items-center gap-1.5"><Container className={ic} aria-hidden="true" />{r.container_size} фут</span>}
                      {gross(r) && <span className="flex items-center gap-1.5"><Weight className={ic} aria-hidden="true" />{gross(r)}</span>}
                    </p>
                  )}
                  {truck && (
                    <div className="mt-2 flex items-center gap-2 rounded-lg bg-white py-1 pl-2.5 pr-1">
                      <Truck className="size-4 shrink-0 text-slate-500" aria-hidden="true" />
                      <p className="min-w-0 flex-1 truncate py-1 text-[13px] font-medium text-slate-900">{truck}</p>
                      {phone && <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} aria-label={`Позвонить водителю ${phone}`} title="Позвонить водителю" className="relative z-10 flex size-9 shrink-0 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100"><Phone className="size-4" /></a>}
                    </div>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      </>)}

      {draft && (
        <div data-overlay className="fixed inset-0 z-[100] flex items-end justify-center md:items-center md:p-4" onClick={() => !saving && setDraft(null)}>
          <div className="absolute inset-0 bg-black/30 backdrop-blur-sm animate-in fade-in duration-150" />
          <form onSubmit={submit} onClick={e => e.stopPropagation()}
            className="relative mx-3 mb-3 flex max-h-[92vh] w-full flex-col overflow-hidden rounded-[24px] bg-white pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_12px_40px_-4px_rgba(15,23,42,0.25)] animate-in slide-in-from-bottom duration-200 md:mx-0 md:mb-0 md:max-w-[560px] md:pb-3">
            <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-3">
              <div className="min-w-0 flex-1">
                <p className="whitespace-nowrap font-heading text-[15px] font-bold text-slate-900">Авто · {draft.row.container_number || 'Без номера'}</p>
                <p className="flex min-w-0 items-center gap-1 truncate text-[12px] text-slate-500">
                  {draft.row.client?.name || 'Без клиента'} · {draft.row.destination_station || '—'}<ArrowRight className="size-3 shrink-0" aria-hidden="true" />{draft.row.destination_city || '—'}
                </p>
                {(gross(draft.row) || draft.row.container_size) && <p className="mt-1 flex gap-1.5">{gross(draft.row) && <Chip>{gross(draft.row)}</Chip>}{draft.row.container_size && <Chip>{draft.row.container_size} фут</Chip>}</p>}
              </div>
              <button type="button" onClick={() => { openShipment(draft.row.id); setDraft(null) }} title="Открыть перевозку" aria-label="Открыть перевозку" className="flex size-8 shrink-0 items-center justify-center rounded-full hover:bg-slate-100"><ExternalLink className="size-4 text-slate-500" /></button>
              <button type="button" onClick={() => setDraft(null)} aria-label="Закрыть" className="flex size-8 shrink-0 items-center justify-center rounded-full hover:bg-slate-100"><X className="size-4 text-slate-500" /></button>
            </div>
            <div role="tablist" className="flex gap-6 border-b border-slate-100 px-5">
              {([['truck', 'Машина', Truck], ['docs', `Документы${docs.length ? ` ${docs.length}` : ''}`, FileText]] as const).map(([key, name, Icon]) => (
                <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
                  className={cn('-mb-px flex h-10 items-center gap-1.5 border-b-2 text-[13px] font-medium', tab === key ? 'border-slate-900 text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-700')}>
                  <Icon className="size-3.5" aria-hidden="true" /> {name}
                </button>
              ))}
            </div>
            {tab === 'docs' && (
              <div role="tabpanel" className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
                {docs.length === 0 ? <p className="py-8 text-center text-[13px] text-slate-500">Документов пока нет</p> : (
                  <ul className="space-y-2">
                    {docs.map((u, i) => (
                      <li key={u} className="flex items-center rounded-xl bg-slate-100 hover:bg-slate-200/70">
                        <a href={u} target="_blank" rel="noopener noreferrer" className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 px-3 text-[13px] font-medium text-slate-900">
                          <FileText className="size-4 shrink-0 text-slate-500" aria-hidden="true" /><span className="truncate">{docLabels(docs)[i]}</span>
                        </a>
                        <span className="shrink-0 pr-3 text-[11px] uppercase text-slate-500">{u.match(/\.(\w{2,4})(?:$|\?)/)?.[1]}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {cargo.length > 0 && (
                  <div className="border-t border-slate-100 pt-4">
                    <span className={label}>Фото груза</span>
                    <div className="flex flex-wrap gap-2">
                      {cargo.map((u, i) => (
                        <button key={u} type="button" onClick={() => setViewer({ urls: cargo, index: i })} aria-label={`Фото груза ${i + 1}`} className="size-20 overflow-hidden rounded-xl bg-slate-100">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={u} alt="" loading="lazy" className="size-full object-cover" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {canEdit && (
                  <div className="flex gap-2 border-t border-slate-100 pt-4">
                    <select aria-label="Тип документа" value={docType} onChange={e => setDocType(e.target.value)} className={cn(inp, 'min-w-0 flex-1')}>
                      {DOC_TYPES.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
                    </select>
                    <label className={cn('flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-[13px] font-medium text-white focus-within:ring-2 focus-within:ring-indigo-500/50 hover:bg-slate-800', uploading && 'pointer-events-none opacity-50')}>
                      <Upload className="size-4" aria-hidden="true" /> {uploading ? 'Загрузка…' : 'Загрузить'}
                      <input type="file" multiple className="sr-only" disabled={!!uploading} onChange={e => { const input = e.currentTarget; addFiles(draft.row.id, 'excel_files', input.files).finally(() => { input.value = '' }) }} />
                    </label>
                  </div>
                )}
              </div>
            )}
            <div role="tabpanel" className={cn('flex-1 space-y-4 overflow-y-auto px-5 py-4', tab !== 'truck' && 'hidden')}>
            <fieldset disabled={!canEdit} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="grid grid-cols-2 gap-3 sm:col-span-2">
                  <label><span className={label}>Голова</span><input className={cn(inp, 'w-full uppercase placeholder:normal-case')} placeholder="Номер тягача" value={draft.head} onChange={e => set({ head: e.target.value })} /></label>
                  <label><span className={label}>Прицеп</span><input className={cn(inp, 'w-full uppercase placeholder:normal-case')} placeholder="Номер прицепа" value={draft.trailer} onChange={e => set({ trailer: e.target.value })} /></label>
                </div>
                <label><span className={label}>Водитель, телефон</span><input className={cn(inp, 'w-full')} placeholder="Имя, +7…" value={draft.truck_driver} onChange={e => set({ truck_driver: e.target.value })} /></label>
                {!hasRole('manager') && <label><span className={label}>Стоимость авто, $</span><input inputMode="decimal" className={cn(inp, 'w-full')} placeholder="—" value={draft.truck_cost} onChange={e => set({ truck_cost: e.target.value })} /></label>}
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
                        {canEdit && <button type="button" onClick={async () => { if (await confirmDialog('Убрать это фото?')) editFiles(draft.row.id, 'photos', p => p.filter(x => x !== u)) }} aria-label={`Убрать фото ${i + 1}`} className="absolute right-1 top-1 flex size-6 items-center justify-center rounded-full bg-slate-900/60 text-white hover:bg-slate-900"><X className="size-3.5" /></button>}
                      </div>
                    ))}
                    {canEdit && (
                      <label className={cn('flex size-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-slate-300 text-[11px] font-medium text-slate-500 focus-within:ring-2 focus-within:ring-indigo-500/30 hover:bg-slate-50', uploading && 'pointer-events-none opacity-50')}>
                        <Camera className="size-5" aria-hidden="true" /> {uploading === draft.row.id ? 'Загрузка…' : 'Добавить'}
                        <input type="file" accept="image/*" multiple className="sr-only" disabled={!!uploading} onChange={e => { const input = e.currentTarget; addFiles(draft.row.id, 'photos', input.files).finally(() => { input.value = '' }) }} />
                      </label>
                    )}
                  </div>
                </div>
              )}
            </div>
            {canEdit && tab === 'truck' && (
              <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-5 pt-3">
                <button type="button" onClick={() => setDraft(null)} className="h-9 rounded-lg border border-slate-200 bg-white px-4 text-[13px] font-medium text-slate-700 hover:bg-slate-50 max-md:flex-1">Отмена</button>
                <button type="submit" disabled={saving || uploading !== null} className="flex h-9 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 text-[13px] font-medium text-white hover:bg-slate-800 disabled:opacity-50 max-md:flex-1">
                  <Save className="size-3.5" /> {uploading ? 'Файл загружается…' : saving ? 'Сохраняем…' : 'Сохранить'}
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
