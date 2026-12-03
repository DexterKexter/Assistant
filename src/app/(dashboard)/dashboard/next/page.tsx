'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Check, ChevronDown, ChevronRight, CircleAlert, Hourglass, Truck, Flag, Inbox, Package, Ship, Stamp, RotateCcw, FilePen, Clock, Handshake, Container, ClipboardList, Receipt, CalendarPlus, Anchor, FileText, Milestone, MapPinned, TriangleAlert, ArrowRightLeft, FileX2, Navigation, Undo2, type LucideIcon } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { PageHeader } from '@/components/page-header'
import { StatCard } from '@/components/stat-card'
import { FilterBar, FilterTabs, SearchInput } from '@/components/filter-bar'
import { useShipmentModal } from '@/lib/shipment-modal'
import { CHECKS, MANUAL, STEPS, reqStepOf, stepOf, type CheckKey, type StepKey, type Tone } from '@/lib/next-step'
import { cn, fmtDate } from '@/lib/utils'

type Item = { id: string; step: StepKey; request: boolean; number: string | null; client: string; ru: boolean; route: string; since: string | null; note: string | null; checks?: Record<CheckKey, boolean | null>; pdf?: boolean; invAmt?: boolean } // null = check not applicable

const COLS = 'id, container_number, container_size, container_type, origin, destination_city, destination_station, departure_date, export_date, via_date, arrival_date, customs_date, release_date, truck_date, delivery_date, weight_tons, pre_border_at, tracking_status, tracking_at, requisites_at, contract_at, invoice_at, invoice_amount, bl_at, photos, paid_at, returned_at, packing_list, excel_files, contract_pdf, created_at, client:clients(name, is_russia)'
// Icons in the house style (StatCard): white tile, grey icon. Color only on the count: indigo = our move, amber = waiting, grey = moving.
const COUNT: Record<Tone, string> = { act: 'bg-indigo-600 text-white', wait: 'bg-amber-100 text-amber-800', ok: 'bg-slate-100 text-slate-600' }
const STEP_ICON: Record<StepKey, LucideIcon> = {
  req_new: FilePen, req_sent: Clock, req_accepted: Handshake,
  loading: Container, no_packing: ClipboardList, no_invoice: Receipt, ready: CalendarPlus,
  to_port: Truck, in_port: Anchor, no_bl: FileText, on_vessel: Ship, transit: Milestone, pre_border: MapPinned, stale: TriangleAlert,
  ru_transit: ArrowRightLeft, border_no_docs: FileX2, border: Hourglass, customs: Stamp,
  released_no_docs: FileX2, need_truck: Truck, truck: Navigation, return: Undo2,
}
const STAGE_ICON: Record<string, LucideIcon> = { 'Заявка': Inbox, 'Загрузка': Package, 'В пути': Ship, 'Граница КЗ': Flag, 'Таможня': Stamp, 'После таможни': Truck, 'Возврат': RotateCcw }
const SHOW = 30
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '—'
const one = <T,>(v: T | T[] | null) => (Array.isArray(v) ? v[0] : v)
const daysSince = (d: string | null, now: number) => (d ? Math.max(0, Math.floor((now - Date.parse(d)) / 86400000)) : null)

// «Что дальше»: every active container (and every request still without a container) in one step,
// grouped by where it is, each step saying what to do. Red = our move, amber = waiting on others, grey = moving.
export default function NextPage() {
  const [items, setItems] = useState<Item[] | null>(null)
  const [error, setError] = useState('')
  const [dir, setDir] = useState<'all' | 'kz' | 'ru'>('all')
  const [tone, setTone] = useState<Tone | null>(null)
  const [search, setSearch] = useState('')
  const [miss, setMiss] = useState<'all' | CheckKey>('all')
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [full, setFull] = useState<Record<string, boolean>>({})
  const [now] = useState(() => Date.now())
  const { openShipment, selectedId } = useShipmentModal()

  useEffect(() => {
    const db = createClient()
    Promise.all([
      db.from('shipments').select(COLS).eq('kind', 'shipment').is('delivery_date', null).eq('is_completed', false).limit(2000),
      db.from('loading_links').select('shipment_id').not('submitted_at', 'is', null),
      db.from('cargo_requests').select('id, created_at, client_name, origin, destination, container_number, carrier_message_id, carrier_accepted_at, client:clients(is_russia)')
        .eq('is_demo', false).is('shipment_id', null).eq('status', 'draft'),
      // ponytail: delivered in the last 60 days only — older ones predate the «Возврат» mark
      db.from('shipments').select(COLS).eq('kind', 'shipment').eq('container_type', 'Возвратный').is('returned_at', null)
        .gte('delivery_date', new Date(now - 60 * 86400000).toLocaleDateString('sv-SE')),
    ]).then(([ships, links, reqs, back]) => {
      if (ships.error || reqs.error || back.error) { setError('Не удалось загрузить. Обновите страницу.'); return }
      const sent = new Set((links.data ?? []).map(l => l.shipment_id))
      const list: Item[] = [...(ships.data ?? []), ...(back.data ?? [])].map(s => {
        const c = one(s.client)
        const ru = !!c?.is_russia
        const has_packing = sent.has(s.id) || (Array.isArray(s.packing_list) && s.packing_list.length > 0)
        // ponytail: «documents» = an Excel (invoice / packing) or the contract PDF attached to the shipment
        const has_docs = (s.excel_files?.length ?? 0) > 0 || !!s.contract_pdf
        const has_photos = (s.photos?.length ?? 0) > 0
        const has_invoice = !!s.invoice_at || (s.invoice_amount ?? 0) > 0
        const step = s.delivery_date ? 'return' : stepOf({ ...s, to_russia: ru, has_photos, has_packing, has_invoice, has_bl: !!s.bl_at, has_docs }, now)
        const checks = { contract: !!s.contract_pdf || !!s.contract_at, photos: has_photos, weight: !!s.weight_tons, packing: has_packing, invoice: has_invoice, bl: !!s.bl_at, requisites: !!s.requisites_at, docs: has_docs,
          paid: !!s.paid_at, returned: s.container_type === 'Возвратный' ? !!s.returned_at : null }
        const since = { return: s.delivery_date, truck: s.truck_date, need_truck: s.release_date || s.customs_date, released_no_docs: s.release_date || s.customs_date, customs: s.customs_date,
          border: s.arrival_date, border_no_docs: s.arrival_date, ru_transit: s.arrival_date, pre_border: s.pre_border_at?.slice(0, 10),
          to_port: s.departure_date, in_port: s.export_date, on_vessel: s.tracking_at?.slice(0, 10), no_bl: s.tracking_at?.slice(0, 10), transit: s.via_date, stale: s.departure_date || s.export_date }[step as string] ?? s.created_at.slice(0, 10)
        return {
          id: s.id, step, request: false, number: s.container_number, client: c?.name ?? 'Без клиента', ru,
          route: [s.origin, s.destination_station, s.destination_city].filter(Boolean).join(' → ') || '—', since: since ?? null,
          note: s.tracking_status ? `📍 ${s.tracking_status}` : s.container_size ? `${s.container_size} ft` : null,
          checks, pdf: !!s.contract_pdf, invAmt: (s.invoice_amount ?? 0) > 0,
        }
      })
      for (const r of reqs.data ?? []) list.push({
        id: r.id, step: reqStepOf(r), request: true, number: r.container_number, client: r.client_name ?? '—', ru: !!one(r.client)?.is_russia,
        route: [r.origin, r.destination].filter(Boolean).join(' → ') || '—', since: r.created_at.slice(0, 10), note: null,
      })
      setError('')
      setItems(list)
    })
  }, [now, selectedId]) // reload after the shipment window closes: dates may have changed

  const byDir = useMemo(() => (items ?? []).filter(i => dir === 'all' || (dir === 'ru') === i.ru), [items, dir])
  const toneOf = (k: StepKey) => STEPS.find(s => s.key === k)!.tone
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()
    return byDir.filter(i => (!tone || toneOf(i.step) === tone) && (miss === 'all' || i.checks?.[miss] === false) && (!q || `${i.number} ${i.client} ${i.route}`.toLowerCase().includes(q)))
  }, [byDir, tone, search, miss])
  // Договор / Реквизиты / Оплата / Возврат are marked by hand (today's date); the rest follow from the shipment itself.
  async function mark(i: Item, k: CheckKey) {
    const on = !i.checks![k]
    const { error } = await createClient().from('shipments').update({ [MANUAL[k]!]: on ? new Date().toLocaleDateString('sv-SE') : null }).eq('id', i.id)
    if (error) return setError('Не сохранилось: ' + error.message)
    // A returned container leaves the «Возврат» step at once.
    setItems(list => list!.filter(x => !(x.id === i.id && k === 'returned' && on && x.step === 'return'))
      .map(x => (x.id === i.id ? { ...x, checks: { ...x.checks!, [k]: on } } : x)))
  }
  const count = (t: Tone) => byDir.filter(i => toneOf(i.step) === t).length
  const stages = [...new Set(STEPS.map(s => s.stage))]

  return (
    <div className="space-y-4">
      <PageHeader title="Что дальше" subtitle={items ? `${byDir.length} в работе · ${count('act')} ждут нашего действия` : 'Загрузка…'} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard icon={CircleAlert} label="Наш ход" value={count('act')} hint="нужно что-то сделать" onClick={() => setTone(tone === 'act' ? null : 'act')} className={cn(tone === 'act' && 'ring-2 ring-indigo-500/40')} />
        <StatCard icon={Hourglass} label="Ждём других" value={count('wait')} hint="перевозчик, клиент, таможня" onClick={() => setTone(tone === 'wait' ? null : 'wait')} className={cn(tone === 'wait' && 'ring-2 ring-indigo-500/40')} />
        <StatCard icon={Truck} label="Едут" value={count('ok')} hint="делать ничего не надо" onClick={() => setTone(tone === 'ok' ? null : 'ok')} className={cn(tone === 'ok' && 'ring-2 ring-indigo-500/40')} />
        <StatCard icon={Flag} label="В Россию" value={(items ?? []).filter(i => i.ru).length} hint="Казахстан — транзит" onClick={() => setDir(dir === 'ru' ? 'all' : 'ru')} />
      </div>

      <FilterBar>
        <FilterTabs value={dir} onChange={setDir} options={[
          { key: 'all', label: 'Все', count: items?.length },
          { key: 'kz', label: 'Казахстан', count: items?.filter(i => !i.ru).length },
          { key: 'ru', label: 'Россия', count: items?.filter(i => i.ru).length },
        ]} />
        <div className="flex w-full gap-2 sm:w-auto">
          <select value={miss} onChange={e => setMiss(e.target.value as typeof miss)} aria-label="Не хватает"
            className={cn('h-9 shrink-0 rounded-lg border px-2.5 text-[13px] outline-none focus:ring-1 focus:ring-indigo-500/30', miss === 'all' ? 'border-slate-200 bg-white text-slate-700' : 'border-rose-200 bg-rose-50 text-rose-700')}>
            <option value="all">Чего не хватает — все</option>
            {CHECKS.map(c => <option key={c.key} value={c.key}>Нет: {c.label} · {byDir.filter(i => i.checks?.[c.key] === false).length}</option>)}
          </select>
          <SearchInput value={search} onChange={setSearch} placeholder="Контейнер, клиент, город" className="min-w-0 flex-1" />
        </div>
      </FilterBar>

      {error && <p className="text-[13px] text-rose-600">{error}</p>}

      {items && stages.map(stage => {
        const steps = STEPS.filter(s => s.stage === stage)
        const inStage = shown.filter(i => steps.some(s => s.key === i.step))
        // Every stage and step stays on the page (empty = grey 0): the whole chain is visible, not only what is busy now.
        return (
          <section key={stage} className="rounded-2xl border border-slate-200 bg-white">
            <div className="flex items-center gap-3 rounded-t-2xl border-b border-slate-100 bg-slate-50 px-4 py-2.5">
              {(() => { const I = STAGE_ICON[stage]; return <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-white text-slate-600 shadow-sm"><I className="size-4" /></span> })()}
              <h2 className="flex-1 text-[14px] font-semibold text-slate-900 font-heading">{stage}</h2>
              <span className="text-[12px] tabular-nums text-slate-500">{inStage.length}</span>
            </div>
            {steps.map(step => {
              const rows = inStage.filter(i => i.step === step.key).sort((a, b) => (a.since ?? '').localeCompare(b.since ?? ''))
              const Icon = STEP_ICON[step.key]
              if (!rows.length) return (
                <div key={step.key} className="flex items-center gap-3 border-b border-slate-100 px-4 py-2 pl-[60px] last:border-0">
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-lg ring-1 ring-slate-100 text-slate-300"><Icon className="size-3.5" strokeWidth={1.8} /></span>
                  <span className="min-w-0 flex-1 truncate text-[13px] text-slate-400">{step.title}</span>
                  <span className="mr-7 text-[12px] tabular-nums text-slate-300">0</span>
                </div>
              )
              const isOpen = open[step.key] ?? (step.tone === 'act' && step.key !== 'stale') // the old backlog stays folded
              return (
                <div key={step.key} className="border-b border-slate-100 last:border-0">
                  <button type="button" onClick={() => setOpen({ ...open, [step.key]: !isOpen })} className="flex w-full items-center gap-3 px-4 py-2 pl-[60px] text-left hover:bg-slate-50">
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-white text-slate-600 shadow-sm ring-1 ring-slate-200"><Icon className="size-3.5" strokeWidth={1.8} /></span>
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-slate-800">{step.title}</span>
                    <span className={cn('min-w-7 rounded-full px-2 py-0.5 text-center text-[12px] font-semibold tabular-nums', COUNT[step.tone])}>{rows.length}</span>
                    <ChevronDown className={cn('h-4 w-4 shrink-0 text-slate-400 transition-transform', isOpen && 'rotate-180')} />
                  </button>
                  {isOpen && (
                    <ul className="mx-4 mb-3 divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 md:ml-[100px]">
                      {(full[step.key] ? rows : rows.slice(0, SHOW)).map(i => {
                        const d = daysSince(i.since, now)
                        const body = (
                          <>
                            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-semibold text-slate-600">{initials(i.client)}</span>
                            <span className="min-w-0 flex-1">
                              <span className="flex min-w-0 items-center gap-2">
                                <span className="truncate text-[13px] font-medium text-slate-900">{i.client}{i.ru && ' 🇷🇺'}</span>
                                {i.number && <span className="shrink-0 rounded bg-slate-100 px-1.5 py-px font-mono text-[11px] text-slate-600">{i.number}</span>}
                              </span>
                              <span className="mt-0.5 block truncate text-[12px] text-slate-500">{i.route}{i.note && ` · ${i.note}`}</span>
                            </span>
                            {i.checks && (() => {
                              // In process order: the first missing ones are what is needed next; the rest is a «+N» with a tooltip.
                              const all = CHECKS.filter(c => i.checks![c.key] !== null)
                              const miss = all.filter(c => !i.checks![c.key])
                              return (
                                <span className="hidden shrink-0 items-center gap-1 lg:flex">
                                  {miss.slice(0, 3).map(c => {
                                    const manual = !!MANUAL[c.key] && !(c.key === 'contract' && i.pdf) && !(c.key === 'invoice' && i.invAmt)
                                    return (
                                      <span key={c.key} role={manual ? 'button' : undefined} title={manual ? 'Отметить: сделано сегодня' : `Нет: ${c.label}`}
                                        onClick={manual ? e => { e.stopPropagation(); mark(i, c.key) } : undefined}
                                        className={cn('rounded-md bg-rose-50 px-1.5 py-0.5 text-[11px] font-medium text-rose-600', manual && 'cursor-pointer hover:bg-rose-100')}>{c.label}</span>
                                    )
                                  })}
                                  {miss.length > 3 && <span className="rounded-md bg-rose-50 px-1.5 py-0.5 text-[11px] font-medium text-rose-600" title={`Ещё нет: ${miss.slice(3).map(c => c.label).join(', ')}`}>+{miss.length - 3}</span>}
                                  <span className={cn('flex items-center gap-0.5 px-1 text-[11px] font-medium tabular-nums', miss.length ? 'text-slate-400' : 'text-emerald-600')}
                                    title={`Есть: ${all.filter(c => i.checks![c.key]).map(c => c.label).join(', ') || 'ничего'}`}><Check className="size-3" />{all.length - miss.length}/{all.length}</span>
                                </span>
                              )
                            })()}
                            {d != null && <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium tabular-nums text-slate-600" title={i.since ? `на этом шаге с ${fmtDate(i.since)}` : undefined}>{d} дн.</span>}
                            <ChevronRight className="size-4 shrink-0 text-slate-300 transition-colors group-hover:text-slate-500" />
                          </>
                        )
                        const cls = 'group flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-slate-50'
                        return (
                          <li key={i.id}>
                            {i.request ? <Link href="/dashboard/cargo-requests" className={cls}>{body}</Link>
                              : <button type="button" onClick={() => openShipment(i.id)} className={cls}>{body}</button>}
                          </li>
                        )
                      })}
                      {!full[step.key] && rows.length > SHOW && (
                        <li><button type="button" onClick={() => setFull({ ...full, [step.key]: true })} className="w-full px-3 py-2 text-center text-[12px] font-medium text-indigo-600 hover:bg-slate-50">Показать все {rows.length}</button></li>
                      )}
                    </ul>
                  )}
                </div>
              )
            })}
          </section>
        )
      })}
    </div>
  )
}
