'use client'

import { useEffect, useState } from 'react'
import { Anchor, CircleCheck, ClipboardList, FileSignature, Hourglass, Package, Scale, Ship, Stamp, Truck, Wallet, Warehouse } from 'lucide-react'
import { StopDialog, type Box, type Stop } from '@/components/office-stop'
import { createClient } from '@/lib/supabase/client'
import { autoStage } from '@/lib/auto-delivery'
import { contractStage, NOT_RF, plural, type ContractData } from '@/lib/contract'
import { customsStage } from '@/lib/customs-job'
import { packingNeeds } from '@/lib/packing-status'
import { LOADING_DAYS, stageOf } from '@/lib/pipeline-stage'
import { cn } from '@/lib/utils'

type Ship = {
  id: string; kind: string; manager_id: string | null; destination_city: string | null; is_completed: boolean | null
  departure_date: string | null; export_date: string | null; via_date: string | null; arrival_date: string | null; customs_date: string | null; release_date: string | null; truck_date: string | null
  pre_border_at: string | null; bl_at: string | null; release_ok_at: string | null; weight_tons: number | null; packing_list: unknown[] | null; packing_at: string | null; invoice_at: string | null; invoice_amount: number | null
  declarant_request_at: string | null; declaration_at: string | null; contract_pdf: string | null; contract: ContractData | null; contract_at: string | null; paid_at: string | null; client_payment: number | null
  container_number: string | null; container_size: number | null; origin: string | null; destination_station: string | null; port: string | null; via: string | null; tracking_status: string | null; loading_date: string | null; delivery_date: string | null; truck_number: string | null
  client: { name: string } | null; carrier: { name: string } | null
}
type Request = {
  id: string; request_number: number; created_at: string; client_name: string | null; origin: string | null; destination: string | null; container_size: number | null; container_number: string | null
  carrier_message_id: number | null; carrier_accepted_at: string | null; carrier_provided_at: string | null; carrier: { name: string } | null
}
type Person = { name: string; busy: string }
// tone: act = our move now, wait = waiting on someone else, ok = fine.
// A line on a desk opens the same window as a stop of the strip: the containers behind the number.
type Work = Stop & { tone: 'act' | 'wait' | 'ok' }
type Room = { key: string; title: string; does: string; icon: typeof Ship; color: string; people: Person[]; work: Work[] }
type Office = { stops: Stop[]; rooms: Room[] }

const COLS = 'id, kind, manager_id, destination_city, is_completed, departure_date, export_date, via_date, arrival_date, customs_date, release_date, release_ok_at, truck_date, pre_border_at, bl_at, weight_tons, packing_list, packing_at, invoice_at, invoice_amount, declarant_request_at, declaration_at, contract_pdf, contract, contract_at, paid_at, client_payment, container_number, container_size, origin, destination_station, port, via, tracking_status, loading_date, delivery_date, truck_number, client:clients(name), carrier:carriers(name)'
// Who sits in «Бухгалтерия» and «Оплата»: chosen by the owner, start of profiles.id.
// ponytail: a fixed list; a department field on the profile when it changes often
const PAY = ['5e170c78', 'f14f61b8', '03cbc25c']
const DOT = { act: 'bg-red-500', wait: 'bg-amber-500', ok: 'bg-emerald-500' }

// Every number follows the same rule as the page it links to.
async function load(): Promise<Office | null> {
  const db = createClient()
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Almaty' }), month = today.slice(0, 8) + '01'
  const [ships, people, tasks, requests, links, paid, delivered] = await Promise.all([
    db.from('shipments').select(COLS).is('delivery_date', null).limit(1000),
    db.from('profiles').select('id, full_name, role').neq('role', 'client').order('created_at'),
    db.from('tasks').select('assigned_to, assignees:task_assignees(user_id)').neq('status', 'done'),
    db.from('cargo_requests').select('id, request_number, created_at, client_name, origin, destination, container_size, loading_date, container_number, carrier_message_id, carrier_accepted_at, carrier_provided_at, carrier:carriers(name)').eq('is_demo', false).is('shipment_id', null).limit(200),
    db.from('loading_links').select('shipment_id, submitted_at, expires_at').not('submitted_at', 'is', null),
    db.from('transactions').select('shipment_id').eq('type', 'income').not('shipment_id', 'is', null),
    db.from('shipments').select(COLS).gte('delivery_date', month).limit(1000),
  ])
  if (ships.error || people.error) return null
  const open = ships.data as unknown as Ship[], active = open.filter(s => !s.is_completed), cargo = active.filter(s => s.kind === 'shipment')

  const byLink = new Set((links.data ?? []).map(l => l.shipment_id)), byTx = new Set((paid.data ?? []).map(t => t.shipment_id))
  const needs = new Map(open.map(s => [s.id, packingNeeds(byLink.has(s.id) ? { ...s, packing_at: s.packing_at ?? 'link' } : s, [])]))
  const listed = open.filter(s => s.kind === 'shipment' && (Number(s.weight_tons) > 0 || needs.get(s.id)!.list === 'have')) // «Списки»
  const toRussia = cargo.filter(s => s.destination_city && !NOT_RF.includes(`"${s.destination_city}"`) && (!s.departure_date || s.departure_date >= '2026-01-01')) // «Договоры»
  const atBorder = active.filter(s => s.arrival_date || s.customs_date), isPaid = (s: Ship) => s.paid_at || (s.client_payment ?? 0) > 0 || byTx.has(s.id)

  const staff = (people.data ?? []) as { id: string; full_name: string | null; role: string }[]
  const todo = new Map<string, number>()
  for (const t of (tasks.data ?? []) as unknown as { assigned_to: string | null; assignees: { user_id: string }[] }[])
    for (const id of new Set([t.assigned_to, ...t.assignees.map(a => a.user_id)])) if (id) todo.set(id, (todo.get(id) ?? 0) + 1)
  const leads = (id: string) => active.filter(s => s.manager_id === id).length
  // One desk per name: some people have two accounts.
  const desks = (f: (p: (typeof staff)[number]) => boolean): Person[] => [...Map.groupBy(staff.filter(p => p.full_name && f(p)), p => p.full_name!)].map(([name, same]) => {
    const sum = (n: (id: string) => number) => same.reduce((t, p) => t + n(p.id), 0)
    const boxes = sum(leads), jobs = sum(id => todo.get(id) ?? 0)
    return { name, busy: boxes ? `${boxes} конт.` : jobs ? `${jobs} ${plural(jobs, ['задача', 'задачи', 'задач'])}` : '' }
  })
  const road = active.filter(s => s.truck_date), waiting = active.filter(s => autoStage(s) === 'waiting' && s.release_date)
  const customs = active.filter(s => (s.kind === 'customs' || s.arrival_date || s.customs_date || s.pre_border_at || s.bl_at) && (customsStage(s) === 'border' || customsStage(s) === 'customs')) // at the border or in customs, like «Таможня»
  // Each container stands at one stop only: released ones wait for a truck, they are no longer at the border.
  const asked = ((requests.data ?? []) as unknown as Request[]).map((r): Box => {
    const date = new Date(r.created_at).toLocaleDateString('sv-SE', { timeZone: 'Asia/Almaty' }), age = between(date, today)
    return {
      id: r.id, number: r.container_number || `Заявка №${String(r.request_number).padStart(4, '0')}`, size: r.container_size, client: r.client_name || 'Клиент не указан', carrier: r.carrier?.name ?? 'Перевозчик не выбран',
      route: [r.origin, r.destination].filter(Boolean).join(' → ') || 'Маршрут не указан', date, days: age, age,
      where: r.carrier_provided_at ? 'Контейнер предоставлен' : r.carrier_accepted_at ? 'Перевозчик принял' : r.carrier_message_id ? 'Ждём ответа перевозчика' : 'Не отправлена перевозчику',
    }
  })
  const onWay = cargo.filter(s => !s.truck_date && !waiting.includes(s))

  const box = (s: Ship, date: string | null, where: string): Box => ({
    id: s.id, number: s.container_number || 'Без номера', size: s.container_size, client: s.client?.name ?? 'Клиент не указан', carrier: s.carrier?.name ?? '',
    route: [s.origin, s.destination_city ?? s.destination_station].filter(Boolean).join(' → ') || 'Маршрут не указан', where, date, days: date ? between(date, today) : null, age: date ? between(date, today) : null,
  })

  // since/date: what the shown date is for this line; by default the day the container left.
  const job = (label: string, href: string, tone: Work['tone'], icon: Stop['icon'], list: Ship[], since = 'Выехал', date = (s: Ship) => s.departure_date ?? s.loading_date): Work =>
    ({ label, href, tone, icon, since, spent: 'прошло', boxes: list.map(s => box(s, date(s)?.slice(0, 10) ?? null, s.tracking_status ?? '')) })

  return {
    stops: [
      { label: 'Заявки', href: '/dashboard/pipeline', icon: ClipboardList, since: 'От', spent: 'ждут', late: 'Долго ждут', boxes: asked, requests: true },
      { label: 'Загружаются', href: '/dashboard/pipeline', icon: Package, since: 'С', spent: 'на загрузке', limit: LOADING_DAYS,
        boxes: onWay.filter(s => stageOf(s) === 'loading').map(s => box(s, s.loading_date, '')) },
      { label: 'Экспортированы', href: '/dashboard/pipeline', icon: Ship, since: 'Выехал', spent: 'в пути',
        boxes: onWay.filter(s => stageOf(s) === 'export').map(s => box(s, s.departure_date ?? s.export_date, s.tracking_status ?? (s.export_date ? `Порт ${s.port ?? ''}` : `Едет в порт ${s.port ?? ''}`))) },
      { label: 'На погранпереходе', href: '/dashboard/pipeline', icon: Anchor, since: 'С', spent: 'на месте',
        boxes: onWay.filter(s => stageOf(s) === 'transit').map(s => box(s, s.via_date, s.tracking_status ?? s.via ?? '')) },
      { label: 'На границе и таможне', href: '/dashboard/customs', icon: Stamp, since: 'С', spent: 'на месте',
        boxes: customs.map(s => box(s, s.arrival_date ?? s.customs_date, [s.customs_date ? 'На таможне' : 'На границе', s.destination_station].filter(Boolean).join(' · '))) },
      { label: 'Ждут авто', href: '/dashboard/auto', icon: Hourglass, since: 'Выпущен', spent: 'ждут',
        boxes: waiting.map(s => box(s, s.release_date, s.destination_station ?? '')) },
      { label: 'Едут на авто', href: '/dashboard/auto', icon: Truck, since: 'Выехал', spent: 'в дороге',
        boxes: road.map(s => box(s, s.truck_date, s.truck_number ?? 'Номер авто не указан')) },
      { label: 'Доставлены за месяц', href: '/dashboard/shipments?status=delivered', icon: CircleCheck, since: 'Доставлен', spent: 'в пути', late: 'Долго ехали',
        boxes: ((delivered.data ?? []) as unknown as Ship[]).map(s => ({ ...box(s, s.delivery_date, s.truck_number ?? ''), days: s.departure_date ? between(s.departure_date, s.delivery_date!) : null })) },
    ],
    rooms: [
      { key: 'logist', title: 'Логисты', does: 'От заявки до границы', icon: Warehouse, color: '#6366f1',
        people: desks(p => (p.role === 'manager' && !p.id.startsWith('7cb1c00f')) || /* not a logist: a second account */ (p.role === 'admin' && leads(p.id) > 0)), work: [
          { label: 'Заявки у перевозчика', href: '/dashboard/pipeline', tone: 'wait', icon: ClipboardList, since: 'От', spent: 'ждут', boxes: asked, requests: true },
          job('Взять упак. лист', '/dashboard/packing', 'act', Package, listed.filter(s => needs.get(s.id)!.list !== 'have' && !needs.get(s.id)!.invoice)),
          job('Перевозки в работе', '/dashboard/shipments', 'ok', Ship, cargo),
        ] },
      { key: 'accountant', title: 'Бухгалтерия', does: 'Договоры с клиентами', icon: FileSignature, color: '#8b5cf6',
        people: desks(p => PAY.some(id => p.id.startsWith(id))), work: [
          job('Сделать договор', '/dashboard/contracts', 'act', FileSignature, toRussia.filter(s => contractStage(s) === 'todo' && !s.contract && !s.contract_at && needs.get(s.id)!.done)),
          job('Ждём подпись', '/dashboard/contracts', 'wait', FileSignature, toRussia.filter(s => contractStage(s) === 'wait')),
          job('Подписаны', '/dashboard/contracts', 'ok', FileSignature, toRussia.filter(s => contractStage(s) === 'signed')),
        ] },
      { key: 'declarant', title: 'Декларанты', does: 'Инвойсы, декларации', icon: Scale, color: '#f59e0b',
        people: desks(p => p.role === 'declarant'), work: [
          job('Сделать инвойс', '/dashboard/packing', 'act', Scale, listed.filter(s => needs.get(s.id)!.list === 'have' && !needs.get(s.id)!.invoice)),
          job('Сделать декларацию', '/dashboard/customs', 'act', Scale, open.filter(s => s.declarant_request_at && !s.declaration_at), 'Запрос', s => s.declarant_request_at),
          job('На таможне', '/dashboard/customs', 'wait', Stamp, customs, 'С', s => s.arrival_date ?? s.customs_date),
        ] },
      { key: 'pay', title: 'Оплата', does: 'Деньги от клиентов', icon: Wallet, color: '#0ea5e9',
        people: desks(p => PAY.some(id => p.id.startsWith(id))), work: [
          job('Пришёл, не оплачен', '/dashboard/finance/shipments', 'act', Wallet, atBorder.filter(s => !isPaid(s)), 'Пришёл', s => s.arrival_date ?? s.customs_date),
          job('Едет, не оплачен', '/dashboard/finance/shipments', 'wait', Wallet, active.filter(s => !atBorder.includes(s) && !isPaid(s))),
          job('Оплачены', '/dashboard/finance/shipments', 'ok', Wallet, active.filter(isPaid)),
        ] },
      { key: 'auto', title: 'Автоперевозка', does: 'От границы до клиента', icon: Truck, color: '#14b8a6',
        people: desks(p => p.role === 'auto'), work: [
          job('Найти машину', '/dashboard/auto', 'act', Hourglass, waiting, 'Выпущен', s => s.release_date),
          job('Ждут добро', '/dashboard/auto', 'wait', Stamp, active.filter(s => autoStage(s) === 'approve'), 'Выпущен', s => s.release_date),
          job('Машины в пути', '/dashboard/auto', 'ok', Truck, road, 'Выехал', s => s.truck_date),
        ] },
    ],
  }
}

const between = (a: string, b: string) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 86400000)) // days

// First name; a surname written first (…ов, …ева) is skipped.
const short = (name: string) => name.split(' ').find(w => !/(ов|ев|ин)а?$/i.test(w)) ?? name

// One person at a desk; the pile of paper on it grows with what the room still has to do.
function Desk({ person, color, paper }: { person: Person; color: string; paper: number }) {
  return (
    <div className="min-w-[56px] max-w-[84px] flex-1 text-center">
      <svg viewBox="0 0 84 76" className="h-14 w-full" aria-hidden="true">
        <rect x="24" y="30" width="36" height="32" rx="10" fill="#cbd5e1" />
        <path d="M20 66c0-17 9-25 22-25s22 8 22 25z" fill={color} />
        <circle cx="42" cy="24" r="15" fill="#fff" stroke={color} strokeWidth="2.5" />
        <text x="42" y="29.5" textAnchor="middle" fontSize="15" fontWeight="700" fill="#334155">{short(person.name)[0].toUpperCase()}</text>
        <rect x="29" y="46" width="26" height="17" rx="2.5" fill="#475569" /><circle cx="42" cy="54.5" r="2" fill="#94a3b8" />
        {Array.from({ length: paper }, (_, i) => <rect key={i} x={63 + (i % 2)} y={60 - i * 3} width="15" height="2.4" rx=".8" fill="#fff" stroke="#94a3b8" strokeWidth=".6" />)}
        <rect x="2" y="63" width="80" height="5" rx="2" fill="#94a3b8" /><path d="M9 68v8M75 68v8" stroke="#94a3b8" strokeWidth="3" />
      </svg>
      <p className="truncate text-[11px] font-medium leading-4 tracking-tight text-slate-800" title={person.name}>{short(person.name)}</p>
      <p className="h-4 truncate text-[11px] leading-4 tabular-nums text-slate-500">{person.busy}</p>
    </div>
  )
}

// «Офис» on the overview: the cargo's way on top, under it the departments — who sits there and what is on their desks.
export function Office() {
  const [office, setOffice] = useState<Office | null | undefined>()
  const [stop, setStop] = useState<Stop | null>(null)
  const reload = () => { load().then(setOffice) }
  useEffect(reload, [])
  if (office === null) return null
  if (!office) return <div className="skeleton h-[420px] w-full rounded-2xl" />

  return (
    <section className="rounded-2xl bg-slate-100 p-2" aria-label="Офис">
      <h2 className="px-2 pb-2 pt-1.5 font-heading text-[14px] font-semibold text-slate-900">Как работает компания</h2>

      <div className="overflow-x-auto rounded-xl bg-white shadow-sm">
        <div className="relative flex min-w-[760px] px-2 py-4">
          <style>{'@keyframes office-road{from{left:6%}to{left:94%}}'}</style>
          <div className="absolute inset-x-[6%] top-[35px] h-0.5 bg-slate-200" aria-hidden="true" />
          <div className="absolute top-[31px] h-2.5 w-5 -translate-x-1/2 animate-[office-road_14s_linear_infinite] rounded-[3px] bg-indigo-500 motion-reduce:hidden" aria-hidden="true" />
          {office.stops.map(s => (
            <button key={s.label} type="button" onClick={() => setStop(s)} className="flex flex-1 flex-col items-center rounded-xl hover:[&>span:last-child]:text-slate-900">
              <span className="relative flex size-10 items-center justify-center rounded-full bg-slate-100 text-slate-600 ring-4 ring-white"><s.icon className="size-[18px]" aria-hidden="true" /></span>
              <span className="mt-1.5 text-[17px] font-bold leading-5 tabular-nums text-slate-900 font-heading">{s.boxes.length}</span>
              <span className="px-1 text-center text-[12px] leading-4 text-slate-500">{s.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {office.rooms.map(r => {
          const act = r.work.reduce((t, w) => t + (w.tone === 'act' ? w.boxes.length : 0), 0)
          return (
            <div key={r.key} className="flex min-w-0 flex-col rounded-xl bg-white p-2 shadow-sm">
              <div className="flex items-center gap-2.5 px-1.5 pb-2 pt-1">
                <r.icon className="size-[18px] shrink-0 text-slate-500" aria-hidden="true" />
                <div className="min-w-0">
                  <h3 className="truncate text-[14px] font-semibold leading-5 text-slate-900">{r.title}</h3>
                  <p className="truncate text-[12px] leading-4 text-slate-500">{r.does}</p>
                </div>
              </div>
              <div className="flex justify-center overflow-x-auto rounded-lg bg-slate-100 px-1 pb-1.5 pt-3">
                {r.people.length ? r.people.map(p => <Desk key={p.name} person={p} color={r.color} paper={Math.min(8, Math.ceil(act / 3))} />)
                  : <p className="py-10 text-[13px] text-slate-500">Никого нет</p>}
              </div>
              <ul className="mt-1.5">
                {r.work.map(w => { const n = w.boxes.length; return (
                  <li key={w.label}>
                    <button type="button" onClick={() => setStop(w)} className="flex min-h-9 w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left text-[13px] leading-4 hover:bg-slate-100">
                      <span className={cn('size-2 shrink-0 rounded-full', n ? DOT[w.tone] : 'bg-slate-300')} aria-hidden="true" />
                      <span className={cn('min-w-0 flex-1', n ? 'text-slate-800' : 'text-slate-500')}>{w.label}</span>
                      <b className={cn('tabular-nums', n ? 'text-slate-900' : 'font-medium text-slate-400')}>{n}</b>
                    </button>
                  </li>
                ) })}
              </ul>
            </div>
          )
        })}
      </div>
      <p className="flex flex-wrap gap-x-4 gap-y-1 px-2 pb-1 pt-2.5 text-[12px] text-slate-500">
        {([['act', 'надо сделать'], ['wait', 'ждём'], ['ok', 'в работе']] as const).map(([tone, text]) => <span key={tone} className="flex items-center gap-1.5"><span className={cn('size-2 rounded-full', DOT[tone])} aria-hidden="true" />{text}</span>)}
      </p>

      {stop && <StopDialog stop={stop} onClose={() => setStop(null)} onChanged={() => { setStop(null); reload() }} />}
    </section>
  )
}
