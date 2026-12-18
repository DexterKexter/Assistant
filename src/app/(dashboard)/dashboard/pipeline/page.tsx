'use client'

import { confirmDialog } from '@/components/confirm-dialog'
import { createElement, useEffect, useState } from 'react'
import Link from 'next/link'
import { ClipboardList, Package, Anchor, Ship, Flag, Stamp, ArrowRight, Warehouse, Truck, Building2, MapPin, CalendarDays, Clock, Container, Flame, TriangleAlert, BellRing, Hourglass, CircleCheck, SlidersHorizontal } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { cn, fmtDate } from '@/lib/utils'
import { Place } from '@/components/place'
import { CargoRequestDialog } from '@/components/cargo-request-dialog'
import { useShipmentModal } from '@/lib/shipment-modal'
import { CARGO_REQUEST_SELECT, type CargoRequest } from '@/lib/cargo-requests'
import { loadingDue, loadingProgress, movePatch, STAGES, type Stage } from '@/lib/pipeline-stage'
import { PageHeader } from '@/components/page-header'
import { PipelineTabs } from '@/components/pipeline-tabs'
import { SearchInput } from '@/components/filter-bar'
import { SearchableSelect } from '@/components/searchable-select'
import { Chip } from '@/components/chip'

// The board has no data of its own: every card is a cargo request or a shipment,
// and its column is derived from that record. Dragging a shipment card just edits its dates.
type Card = { id: string; stage?: Stage; note?: string; href: string; title: string; from: string; to: string; size?: string; mono?: string; kind?: string; line?: string; chip?: Fact; total?: number; due?: { date: string; days: number; text: string; tone: 'late' | 'soon' | 'warn' | 'ok' | 'plain' } }
// icon, what it means (tooltip), value
type Fact = [typeof Ship, string, string | null | undefined]
type Column = { key: string; title: string; hint?: string; icon: typeof Ship; cards: Card[]; total: number; more?: string }

// ponytail: every card in the column (the API returns up to 1000 rows); paginate if a column ever gets that big.
const LIMIT = 1000
const DELIVERED_DAYS = 14
// Days a card may stay in the column before its strip turns red; set by the owner.
const MAX_DAYS: Partial<Record<Stage, number>> = { export: 25, transit: 10, border: 3, customs: 5 }
const DAY = 86400000

// The later it is, the louder the icon.
const dueIcon = (d: number) => (d <= -3 ? Flame : d < 0 ? TriangleAlert : d === 0 ? BellRing : d <= 3 ? Hourglass : CircleCheck)
const days = (d: string | null, now: number) => (d ? Math.floor((now - new Date(d).getTime()) / DAY) : 0)

export default function PipelinePage() {
  const [columns, setColumns] = useState<Column[] | null>(null)
  const [error, setError] = useState('')
  const [now] = useState(() => Date.now())
  const [tick, setTick] = useState(0)
  const [drag, setDrag] = useState<Card | null>(null)
  const [over, setOver] = useState('')
  const [request, setRequest] = useState<CargoRequest | null>(null)
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('') // query, 300 ms later
  const [from, setFrom] = useState('')
  const [via, setVia] = useState('')
  const [to, setTo] = useState('')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const activeFilters = [from, via, to].filter(Boolean).length
  const [points, setPoints] = useState<{ from: string[]; via: string[]; to: string[] }>({ from: [], via: [], to: [] })
  const { openShipment, selectedId } = useShipmentModal()
  // The Telegram bot changes request statuses behind the page's back: re-read every 30 s while the tab is visible.
  // ponytail: polling; switch to Supabase Realtime if 30 s is too slow.
  useEffect(() => {
    const id = setInterval(() => { if (!document.hidden) setTick(t => t + 1) }, 30_000)
    return () => clearInterval(id)
  }, [])

  // Cards open in a modal instead of leaving the board.
  async function openCard(e: React.MouseEvent, card: Card) {
    if (e.metaKey || e.ctrlKey) return // new tab still works
    e.preventDefault()
    if (card.stage) return openShipment(card.id)
    const { data } = await createClient().from('cargo_requests').select(CARGO_REQUEST_SELECT).eq('id', card.id).single()
    if (data) setRequest(data as CargoRequest)
    else setError('Не удалось открыть заявку.')
  }

  // Route points for the filters come from Справочники, same categories as the shipment form.
  useEffect(() => {
    createClient().from('reference_items').select('category, name').in('category', ['city', 'port', 'via', 'station']).order('name').then(({ data }) => {
      const by = (...cats: string[]) => [...new Set((data ?? []).filter(r => cats.includes(r.category)).map(r => r.name as string))]
      setPoints({ from: by('city'), via: by('port', 'via'), to: by('city', 'station') })
    })
  }, [])
  useEffect(() => {
    const t = setTimeout(() => setSearch(query.trim()), 300)
    return () => clearTimeout(t)
  }, [query])

  useEffect(() => {
    let stale = false
    const supabase = createClient()
    // Filtered in the database: columns show only LIMIT cards, the counters must still be right.
    const like = search.replace(/[,()*%\\"]/g, ' ').trim()
    const eq = (v: string) => `"${v.replace(/"/g, '')}"`
    // ponytail: loose builder type, the full Supabase generics blow up tsc here
    type Q = { eq: (c: string, v: string) => Q; or: (f: string) => Q }
    const filter = <B,>(builder: B, f: { origin: string; via: string[]; to: string[]; text: string[] }, extra?: string): B => {
      let b = builder as unknown as Q
      if (from) b = b.eq(f.origin, from)
      if (via) b = b.or(f.via.map(c => `${c}.eq.${eq(via)}`).join(','))
      if (to) b = b.or(f.to.map(c => `${c}.eq.${eq(to)}`).join(','))
      if (like) b = b.or([...f.text.map(c => `${c}.ilike.%${like}%`), ...(extra ? [extra] : [])].join(','))
      return b as unknown as B
    }
    const shipFields = { origin: 'origin', via: ['port', 'via'], to: ['destination_city', 'destination_station'], text: ['container_number', 'sender_name', 'origin', 'port', 'via', 'destination_station', 'destination_city'] }
    const reqFields = { origin: 'origin', via: ['port', 'transit'], to: ['destination', 'station'], text: ['client_name', 'container_number', 'origin', 'port', 'transit', 'station', 'destination'] }

    ;(async () => {
    // Client names live in another table: find the ids first.
    const clientIds = like ? ((await supabase.from('clients').select('id').ilike('name', `%${like}%`).limit(200)).data ?? []).map(c => c.id) : []
    const byClient = clientIds.length ? `client_id.in.(${clientIds.join(',')})` : undefined
    const open = () => filter(supabase.from('shipments')
      .select('id, container_number, container_size, container_type, sender_name, carrier:carriers(name), recipient:recipients(name), origin, port, via, destination_city, destination_station, tracking_status, loading_date, export_date, departure_date, via_date, arrival_date, customs_date, release_date, truck_date, truck_number, delivery_date, created_at, client:clients(name, is_russia)', { count: 'exact' }), shipFields, byClient)
    const today = new Date(now).toLocaleDateString('sv-SE')
    // Customs-only jobs have their own page («Таможня»).
    const active = () => open().eq('kind', 'shipment').is('delivery_date', null).eq('is_completed', false)
    // Not yet at the KZ border: no later date at all. A skipped step never keeps a card behind — the furthest date wins (stageOf).
    const beforeBorder = () => active().is('customs_date', null).is('release_date', null).is('truck_date', null).is('arrival_date', null)

    const [requests, ...ships] = await Promise.all([
      filter(supabase.from('cargo_requests').select('id, created_at, client_name, origin, destination, container_size, loading_date, supplier, container_number, carrier_message_id, carrier_accepted_at, carrier_provided_at, carrier:carriers(name), cargo_request_items(name, position)'), reqFields)
        .eq('is_demo', false).is('shipment_id', null).order('loading_date', { nullsFirst: false }).order('created_at', { ascending: false }).limit(200), // most urgent loading first
      beforeBorder().is('via_date', null).is('departure_date', null).is('export_date', null).order('loading_date', { nullsFirst: false }).order('created_at').limit(LIMIT), // longest in loading first
      // Port column: arrived at the port, or left the origin and is heading there (older shipments only have departure_date).
      beforeBorder().is('via_date', null).or('export_date.not.is.null,departure_date.not.is.null').order('export_date', { nullsFirst: false }).order('departure_date').limit(LIMIT),
      beforeBorder().not('via_date', 'is', null).order('via_date').limit(LIMIT),
      // Released without a customs entry date is past the border too: it goes to «Таможня».
      active().is('customs_date', null).is('release_date', null).is('truck_date', null).not('arrival_date', 'is', null).order('arrival_date').limit(LIMIT),
      active().is('truck_date', null).or('customs_date.not.is.null,release_date.not.is.null').order('customs_date', { nullsFirst: false }).order('release_date').limit(LIMIT),
      active().not('truck_date', 'is', null).order('truck_date').limit(LIMIT),
      // ponytail: only the last DELIVERED_DAYS of deliveries, older ones live in the shipments list
      open().eq('kind', 'shipment').gte('delivery_date', new Date(now - DELIVERED_DAYS * DAY).toLocaleDateString('sv-SE')).order('delivery_date', { ascending: false }).limit(LIMIT),
    ])
      if (stale) return
      if (requests.error || ships.some(r => r.error)) { setError('Не удалось загрузить воронку. Обновите страницу.'); return }

      const reqs = (requests.data || []).map((r): Card => {
        const goods = [...(r.cargo_request_items || [])].sort((a, b) => a.position - b.position).map(i => i.name)
        const carrier = (Array.isArray(r.carrier) ? r.carrier[0] : r.carrier)?.name ?? 'Перевозчик'
        // Telegram status of the request: sent → accepted → container provided (set by the bot).
        const chip: Fact = r.carrier_provided_at ? [CircleCheck, 'Статус у перевозчика', `${carrier}: контейнер предоставлен`]
          : r.carrier_accepted_at ? [Truck, 'Статус у перевозчика', `${carrier}: принял заявку`]
          : r.carrier_message_id ? [Hourglass, 'Статус у перевозчика', `${carrier}: ждём ответа`]
          : [Container, 'Поставщик контейнера', r.supplier]
        return {
        id: r.id, note: `Заявка от ${fmtDate(new Date(r.created_at).toLocaleDateString('sv-SE'))}`, href: '/dashboard/cargo-requests', title: r.client_name, mono: r.container_number || undefined,
        from: r.origin || '—', to: r.destination || '—', size: `${r.container_size} ft`, line: goods.length > 1 ? `${goods[0]} +${goods.length - 1}` : goods[0], chip, due: r.loading_date ? { date: fmtDate(r.loading_date), ...loadingDue(r.loading_date, today) } : undefined,
      } })
      const shipCard = (stage: Stage) => (s: NonNullable<(typeof ships)[number]['data']>[number]): Card => {
        const one = <T,>(v: T | T[] | null) => (Array.isArray(v) ? v[0] : v)
        const client = one(s.client), carrier = one(s.carrier)?.name, recipient = one(s.recipient)?.name
        const atBorder = stage === 'border' || stage === 'customs' || stage === 'truck'
        // One chip per stage: who the manager deals with at that moment.
        const chip: Record<Stage, Fact> = {
          loading: [Warehouse, 'Отправитель', s.sender_name],
          // Route columns show the actual point: «Бандар-Аббас», or «→ Бандар-Аббас» while still heading there.
          // Until the port date is set, the carrier's latest tracking says more than the planned point.
          export: s.export_date || !s.tracking_status ? [Anchor, 'Порт перевалки', s.export_date ? s.port || 'в порту' : s.port ? `→ ${s.port}` : 'в пути к порту'] : [MapPin, 'Слежение', s.tracking_status],
          transit: s.tracking_status ? [MapPin, 'Слежение', s.tracking_status] : [MapPin, 'Промежуточный пункт', s.via],
          border: [Building2, 'Получатель', recipient],
          customs: s.release_date ? [Truck, 'Выпущен', 'ждёт машину'] : [Building2, 'Получатель', recipient],
          truck: [Truck, 'Машина', s.truck_number ?? 'номер не указан'],
          delivered: [Building2, 'Получатель', recipient],
        }
        // Bottom strip: when the stage began and how long it has lasted. Loading, export and transit have a norm to colour by;
        // a truck on the road is yellow after a week and red after 10 days.
        const since = { loading: s.loading_date || s.created_at.slice(0, 10), export: s.export_date || s.departure_date, transit: s.via_date, border: s.arrival_date, customs: s.customs_date ?? s.release_date, truck: s.truck_date, delivered: s.delivery_date }[stage]
        const spent = days(since, now)
        const max = MAX_DAYS[stage]
        const due: Card['due'] = !since ? undefined
          : stage === 'loading' ? { date: fmtDate(since), ...loadingProgress(since, today) }
          : { date: fmtDate(since), days: (max ?? 0) - spent, text: `${spent} дн.`, tone: stage === 'truck' ? (spent > 10 ? 'late' : spent > 7 ? 'warn' : 'plain') : max === undefined ? 'plain' : spent > max ? 'late' : 'ok' }
        return {
          id: s.id, stage, href: `/dashboard/shipments/${s.id}`, title: client?.name || 'Без клиента', mono: s.container_number || undefined, kind: s.container_type || undefined,
          // At the border the card reads "where it stands → where it goes next".
          from: (atBorder ? s.destination_station : s.origin) || '—', to: s.destination_city || '—',
          size: s.container_size ? `${s.container_size} ft` : undefined, chip: chip[stage], due,
          // Whole trip so far: from loading (or departure) to delivery or today. Not shown while still loading.
          total: stage === 'loading' || !(s.loading_date || s.departure_date) ? undefined : days(s.loading_date || s.departure_date, s.delivery_date ? new Date(s.delivery_date).getTime() : now),
        }
      }
      // Stage names as everywhere else; the typical points sit under the title.
      const meta: Record<Stage, Pick<Column, 'title' | 'hint' | 'icon' | 'more'>> = {
        loading: { title: 'Загрузка', hint: 'Контейнер у отправителя', icon: Package },
        export: { title: 'Транзитный порт', hint: 'Бандар-Аббас / Циндао / Поти', icon: Anchor, more: '/dashboard/shipments?status=in_transit' },
        transit: { title: 'Погранпереход', hint: 'Амирабад / Баку / Сарахс / Хоргос', icon: Ship },
        border: { title: 'Граница РК', hint: 'Актау / Алматы / Сарыагаш', icon: Flag, more: '/dashboard/shipments?status=arrived' },
        customs: { title: 'Таможня', hint: 'Растаможка в Казахстане', icon: Stamp },
        truck: { title: 'Авто в пути', hint: 'От таможни до клиента', icon: Truck },
        delivered: { title: 'Склад клиента', hint: `Доставлено за ${DELIVERED_DAYS} дней`, icon: Warehouse },
      }
      setError('')
      setColumns([
        { key: 'request', title: 'Заявка', hint: 'Ждём контейнер от перевозчика', icon: ClipboardList, cards: reqs, total: reqs.length },
        ...STAGES.map((st, i) => ({ key: st, ...meta[st], cards: (ships[i].data || []).map(shipCard(st)), total: ships[i].count || 0 })),
      ])
    })()
    return () => { stale = true }
  }, [now, tick, selectedId, search, from, via, to]) // selectedId: dates may have been edited in the shipment modal, reload when it closes

  async function drop(to: string) {
    const card = drag
    setDrag(null); setOver('')
    if (!card?.stage || to === 'request' || to === card.stage) return
    const back = STAGES.indexOf(to as Stage) < STAGES.indexOf(card.stage)
    if (back && !(await confirmDialog('Вернуть перевозку на этап назад? Даты следующих этапов будут очищены.'))) return
    const { error } = await createClient().from('shipments').update(movePatch(card.stage, to as Stage, new Date().toLocaleDateString('sv-SE'))).eq('id', card.id)
    if (error) setError('Не удалось переместить. Попробуйте ещё раз.')
    else setTick(t => t + 1)
  }

  return (
    <div className="space-y-4 pb-6">
      <PageHeader title="Воронка" subtitle="Перетащите карточку в колонку — этап сменится, дата проставится сегодняшняя" />
      <PipelineTabs />
      <div className="flex gap-2">
        <SearchInput value={query} onChange={setQuery} placeholder="Контейнер, клиент, пункт" className="sm:w-auto flex-1" />
        <div className="relative">
          <button type="button" onClick={() => setFiltersOpen(o => !o)} aria-expanded={filtersOpen}
            className={cn('flex h-9 items-center gap-1.5 rounded-lg border bg-white px-3 text-[13px] font-medium transition-colors',
              filtersOpen || activeFilters ? 'border-indigo-300 text-slate-900' : 'border-slate-200 text-slate-600 hover:border-slate-300')}>
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Фильтры</span>
            {activeFilters > 0 && <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-indigo-500 px-1 text-[10px] font-semibold text-white">{activeFilters}</span>}
          </button>
          {filtersOpen && <>
            {/* Backdrop closes the panel; the select lists are portaled above it (z-1200). */}
            <div className="fixed inset-0 z-40" onClick={() => setFiltersOpen(false)} />
            <div className="absolute right-0 top-full z-50 mt-1.5 w-72 space-y-3 rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
              {([['Откуда', points.from, from, setFrom], ['Через', points.via, via, setVia], ['Куда', points.to, to, setTo]] as const).map(([label, opts, value, set]) => (
                <div key={label}>
                  <p className="mb-1 text-[11px] font-medium text-slate-500">{label}</p>
                  <SearchableSelect placeholder="Любой пункт" options={opts.map(n => ({ value: n, label: n }))} value={value} onChange={set} />
                </div>
              ))}
              {activeFilters > 0 && <button type="button" onClick={() => { setFrom(''); setVia(''); setTo('') }} className="text-[12px] font-medium text-slate-500 hover:text-slate-800">Сбросить</button>}
            </div>
          </>}
        </div>
      </div>
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-600">{error}</p>}
      {!columns && !error && <div role="status" aria-label="Загружаем воронку" className="skeleton h-64 rounded-xl" />}
      {columns && (
        <div className="-mx-3 snap-x snap-mandatory overflow-x-auto scroll-px-3 px-3 pb-2 md:mx-0 md:snap-none md:px-0">
          <div className="flex items-start gap-2.5 md:grid md:min-w-[2160px] md:grid-cols-8">
            {columns.map(col => (
              // ponytail: mouse drag only; keyboard users change the dates on the shipment page
              <div key={col.key} onDragOver={e => { if (drag && col.key !== 'request') { e.preventDefault(); setOver(col.key) } }} onDrop={() => drop(col.key)}
                className={cn('w-[calc(100vw-1.5rem)] shrink-0 snap-start rounded-xl bg-slate-100/70 p-2 md:w-auto md:min-w-0', over === col.key && drag?.stage !== col.key && 'ring-2 ring-indigo-400')}>
                <div className="flex min-h-[42px] items-start gap-1.5 px-1 pb-1.5 text-[13px] font-semibold leading-[18px] text-slate-800">
                  <col.icon className="mt-px h-4 w-4 shrink-0 text-slate-400" />
                  <span className="min-w-0">{col.title}{col.hint && <span className="block truncate text-[11px] font-normal text-slate-400">{col.hint}</span>}</span>
                  <span className="ml-auto text-[12px] font-medium tabular-nums text-slate-400">{col.total}</span>
                </div>
                {col.cards.length === 0 && <p className="px-1 py-6 text-center text-[12px] text-slate-400">Пусто</p>}
                <ul className="space-y-1.5">
                  {col.cards.map(card => (
                    <li key={card.id} draggable={!!card.stage} onDragStart={() => setDrag(card)} onDragEnd={() => { setDrag(null); setOver('') }}
                      className={cn(card.stage && 'cursor-grab active:cursor-grabbing', drag?.id === card.id && 'opacity-40')}>
                      <Link href={card.href} draggable={false} onClick={e => openCard(e, card)} className="block overflow-hidden rounded-xl border border-slate-200/80 bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-slate-300 hover:shadow-md">
                        <div className="flex items-start gap-2">
                          <p className="min-w-0 flex-1 truncate text-[13.5px] font-semibold leading-5 text-slate-900">{card.title}</p>
                          {card.size && <Chip>{card.size}</Chip>}
                        </div>
                        {card.note && <p className="text-[11.5px] tabular-nums text-slate-400">{card.note}</p>}
                        <p className="mt-2 flex items-center gap-1.5 text-[13px] font-medium text-slate-800">
                          <span className="truncate"><Place name={card.from} /></span>
                          <ArrowRight className="size-3.5 shrink-0 text-slate-300" />
                          <span className="truncate"><Place name={card.to} /></span>
                        </p>
                        {card.mono && <p className="mt-2 truncate text-[12px] leading-[18px] text-slate-500"><span className="font-mono text-[13px] font-medium text-slate-800">{card.mono}</span>{card.kind && ` · ${card.kind}`}</p>}
                        {card.line && <p className="mt-2 flex items-center gap-1.5 text-[12px] leading-[18px] text-slate-600"><Package className="size-3.5 shrink-0 text-slate-400" aria-label="Товар" /><span className="truncate">{card.line}</span></p>}
                        {card.chip?.[2] && (
                          <p className="mt-2 flex gap-1.5">
                            {card.chip?.[2] && <Chip icon={card.chip[0]} title={`${card.chip[1]}: ${card.chip[2]}`} className="min-w-0 shrink">{card.chip[2]}</Chip>}
                                                      </p>
                        )}
                        {card.due && (
                          <div className={cn('-mx-3 -mb-3 mt-3 flex items-center gap-1.5 px-3 py-1.5 text-white', { late: 'bg-red-600', soon: 'bg-orange-500', warn: 'bg-amber-500', ok: 'bg-emerald-600', plain: 'bg-slate-500' }[card.due.tone])}>
                            <CalendarDays className="size-3.5 shrink-0" aria-hidden="true" />
                            <span className="text-[12px] font-bold tabular-nums">{card.due.date.slice(0, 5)}</span>
                            {card.total !== undefined && <span title="Общее время в пути с загрузки" className="mx-auto inline-flex shrink-0 items-center gap-1 text-[12px] font-bold tabular-nums"><Ship className="size-3.5" aria-hidden="true" />{card.total} дн.</span>}
                            <span className="ml-auto inline-flex min-w-0 items-center gap-1 text-[12px] font-bold">
                              {createElement(card.due.tone === 'plain' ? Clock : dueIcon(card.due.days), { className: 'size-3.5 shrink-0', 'aria-hidden': true })}<span className="truncate first-letter:uppercase">{card.due.text}</span>
                            </span>
                          </div>
                        )}
                      </Link>
                    </li>
                  ))}
                </ul>
                {col.total > col.cards.length && (col.more
                  ? <Link href={col.more} className="mt-2 block text-center text-[12px] text-slate-500 hover:text-slate-900">ещё {col.total - col.cards.length}</Link>
                  : <p className="mt-2 text-center text-[12px] text-slate-400">ещё {col.total - col.cards.length}</p>)}
              </div>
            ))}
          </div>
        </div>
      )}
      <CargoRequestDialog request={request} onClose={() => setRequest(null)} onChange={r => { setRequest(r); setTick(t => t + 1) }} onChanged={() => setTick(t => t + 1)} />
    </div>
  )
}
