'use client'

import { Fragment, useRef } from 'react'
import { ClipboardList, Package, Truck, Anchor, MapPin, Flag, Stamp, CircleCheck } from 'lucide-react'
import { cn, fmtDate } from '@/lib/utils'
import type { Shipment } from '@/types/database'

// Where a ship is reloaded / passes on the way to KZ — picked right on the timeline.
const PLACES = { port: ['Бандар-Аббас', 'Поти', 'Циндао', 'Амирабад'], via: ['Амирабад', 'Баку', 'Сарахс', 'Хоргос', 'Поти'] }
export type PlaceField = keyof typeof PLACES
export type TimelineField = 'loading_date' | 'departure_date' | 'export_date' | 'via_date' | 'arrival_date' | 'customs_date' | 'delivery_date'
const DAY = 86400000
// Native date picker; browsers without showPicker (or that refuse it) get a click instead.
const openPicker = (el: HTMLInputElement | null | undefined) => {
  if (!el) return
  try { el.showPicker() } catch { el.focus(); el.click() }
}

// The route point by point: origin → departure → transshipment port → intermediate point → KZ border → customs → client.
// Every point is optional: an empty one before a filled one reads "пропущен".
export function ShipmentTimeline({ shipment: s, requestDate, canEdit, onDate, onPlace }: { shipment: Shipment; requestDate?: string | null; canEdit: boolean; onDate: (field: TimelineField, value: string) => void; onPlace?: (field: PlaceField, value: string | null) => void }) {
  // Imported shipments were created long after they actually moved: only trust created_at when it precedes the first real date.
  const created = s.created_at?.slice(0, 10) ?? null
  const first = s.departure_date || s.export_date || s.via_date || s.arrival_date || s.customs_date || s.delivery_date
  const loaded = s.loading_date || (created && (!first || created <= first) ? created : null)
  const inputs = useRef<Record<string, HTMLInputElement | null>>({})
  const steps: { title: string; place?: string | null; placeField?: PlaceField; icon: typeof Truck; date: string | null; field?: TimelineField }[] = [
    // Only shipments made from a cargo request have this step; its date is not editable.
    ...(requestDate ? [{ title: 'Заявка', icon: ClipboardList, date: requestDate }] : []),
    { title: 'Загрузка', place: s.origin, icon: Package, date: loaded, field: 'loading_date' },
    { title: 'Экспорт', icon: Truck, date: s.departure_date, field: 'departure_date' },
    { title: 'Порт', place: s.port, placeField: 'port', icon: Anchor, date: s.export_date, field: 'export_date' },
    { title: 'Транзит', place: s.via, placeField: 'via', icon: MapPin, date: s.via_date ?? null, field: 'via_date' },
    { title: 'Граница', place: s.destination_station, icon: Flag, date: s.arrival_date, field: 'arrival_date' },
    { title: 'Таможня', icon: Stamp, date: s.customs_date, field: 'customs_date' },
    { title: 'Доставлен', place: s.destination_city, icon: CircleCheck, date: s.delivery_date, field: 'delivery_date' },
  ]
  const done = !!(s.delivery_date || s.is_completed)
  const last = done ? steps.length - 1 : steps.reduce((acc, st, i) => (st.date ? i : acc), 0)
  const now = new Date()

  return (
    <div className="overflow-x-auto rounded-2xl bg-white px-4 pb-3 pt-4 shadow-[0_1px_3px_0_rgba(15,23,42,0.03),0_4px_16px_-4px_rgba(15,23,42,0.06)] ring-1 ring-slate-900/[0.04]">
      <div className="flex min-w-[700px] items-start">
        {steps.map((st, i) => {
          const reached = i === 0 || (i <= last && (!!st.date || i === last))
          const skipped = i > 0 && i < last && !st.date
          // Days from this stage to the next filled one; for the current stage — days so far.
          const next = steps.slice(i + 1).find(n => n.date)
          const span = st.date && i < steps.length - 1 && (next || (i === last && !done))
            ? Math.max(0, Math.round(((next?.date ? new Date(next.date) : now).getTime() - new Date(st.date).getTime()) / DAY))
            : null
          const editable = canEdit && !!st.field
          return (
            <Fragment key={st.title}>
              <div className="relative w-[78px] shrink-0">
                {/* Every column is circle · title · place · date, the same lines in the same places; the place line is
                    left out when a step has none (no blank gap). Circle, title and date open the date picker. */}
                <button type="button" disabled={!editable} onClick={() => openPicker(inputs.current[st.title])}
                  aria-label={`${st.title}: ${st.date ? fmtDate(st.date) : 'указать дату'}`}
                  className={cn('group block w-full rounded-xl text-center', editable && 'cursor-pointer')}>
                  <span className={cn('mx-auto flex size-8 items-center justify-center rounded-full transition',
                    reached ? (i === steps.length - 1 ? 'bg-emerald-500 text-white' : i === last ? 'bg-indigo-600 text-white ring-4 ring-indigo-100' : 'bg-slate-800 text-white')
                      : 'bg-slate-100 text-slate-400 ring-2 ring-dashed ring-slate-300',
                    editable && 'group-hover:ring-indigo-300')}>
                    <st.icon className="size-4" />
                  </span>
                  <span className="mt-1 block text-[10.5px] leading-tight text-slate-400">{st.title}</span>
                </button>
                {st.placeField && canEdit && onPlace ? (
                  // Native select over the place line: «+ пункт» when empty, the name when set; «—» clears it.
                  <label className="relative block h-[18px] text-center text-[12.5px] leading-[18px]">
                    <span className={cn('block truncate', st.place ? cn('font-semibold', reached ? 'text-slate-900' : 'text-slate-400') : 'text-[11px] text-indigo-500 hover:underline')}>{st.place || '+ пункт'}</span>
                    <select value={st.place ?? ''} onChange={e => onPlace(st.placeField!, e.target.value || null)} aria-label={`${st.title}: пункт`}
                      className="absolute inset-0 cursor-pointer opacity-0">
                      <option value="">—</option>
                      {[...new Set([...(st.place ? [st.place] : []), ...PLACES[st.placeField]])].map(p => <option key={p} value={p}>{p}</option>)}
                    </select>
                  </label>
                ) : st.place && (
                  <span className={cn('block h-[18px] truncate text-center text-[12.5px] font-semibold leading-[18px]', reached ? 'text-slate-900' : 'text-slate-400')} title={st.place}>{st.place}</span>
                )}
                <button type="button" disabled={!editable} onClick={() => openPicker(inputs.current[st.title])} tabIndex={-1}
                  className={cn('group block h-4 w-full text-center text-[11.5px] font-medium leading-4 tabular-nums text-slate-700', editable && 'cursor-pointer')}>
                  {st.date ? fmtDate(st.date) : skipped ? <span className="text-slate-300">пропущен</span> : editable ? <span className="text-[11px] font-normal text-indigo-500 group-hover:underline">+ дата</span> : '—'}
                </button>
                {st.field && <input ref={el => { inputs.current[st.title] = el }} type="date" tabIndex={-1} aria-hidden="true"
                  className="pointer-events-none absolute bottom-0 left-1/2 h-px w-px -translate-x-1/2 opacity-0" defaultValue={st.date ?? ''}
                  onChange={e => e.target.value && onDate(st.field!, e.target.value)} />}
              </div>
              {i < steps.length - 1 && (
                <div className="flex min-w-6 flex-1 flex-col items-center" style={{ marginTop: 15 }}>
                  <div className={cn('h-0.5 w-full rounded-full', i < last ? 'bg-slate-400' : 'bg-slate-200')} />
                  {span !== null && <span className={cn('mt-2 rounded-full px-1.5 py-0.5 text-[10px] font-bold', i === last ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-100 text-slate-700')}>{span}д</span>}
                </div>
              )}
            </Fragment>
          )
        })}
      </div>
    </div>
  )
}
