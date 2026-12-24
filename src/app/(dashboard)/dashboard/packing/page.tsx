'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useState } from 'react'
import { ClipboardList, Clock, Check, FileText, Plus, Copy, Container, Send, X, Upload, ScanLine, Trash2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { PageHeader, PageAction } from '@/components/page-header'
import { FilterBar, FilterTabs, SearchInput } from '@/components/filter-bar'
import { Chip } from '@/components/chip'
import { SearchableSelect } from '@/components/searchable-select'
import { PhotoViewer } from '@/components/photo-viewer'
import { shrinkImage } from '@/lib/shrink-image'
import { useShipmentModal } from '@/lib/shipment-modal'
import { useProfile } from '@/lib/useProfile'
import { loadingLink } from '@/lib/loading-link'
import { MAX_FILE_MB } from '@/lib/loading-sheet'
import { lateDays, packingNeeds, type ListState, type PackingShip } from '@/lib/packing-status'
import { cn, fmtDate } from '@/lib/utils'

type Ship = PackingShip & {
  id: string; container_number: string | null; container_size: number | null; origin: string | null; destination_city: string | null
  weight_tons: number | null; departure_date: string | null; cargo_description: string | null; client: { name: string } | null
  declarant_request_at: string | null; declaration_at: string | null; release_date: string | null
}
type Link = { shipment_id: string; submitted_at: string | null; expires_at: string }
type Row = Ship & { list: ListState; invoice: boolean; done: boolean; late: number; step: Step }
type Step = 'list' | 'invoice' | 'decl' | 'done' // every container is in exactly one: the client's packing list, then our invoice, then the declarant's declaration

const COLS = 'id, container_number, container_size, origin, destination_city, weight_tons, departure_date, cargo_description, packing_list, packing_at, invoice_at, excel_files, declarant_request_at, declaration_at, release_date, client:clients(name)'
const shipName = (s: { container_number: string | null; client: { name: string } | null }) => [s.container_number || 'без номера', s.client?.name].filter(Boolean).join(' · ')

// Containers not delivered yet that are weighed or already have the packing list or the invoice, and what is still owed for each.
// ponytail: up to 1000 such containers in one request; page it if there are ever more
async function load(): Promise<Row[]> {
  const db = createClient()
  const { data } = await db.from('shipments').select(COLS).eq('kind', 'shipment').is('delivery_date', null)
    .or('weight_tons.gt.0,packing_list.not.is.null,packing_at.not.is.null,invoice_at.not.is.null,declarant_request_at.not.is.null') // the last: the client sent files without rows
    .order('departure_date', { ascending: false, nullsFirst: true }).order('created_at', { ascending: false }).limit(1000)
  const ships = (data as unknown as Ship[] | null) ?? []
  if (!ships.length) return []
  const { data: links } = await db.from('loading_links').select('shipment_id, submitted_at, expires_at').in('shipment_id', ships.map(s => s.id))
  const byShip = Map.groupBy((links as Link[] | null) ?? [], l => l.shipment_id)
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Almaty' })
  // Late ones first, the longest overdue on top.
  // With the invoice in, the container stays in sight while the declarant's card is open (closed by the declaration or the release).
  const step = (s: Ship, n: ReturnType<typeof packingNeeds>): Step => !n.done ? (n.list !== 'have' ? 'list' : 'invoice') : s.declarant_request_at && !s.declaration_at && !s.release_date ? 'decl' : 'done'
  return ships.map(s => { const n = packingNeeds(s, byShip.get(s.id) ?? []); return { ...s, ...n, step: step(s, n), late: lateDays(s.departure_date, n.done, today) } })
    .filter(r => Number(r.weight_tons) > 0 || r.list === 'have' || r.invoice)
    .sort((a, b) => b.late - a.late)
}

const STEPS: { key: Step; label: string; hint: string; empty: string }[] = [
  { key: 'list', label: 'Нужен лист', hint: 'Клиент ещё не прислал упаковочный лист. Отправьте ему ссылку или загрузите лист сами.', empty: 'Упаковочные листы есть по всем контейнерам' },
  { key: 'invoice', label: 'Нужен инвойс', hint: 'Упаковочный лист уже есть. Осталось подготовить и загрузить инвойс.', empty: 'Таких контейнеров нет' },
  { key: 'decl', label: 'Ждут декларацию', hint: 'Инвойс загружен, декларации ещё нет. Готовую декларацию прикрепляют в разделе «Таможня».', empty: 'Таких контейнеров нет' },
  { key: 'done', label: 'Всё готово', hint: 'Инвойс загружен. Делать ничего не нужно.', empty: 'Пока ни по одному контейнеру не собрано' },
]

// «Списки»: one tab per step, every row says what is missing and has the button for it.
export default function PackingPage() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [tab, setTab] = useState<Step>('list')
  const [search, setSearch] = useState('')
  const [asking, setAsking] = useState<string | null>(null) // '' = pick a shipment, id = that shipment
  const [uploading, setUploading] = useState<{ id: string; kind: 'list' | 'invoice' } | null>(null) // id '' = pick a shipment
  const { openShipment, selectedId } = useShipmentModal()
  const { hasRole } = useProfile()
  const canAsk = hasRole('admin', 'manager')
  const canUpload = hasRole('admin', 'manager', 'declarant') // the server route lets the declarant upload too

  useEffect(() => { load().then(setRows) }, [selectedId]) // selectedId: papers may change in the shipment window

  const all = rows ?? []
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Almaty' })
  const q = search.trim().toLowerCase()
  const step = STEPS.find(s => s.key === tab)!
  // A search looks through all steps.
  const hasAction = !!q || tab === 'list' || tab === 'invoice' // the other two steps have nothing to press here
  const visible = all.filter(r => q ? [r.container_number, r.client?.name].some(v => v?.toLowerCase().includes(q)) : r.step === tab)

  // Quick look on top: the freshest containers of each step (not sent yet, then the last ones sent).
  const fresh = [...all].sort((a, b) => (b.departure_date ?? '9').localeCompare(a.departure_date ?? '9'))
  const quick = [
    { key: 'list' as const, title: 'Нужен упаковочный лист', Icon: ClipboardList, empty: 'Все листы есть' },
    { key: 'invoice' as const, title: 'Нужен инвойс', Icon: FileText, empty: 'Все инвойсы есть' },
  ]

  // When the container left and how long the papers are overdue.
  const sentChip = (s: Row, bg?: string) => !s.departure_date ? <Chip className={bg}>Ещё не отправлен</Chip>
      : s.done ? <Chip tone="green" className={bg}>Собрано{collected(s.departure_date, s.packing_at, s.invoice_at)}</Chip>
      : s.late > 0 ? <Chip tone="red" className={bg}>{s.late} дн. назад</Chip>
      : <Chip className={bg}>{s.departure_date === today ? 'Сегодня' : `Через ${Math.round((Date.parse(s.departure_date) - Date.parse(today)) / 86400000)} дн.`}</Chip>
  const sentOn = (s: Row, bg?: string) => <>
    {sentChip(s, bg)}
    {s.departure_date && <span className="text-[11.5px] tabular-nums text-slate-500" title="Дата отправки">{fmtDate(s.departure_date)}</span>}
  </>
  // Both papers at a glance: a green tick = in, a red cross = missing, an amber clock = the client has the link.
  const paper = (label: string, ok: boolean, wait?: boolean) => {
    const Icon = ok ? Check : wait ? Clock : X
    return <p className={cn('flex items-center gap-2 whitespace-nowrap text-[13px] font-medium', ok ? 'text-slate-500' : 'text-slate-900')}>
      <span className={cn('flex size-5 shrink-0 items-center justify-center rounded-full text-white', ok ? 'bg-emerald-500' : wait ? 'bg-amber-500' : 'bg-red-500')}><Icon className="size-3" strokeWidth={3} aria-hidden="true" /></span>
      {label}<span className="sr-only">: {ok ? 'есть' : 'нет'}</span>{wait && !ok && <span title="Ссылка у клиента" className="text-[11.5px] font-normal text-slate-500">ждём</span>}
    </p>
  }
  const missing = (s: Row) => <div className="space-y-1">{paper('Лист', s.list === 'have', s.list === 'asked')}{paper('Инвойс', s.invoice)}</div>
  // The one thing to do with this container now.
  const btn = 'flex whitespace-nowrap h-9 items-center justify-center gap-2 rounded-lg bg-white px-3 text-[13px] font-medium text-slate-800 shadow-sm hover:text-slate-900 xl:bg-slate-100 xl:shadow-none xl:hover:bg-slate-200'
  const action = (s: Row) => s.done ? null : s.step === 'list' ? <>
    {canAsk && <button type="button" onClick={() => setAsking(s.id)} className={cn(btn, 'flex-1')}><Send className="size-4 shrink-0" aria-hidden="true" />{s.list === 'asked' ? 'Напомнить' : 'Запросить лист'}</button>}
    {canUpload && <button type="button" onClick={() => setUploading({ id: s.id, kind: 'list' })} aria-label="Загрузить лист самому" title="Загрузить лист самому" className={cn(btn, !canAsk && 'flex-1')}><Upload className="size-4 shrink-0" aria-hidden="true" />{!canAsk && 'Загрузить лист'}</button>}
  </> : canUpload && <button type="button" onClick={() => setUploading({ id: s.id, kind: 'invoice' })} className={cn(btn, 'flex-1')}><Upload className="size-4 shrink-0" aria-hidden="true" />Загрузить инвойс</button>

  return (
    <div className="space-y-5 pb-6">
      <PageHeader title="Списки" subtitle="Упаковочный лист и инвойс по каждому контейнеру">
        {canUpload && <PageAction icon={Upload} variant="secondary" onClick={() => setUploading({ id: '', kind: 'list' })}>Загрузить</PageAction>}
        {canAsk && <PageAction icon={Plus} onClick={() => setAsking('')}>Запросить лист</PageAction>}
      </PageHeader>

      {rows && !q && (
        <div className="grid gap-3 lg:grid-cols-2">
          {quick.map(({ key, title, Icon, empty }) => {
            const items = fresh.filter(r => r.step === key)
            return (
              <section key={key} className="flex min-w-0 flex-col rounded-2xl bg-slate-100 p-2">
                <div className="flex h-9 items-center gap-2 px-2">
                  <Icon className="size-4 shrink-0 text-slate-500" aria-hidden="true" />
                  <h2 className="font-heading text-[14px] font-semibold text-slate-900">{title}</h2>
                  {items.length > 3 && <button type="button" onClick={() => setTab(key)} className="ml-auto h-7 rounded-md px-2 text-[12px] font-medium text-slate-600 hover:bg-slate-200/70 hover:text-slate-900">Все {items.length}</button>}
                </div>
                {items.length === 0 ? <p className="flex flex-1 items-center justify-center py-6 text-[13px] text-slate-500">{empty}</p> : (
                  <div className="mt-1 space-y-1.5">
                    {items.slice(0, 3).map(r => (
                      <button key={r.id} type="button" onClick={() => openShipment(r.id)} className="flex w-full items-center gap-3 rounded-xl bg-white p-2 pr-3 text-left shadow-sm transition-shadow hover:shadow-md">
                        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-400"><Container className="size-4" aria-hidden="true" /></span>
                        <span className="min-w-0 flex-1">
                          <span className="block whitespace-nowrap text-[13px] font-semibold tabular-nums text-slate-900">{r.container_number || 'Без номера'}</span>
                          <span className="block truncate text-[12px] text-slate-500">{r.client?.name || 'Без клиента'}{r.destination_city && ` → ${r.destination_city}`}</span>
                        </span>
                        {sentChip(r)}
                      </button>
                    ))}
                  </div>
                )}
              </section>
            )
          })}
        </div>
      )}

      <div className="space-y-3">
        <FilterBar>
          <FilterTabs label="Чего не хватает" value={tab} onChange={k => { setTab(k); setSearch('') }} options={STEPS.map(s => ({ key: s.key, label: s.label, count: all.filter(r => r.step === s.key).length }))} />
          <SearchInput value={search} onChange={setSearch} placeholder="Контейнер или клиент" className="[&_input]:border-transparent [&_input]:bg-slate-100" />
        </FilterBar>
        {!q && <p className="text-[13px] text-slate-500">{step.hint}</p>}

        {rows === null ? (
          <div className="space-y-2">{[...Array(4)].map((_, i) => <div key={i} className="skeleton h-16 w-full rounded-2xl" />)}</div>
        ) : visible.length === 0 ? (
          <div className="rounded-2xl bg-slate-100 px-6 py-14 text-center">
            <p className="text-[14px] font-medium text-slate-600">{q ? 'Ничего не найдено' : step.empty}</p>
          </div>
        ) : (<>
          <ul className="space-y-2 xl:hidden">
            {visible.map(s => (
              // The whole bar opens the shipment: the number button's ::after covers it, the papers sit on top.
              <li key={s.id} className="relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2.5 rounded-2xl bg-slate-100 p-3 transition-colors hover:bg-slate-200/70">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white text-slate-500 shadow-sm"><Container className="size-[18px]" aria-hidden="true" /></div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <button type="button" onClick={() => openShipment(s.id)} className="whitespace-nowrap text-left text-[14px] font-bold tabular-nums text-slate-900 outline-none after:absolute after:inset-0 after:rounded-2xl focus-visible:after:ring-2 focus-visible:after:ring-indigo-500/30">{s.container_number || 'Без номера'}</button>
                      {s.container_size && <span className="shrink-0 text-[12px] text-slate-500">{s.container_size} ft</span>}
                    </div>
                    <p className="truncate text-[12.5px] font-medium text-slate-800">{s.client?.name || 'Без клиента'}</p>
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1">
                  {sentOn(s, 'bg-white')}
                </div>
                <div className="relative z-10 col-span-2 flex items-center justify-between gap-3">
                  <div className="pointer-events-none min-w-0">{missing(s)}</div>
                  <div className="flex shrink-0 gap-2">{action(s)}</div>
                </div>
              </li>
            ))}
          </ul>
          <div className="hidden rounded-2xl bg-slate-100 p-2 pt-0 xl:block">
            <table className="w-full table-fixed text-[13px]">
              <colgroup><col className="w-[188px]" /><col /><col className="hidden min-[1360px]:table-column" /><col className="w-[156px]" /><col className="w-[164px]" />{hasAction ? <col className="w-[244px]" /> : null}</colgroup>
              <thead>
                <tr className="text-left text-[12px] text-slate-500">
                  <th className="px-4 py-2.5 font-medium">Контейнер</th>
                  <th className="px-3 py-2.5 font-medium">Клиент</th>
                  <th className="hidden px-3 py-2.5 font-medium min-[1360px]:table-cell">Маршрут</th>
                  <th className="px-3 py-2.5 font-medium">Отправлен</th>
                  <th className="px-3 py-2.5 font-medium">Документы</th>
                  {hasAction && <th className="px-4 py-2.5 font-medium">Что сделать</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 [&_td]:bg-white [&_tr:first-child>td:first-child]:rounded-tl-xl [&_tr:first-child>td:last-child]:rounded-tr-xl [&_tr:last-child>td:first-child]:rounded-bl-xl [&_tr:last-child>td:last-child]:rounded-br-xl">
                {visible.map(s => (
                  <tr key={s.id} onClick={() => openShipment(s.id)} className="cursor-pointer hover:[&>td]:bg-slate-50!">
                    <td className="px-4 py-2">
                      <div className="flex items-center gap-2.5">
                        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-400"><Container className="size-4" aria-hidden="true" /></div>
                        <div className="min-w-0">
                          <button type="button" onClick={e => { e.stopPropagation(); openShipment(s.id) }} className="block max-w-full whitespace-nowrap text-left font-semibold tabular-nums text-slate-900">{s.container_number || 'Без номера'}</button>
                          {s.container_size && <p className="text-[11.5px] text-slate-500">{s.container_size} фут</p>}
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <p className="truncate font-medium text-slate-800" title={s.client?.name}>{s.client?.name || 'Без клиента'}</p>
                      {s.cargo_description && <p className="truncate text-[11.5px] text-slate-500" title={s.cargo_description}>{s.cargo_description}</p>}
                    </td>
                    <td className="hidden px-3 py-2 min-[1360px]:table-cell">
                      <p className="truncate text-slate-800">{[s.origin, s.destination_city].filter(Boolean).join(' → ') || '—'}</p>
                      <p className="truncate text-[11.5px] tabular-nums text-slate-500">{s.weight_tons ? `${Math.round(Number(s.weight_tons) * 1000).toLocaleString('ru-RU')} кг` : 'Веса ещё нет'}</p>
                    </td>
                    <td className="px-3 py-2"><div className="flex flex-col items-start gap-1">{sentOn(s)}</div></td>
                    <td className="px-3 py-2">{missing(s)}</td>
                    {hasAction && <td className="px-4 py-2" onClick={e => e.stopPropagation()}><div className="flex gap-2">{action(s)}</div></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>)}
      </div>

      {uploading !== null && <UploadDialog initial={uploading.id} initialKind={uploading.kind} onClose={() => setUploading(null)} onDone={() => load().then(setRows)} />}
      {asking !== null && <AskDialog initial={asking} onClose={() => setAsking(null)} onDone={() => load().then(setRows)} />}
    </div>
  )
}

// Both papers in: how many days after export the last one came (the later of the two marks).
function collected(departure: string, packing: string | null | undefined, invoice: string | null | undefined) {
  const last = [packing, invoice].filter((d): d is string => !!d).sort().pop()
  if (!last) return ''
  return ` за ${Math.max(0, Math.round((Date.parse(last.slice(0, 10)) - Date.parse(departure)) / 86400000))} дн.` // before export counts as 0
}

// ponytail: the 500 newest shipments not yet delivered — a server search if someone needs an older one
const activeShips = () => createClient().from('shipments').select('id, container_number, client:clients(name)').eq('kind', 'shipment').is('delivery_date', null)
  .order('created_at', { ascending: false }).limit(500)
  .then(({ data }) => ((data as unknown as { id: string; container_number: string | null; client: { name: string } | null }[] | null) ?? []).map(s => ({ value: s.id, label: shipName(s) })))

type Draft = { name: string; qty: string; weight_kg: string }
const blankRow = (): Draft => ({ name: '', qty: '', weight_kg: '' })

// «Загрузить»: the manager adds the client's packing list (photo, PDF or Excel → rows by AI, checked here) or the invoice.
function UploadDialog({ initial, initialKind, onClose, onDone }: { initial: string; initialKind: 'list' | 'invoice'; onClose: () => void; onDone: () => void }) {
  const [ships, setShips] = useState<{ value: string; label: string }[]>([])
  const [id, setId] = useState(initial)
  const [kind, setKind] = useState<'list' | 'invoice'>(initialKind)
  const [listFile, setListFile] = useState<File | null>(null)
  const [invoiceFile, setInvoiceFile] = useState<File | null>(null)
  const [rows, setRows] = useState<Draft[]>([])
  const file = kind === 'list' ? listFile : invoiceFile
  const [busy, setBusy] = useState<'' | 'parse' | 'save'>('')
  const [error, setError] = useState('')
  const [notes, setNotes] = useState<string[] | null>(null) // saved: what the server says about the carrier and Telegram
  const [zoom, setZoom] = useState(false)
  // A picked photo is shown next to the rows, so they can be checked against it (click → full screen with zoom).
  const [preview, setPreview] = useState<string | null>(null)
  useEffect(() => {
    if (!file?.type.startsWith('image/')) return
    const u = URL.createObjectURL(file)
    Promise.resolve().then(() => setPreview(u))
    return () => { URL.revokeObjectURL(u); setPreview(null) }
  }, [file])
  const reset = () => { setListFile(null); setInvoiceFile(null); setRows([]); setError(''); setNotes(null) }
  useEffect(() => { activeShips().then(setShips) }, [])

  const post = (body: FormData) => fetch(`/api/shipments/${id}/packing`, { method: 'POST', body }).then(async r => ({ ok: r.ok, data: await r.json().catch(() => ({})) }))
  const pickFile = async (picked: File | undefined) => {
    setError(''); setNotes(null)
    const f = picked && await shrinkImage(picked) // a phone photo is shrunk before upload
    // The host cuts a bigger request off before our route can answer, and the save fails without a reason.
    if (f && f.size > MAX_FILE_MB * 1024 * 1024) return setError(`Файл больше ${MAX_FILE_MB} МБ — сожмите его или разделите на части`)
    if (kind === 'invoice') return setInvoiceFile(f ?? null)
    setListFile(f ?? null); setRows([])
    if (!f || !id) return
    setBusy('parse')
    const body = new FormData(); body.set('mode', 'parse'); body.set('file', f)
    const r = await post(body)
    setBusy('')
    if (!r.ok) return setError(r.data.error ?? 'Не удалось распознать — впишите строки руками')
    const items = (r.data.items ?? []) as { name: string; qty: number | null; weight_kg: number | null }[]
    setRows(items.length ? items.map(i => ({ name: i.name, qty: i.qty == null ? '' : String(i.qty), weight_kg: i.weight_kg == null ? '' : String(i.weight_kg) })) : [blankRow()])
  }
  const hasList = !!listFile || rows.some(r => r.name.trim())
  const save = async () => {
    setBusy('save'); setError('')
    const said: string[] = []
    if (hasList) {
      const body = new FormData(); body.set('mode', 'list'); body.set('items', JSON.stringify(rows))
      if (listFile) body.set('file', listFile)
      const r = await post(body)
      if (!r.ok) { setBusy(''); return setError(r.data.error ?? 'Упаковочный лист не сохранился') }
      setListFile(null); setRows([]) // saved: a retry after an invoice error must not send it twice
      said.push(...(r.data.notes ?? []))
    }
    if (invoiceFile) {
      const body = new FormData(); body.set('mode', 'invoice'); body.set('file', invoiceFile)
      const r = await post(body)
      if (!r.ok) { setBusy(''); return setError(r.data.error ?? 'Инвойс не сохранился') }
      setInvoiceFile(null)
      said.push(...(r.data.notes ?? []))
    }
    // The server sends the files to the carrier itself and says how it went: shown before the window closes.
    onDone(); setBusy('')
    if (said.length) setNotes([...new Set(said)]); else onClose()
  }
  const set = (i: number, k: keyof Draft, v: string) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)))
  const cell = 'h-9 w-full rounded-lg border border-slate-200 px-2.5 text-[13px] text-slate-900 outline-none focus:border-slate-400'
  const canSave = !!id && !busy && (hasList || !!invoiceFile)

  return (
    <div data-overlay className="fixed inset-0 z-[1200] flex items-center justify-center bg-slate-900/30 p-4" onClick={onClose}>
      <div className={cn('flex max-h-[90dvh] w-full flex-col rounded-2xl bg-white p-5 shadow-2xl', preview ? 'max-w-5xl' : 'max-w-xl')} onClick={e => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-[16px] font-bold text-slate-900">Загрузить документ</h2>
          <button type="button" onClick={onClose} aria-label="Закрыть" className="flex size-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100"><X className="size-4" /></button>
        </div>
        <div className={cn('min-h-0 flex-1', preview && 'grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]')}>
        {preview && (
          <button type="button" onClick={() => setZoom(true)} aria-label="Открыть фото листа на весь экран"
            className="relative min-h-[240px] cursor-zoom-in overflow-hidden rounded-xl bg-slate-100 ring-1 ring-slate-200">
            {/* eslint-disable-next-line @next/next/no-img-element -- a local file preview */}
            <img src={preview} alt="Фото упаковочного листа" className="absolute inset-0 size-full object-contain" />
            <span className="absolute bottom-2 right-2 rounded-md bg-slate-900/70 px-2 py-1 text-[11px] font-medium text-white">Нажмите, чтобы увеличить</span>
          </button>
        )}
        <div className="space-y-3 overflow-y-auto">
          <div>
            <p className="mb-1 text-[12px] font-medium text-slate-500">Перевозка</p>
            <SearchableSelect options={ships} value={id} onChange={v => { setId(v); reset() }} placeholder="Контейнер или клиент" autoFocus={!initial} />
          </div>
          <FilterTabs label="Что загружаем" value={kind} onChange={k => { setKind(k); setError('') }}
            options={[{ key: 'list', label: hasList ? 'Упаковочный лист ✓' : 'Упаковочный лист' }, { key: 'invoice', label: invoiceFile ? 'Инвойс ✓' : 'Инвойс' }]} />
          <label className={cn('flex cursor-pointer items-center gap-3 rounded-xl border-2 border-dashed border-slate-200 p-4 hover:border-slate-300 hover:bg-slate-50', (!id || busy) && 'pointer-events-none opacity-60')}>
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">{kind === 'list' ? <ScanLine className="size-5" /> : <FileText className="size-5" />}</div>
            <div className="min-w-0">
              <p className="truncate text-[14px] font-semibold text-slate-900">{busy === 'parse' ? 'Распознаём…' : file ? file.name : kind === 'list' ? 'Фото, PDF или Excel списка' : 'Файл инвойса'}</p>
              <p className="text-[12px] text-slate-500">{kind === 'list' ? 'ИИ разберёт строки — проверьте и сохраните. Файл уйдёт в документы и перевозчику' : 'PDF, Excel или фото — уйдёт в документы и перевозчику'}</p>
            </div>
            <input type="file" accept={kind === 'list' ? 'image/*,application/pdf,.xlsx' : 'image/*,.pdf,.xls,.xlsx,.doc,.docx'} className="hidden"
              onChange={e => { pickFile(e.target.files?.[0]); e.target.value = '' }} />
          </label>
          {kind === 'list' && (rows.length > 0 || file) && busy !== 'parse' && (
            <div className="space-y-1.5">
              <div className="grid grid-cols-[28px_1fr_80px_90px_36px] gap-1.5 px-0.5 text-[12px] font-medium text-slate-500"><span>№</span><span>Наименование</span><span>Кол-во</span><span>Вес, кг</span><span /></div>
              {rows.map((r, i) => (
                <div key={i} className="grid grid-cols-[28px_1fr_80px_90px_36px] items-center gap-1.5">
                  <span className="text-right text-[12px] tabular-nums text-slate-500">{i + 1}</span>
                  <input className={cell} value={r.name} onChange={e => set(i, 'name', e.target.value)} aria-label={`Строка ${i + 1}: наименование`} />
                  <input className={cell} inputMode="decimal" value={r.qty} onChange={e => set(i, 'qty', e.target.value)} aria-label={`Строка ${i + 1}: количество`} />
                  <input className={cell} inputMode="decimal" value={r.weight_kg} onChange={e => set(i, 'weight_kg', e.target.value)} aria-label={`Строка ${i + 1}: вес`} />
                  <button type="button" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label={`Удалить строку ${i + 1}`}
                    className="flex size-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100"><Trash2 className="size-4" /></button>
                </div>
              ))}
              <button type="button" onClick={() => setRows([...rows, blankRow()])} className="flex h-9 items-center gap-1.5 rounded-lg px-2 text-[13px] font-medium text-slate-600 hover:bg-slate-100"><Plus className="size-4" />Строка</button>
            </div>
          )}
          {error && <p role="alert" className="text-[13px] text-red-600">{error}</p>}
          {notes && <div role="status" className="space-y-1 rounded-xl bg-slate-100 p-3 text-[13px] text-slate-700"><p className="font-medium text-slate-900">Сохранено</p>{notes.map(n => <p key={n}>{n}</p>)}</div>}
        </div>
        </div>
        {zoom && preview && <PhotoViewer urls={[preview]} index={0} onClose={() => setZoom(false)} />}
        <div className="mt-4 flex justify-end gap-2">
          {notes ? <button type="button" onClick={onClose} className="h-9 rounded-lg bg-slate-900 px-4 text-[13px] font-medium text-white hover:bg-slate-800">Готово</button> : <>
          <button type="button" onClick={onClose} className="h-9 rounded-lg border border-slate-200 px-3 text-[13px] font-medium text-slate-700 hover:bg-slate-50">Отмена</button>
          <button type="button" onClick={save} disabled={!canSave} className="h-9 rounded-lg bg-slate-900 px-4 text-[13px] font-medium text-white hover:bg-slate-800 disabled:opacity-40">
            {busy === 'save' ? 'Сохраняем…' : hasList && invoiceFile ? 'Сохранить лист и инвойс' : 'Сохранить'}
          </button></>}
        </div>
      </div>
    </div>
  )
}

// «Запросить лист»: the shipment's link for the client (copy it, or send it to the client's WhatsApp).
function AskDialog({ initial, onClose, onDone }: { initial: string; onClose: () => void; onDone: () => void }) {
  const [ships, setShips] = useState<{ value: string; label: string }[]>([])
  const [id, setId] = useState('')
  const [url, setUrl] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [sent, setSent] = useState<'idle' | 'busy' | 'sent'>('idle')

  const pick = async (shipmentId: string) => {
    setId(shipmentId); setUrl(null); setSent('idle')
    if (!shipmentId) return
    const res = await loadingLink(shipmentId)
    if ('error' in res) return alert('Не удалось создать ссылку: ' + res.error)
    setUrl(res.url); onDone()
  }
  useEffect(() => {
    activeShips().then(setShips)
    if (initial) Promise.resolve().then(() => pick(initial))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for the shipment the dialog was opened with
  }, [])

  const copy = async () => { await navigator.clipboard.writeText(url!); setCopied(true); setTimeout(() => setCopied(false), 1500) }
  const send = async () => {
    setSent('busy')
    const res = await fetch('/api/crm/packing-list', { method: 'POST', body: JSON.stringify({ shipmentId: id }) })
    if (!res.ok) { setSent('idle'); return alert('Не отправлено: ' + await res.text()) }
    setSent('sent')
  }

  return (
    <div data-overlay className="fixed inset-0 z-[1200] flex items-center justify-center bg-slate-900/30 p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-[16px] font-bold text-slate-900">Запросить упаковочный лист</h2>
          <button type="button" onClick={onClose} aria-label="Закрыть" className="flex size-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100"><X className="size-4" /></button>
        </div>
        <p className="mb-1 text-[12px] font-medium text-slate-500">Перевозка</p>
        <SearchableSelect options={ships} value={id} onChange={pick} placeholder="Контейнер или клиент" autoFocus={!initial} />
        {url && (
          <>
            <p className="mt-4 text-[13px] text-slate-600">Ссылка для клиента: он впишет список груза или распознает его по фото и приложит документы. Действует 14 дней.</p>
            <input readOnly value={url} onFocus={e => e.target.select()} className="mt-2 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 font-mono text-[11px] text-slate-700" />
            <div className="mt-2 flex gap-2">
              <button type="button" onClick={copy} className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-slate-900 text-[13px] font-medium text-white hover:bg-slate-800">
                {copied ? <><Check className="size-4" />Скопировано</> : <><Copy className="size-4" />Копировать</>}
              </button>
              <button type="button" onClick={send} disabled={sent !== 'idle'} className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 text-[13px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60">
                {sent === 'sent' ? <><Check className="size-4" />Отправлено</> : sent === 'busy' ? 'Отправляем…' : 'В WhatsApp клиенту'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
