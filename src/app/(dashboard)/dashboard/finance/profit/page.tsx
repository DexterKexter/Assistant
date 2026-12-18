'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Banknote, CalendarDays, ChevronDown, Container, HandCoins, ReceiptText, Ship as ShipIcon, TrendingUp, UserRound } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useProfile } from '@/lib/useProfile'
import { useShipmentModal } from '@/lib/shipment-modal'
import { FinanceTabs } from '@/components/finance-tabs'
import { OperationPopup } from '@/components/operation-popup'
import { PageHeader } from '@/components/page-header'
import { StatCard } from '@/components/stat-card'
import { Chip, type ChipTone } from '@/components/chip'
import { FilterBar, FilterTabs, SearchInput } from '@/components/filter-bar'
import { cpKey } from '@/lib/counterparties'
import { money as inCurrency } from '@/lib/accounts'
import { flowBalance, flowKind, flowUsd, isFlow, monthFlows, priceEstimator, truckEstimator, profitCost, profitGap, profitState, type Flow, type MonthFlow, type ProfitShipment, type ProfitState, type Route } from '@/lib/profit'
import { cn, fmtDate } from '@/lib/utils'

type Ship = ProfitShipment & Route & {
  guess: { price: number | null; delivery_cost: number | null; truck_cost: number | null } // what containers like it cost
  destination_city: string | null; truck_date: string | null
  id: string; container_number: string | null; client: { name: string } | null; customs_cost: number | null
  departure_date: string; arrival_date: string | null; delivery_date: string | null; is_completed: boolean | null
}
type Tx = Omit<Flow, 'supplier'> & { id: string; description: string | null; shipment_id: string | null; client_id: string | null; counterparty: string | null; client: { name: string } | null }
type Data = { ships: Ship[]; ops: (Tx & Flow)[]; flows: Map<string, MonthFlow> }

const usd = (n: number) => `${n < 0 ? '−' : ''}$${Math.abs(Math.round(n)).toLocaleString('ru-RU')}`

async function load(): Promise<Data> {
  const db = createClient()
  // Every loaded container. The database returns at most 1000 rows per request: read page by page.
  const ships: Ship[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from('shipments').select('id, container_number, origin, destination_station, destination_city, container_size, client:clients(name), price, delivery_cost, customs_cost, truck_cost, truck_date, additional_cost, departure_date, arrival_date, delivery_date, is_completed')
      .not('departure_date', 'is', null).order('departure_date', { ascending: false }).order('id').range(from, from + 999)
    if (error) throw error
    ships.push(...(data as unknown as Ship[]))
    if (data.length < 1000) break
  }
  const txs: Tx[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from('transactions').select('id, description, date, type, amount, currency, account_amount, shipment_usd, category, counterparty, shipment_id, client_id, client:clients(name), account:accounts(currency)')
      .order('date', { ascending: false }).order('id').range(from, from + 999)
    if (error) throw error
    txs.push(...(data as unknown as Tx[]))
    if (data.length < 1000) break
  }
  const carriers = await db.from('carriers').select('name')
  if (carriers.error) throw carriers.error
  const paid = new Map<string, number>()
  for (const t of txs) if (t.type === 'income' && t.shipment_id) paid.set(t.shipment_id, (paid.get(t.shipment_id) ?? 0) + Number(t.shipment_usd ?? (t.currency === 'USD' ? t.amount : 0)))
  // Customs by the weight grid: the price fixed at release, or today's grid price while the container is on its way.
  // No weight or no grid row for it → the card's «Растаможка» stands in.
  const charge = new Map<string, number>()
  for (let i = 0; i < ships.length; i += 500) { // in portions: an answer is capped at 1000 rows too
    const { data: est } = await db.rpc('customs_estimates', { ids: ships.slice(i, i + 500).map(x => x.id) })
    for (const e of (est as { id: string; amount: number }[] | null) ?? []) charge.set(e.id, Number(e.amount))
  }
  const guess = priceEstimator(ships), truck = truckEstimator(ships)
  const suppliers = new Set(carriers.data!.map(c => cpKey({ counterparty: c.name, client: null })))
  const ops = txs.filter(isFlow).map(x => ({ ...x, supplier: suppliers.has(cpKey(x)) }))
  return {
    ops, flows: monthFlows(ops),
    ships: ships.map(x => ({ ...x, customs: charge.get(x.id) ?? x.customs_cost, paid: paid.get(x.id) ?? 0,
      // A truck is forecast only while the container is still to be delivered: a delivered one without a truck price had no truck.
      guess: { ...guess(x), truck_cost: x.truck_cost || x.delivery_date || x.is_completed ? null : truck(x) } })),
  }
}

const stage = (s: Ship): { label: string; tone: ChipTone } =>
  s.delivery_date || s.is_completed ? { label: 'Доставлен', tone: 'green' } : s.arrival_date ? { label: 'На границе', tone: 'amber' } : { label: 'В пути', tone: 'indigo' }
// An empty money cell is a pale dash, as in the other finance tables.
// Type scale of this page — three steps, nothing in between:
//   strong — what the row is and what it earned (container number, margin, totals): 13 px semibold, slate-900
//   body   — everything read along the row (client, price, every cost): 13 px regular, slate-700
//   note   — second lines and captions: 12 px regular, slate-500
// A month card's header speaks StatCard's language (white icon square, Manrope): month 16 px bold over a note;
// revenue and costs 15 px semibold slate-600, profit — the one number the card is about — 18 px bold slate-900.
// Column headers are FilterBar-grade 12 px medium slate-500; an empty value is a pale dash.
const strong = 'font-semibold text-slate-900', body = 'font-normal text-slate-700', note = 'text-[12px] font-normal text-slate-500'
const plural = (n: number, one: string, few: string, many: string) => (n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many)
const containers = (n: number) => plural(n, 'контейнер', 'контейнера', 'контейнеров')
const money = (n: number | null) => (n == null ? <span className="text-slate-300">—</span> : usd(n))
// Cost columns from laptops up; «Доп.» and the loading date only where there is room.
const wide = 'hidden lg:table-cell', extra = 'hidden xl:table-cell', dateCol = 'hidden 2xl:table-cell'
// The client always has its own column from tablets up; under the number only on phones.
const clientCol = 'hidden md:table-cell'

// Money of one container. Missing prices are filled with the guess from past containers like it (approx = true);
// null when even a guess is impossible.
function calc(s: Ship) {
  const revenue = s.price ?? s.guess.price, delivery = s.delivery_cost || s.guess.delivery_cost
  if (revenue == null || !delivery) return null
  return { revenue, cost: profitCost({ ...s, delivery_cost: delivery, truck_cost: s.truck_cost || s.guess.truck_cost }), approx: profitState(s) === 'unknown' || !!s.guess.truck_cost }
}
// A guessed amount is paler and wears «≈», so it is never read as a recorded one.
const approx = (real: number | null, guess?: number | null) =>
  real != null ? usd(real) : guess ? <span className="text-slate-400" title="Примерно, по похожим контейнерам">≈ {usd(guess)}</span> : money(null)

const STAGES = ['В пути', 'На границе', 'Доставлен'] as const

const monthName = (ym: string) => new Date(ym + '-01').toLocaleString('ru-RU', { month: 'long', year: 'numeric' }).replace(' г.', '')
const FLOW_LABELS = { clients: 'От клиента', suppliers: 'Поставщику', customs: 'Растаможка', truck: 'Авто', other: 'Прочее' }
const FLOW_TONES: Record<keyof typeof FLOW_LABELS, ChipTone> = { clients: 'green', suppliers: 'indigo', customs: 'amber', truck: 'amber', other: 'gray' }

// Real money of one month: the header says what came in, what went out and what is left; the operations open on click.
function MoneyCard({ ym, m, ops, open, onOpen }: { ym: string; m: MonthFlow; ops: (Tx & Flow)[]; open: boolean; onOpen: (id: string) => void }) {
  const [opened, setOpened] = useState(open)
  const [shown, setShown] = useState<string[]>([]) // opened clients
  // One row per client or payee: incomes first, then expenses, the biggest first; its operations open on click.
  const groups = [...Map.groupBy(ops, o => `${o.type}|${cpKey(o)}`)]
    .map(([key, list]) => ({ key, list, sum: list.reduce((s, o) => s + (flowUsd(o) ?? 0), 0) })).sort((a, b) => a.list[0].type.localeCompare(b.list[0].type) * -1 || b.sum - a.sum)
  const out = m.suppliers + m.customs + m.truck + m.other
  const parts = ([['поставщикам', m.suppliers], ['растаможка', m.customs], ['авто', m.truck], ['прочее', m.other]] as const).filter(([, v]) => v > 0).map(([l, v]) => `${l} ${usd(v)}`)
  return (
    <details open={opened} onToggle={e => setOpened(e.currentTarget.open)} className="group rounded-2xl bg-slate-100 open:pb-3">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-3 p-4 [&::-webkit-details-marker]:hidden">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white text-slate-600 shadow-sm"><CalendarDays className="size-[18px]" aria-hidden="true" /></div>
        <div className="mr-auto min-w-0">
          <p className="font-heading text-[16px] font-bold leading-tight tracking-tight text-slate-900 first-letter:uppercase">{monthName(ym)}</p>
          <p className={cn('mt-0.5', note)}>{groups.length} {plural(groups.length, 'контрагент', 'контрагента', 'контрагентов')} · {ops.length} {plural(ops.length, 'операция', 'операции', 'операций')}</p>
        </div>
        <dl className="order-last grid w-full grid-cols-3 gap-3 lg:order-none lg:flex lg:w-auto lg:gap-0 lg:divide-x lg:divide-slate-200">
          {([['Получено', HandCoins, m.clients], ['Оплачено', ReceiptText, out], ['Остаток', TrendingUp, m.clients - out]] as const).map(([label, Icon, value], k) => (
            <div key={label} className="lg:w-[148px] lg:px-4 lg:text-right">
              <dt className="flex items-center gap-1.5 text-[12px] font-medium text-slate-500 lg:justify-end"><Icon className="size-3.5" aria-hidden="true" />{label}</dt>
              <dd className={cn('mt-0.5 whitespace-nowrap font-heading leading-6 tracking-tight tabular-nums', k < 2 ? 'text-[15px] font-semibold text-slate-600' : 'text-[18px] font-bold text-slate-900', value < 0 && 'text-red-600')}>{usd(value)}</dd>
            </div>
          ))}
        </dl>
        <ChevronDown className="size-5 shrink-0 text-slate-400 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      {opened && (
        <div className="mx-3 overflow-hidden rounded-xl bg-white">
          {(parts.length > 0 || m.skipped > 0) && <p className={cn('border-b border-slate-100 px-4 py-2.5', note)}>Оплачено: {[...parts, ...(m.skipped > 0 ? [`${m.skipped} не в долларах — в суммы не вошли`] : [])].join(' · ')}</p>}
          <table className="w-full table-fixed text-[13px]">
            <colgroup><col className="w-[104px]" /><col /><col className="hidden w-[130px] md:table-column" /><col className="hidden w-[140px] lg:table-column" /><col className="w-[110px]" /></colgroup>
            <thead className="max-md:hidden">
              <tr className="border-b border-slate-100 text-[12px] text-slate-500 [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-medium">
                <th className="!pl-4 text-left">Операций</th><th className="text-left">От кого / кому</th><th className="hidden text-left md:table-cell">Вид</th>
                <th className="hidden text-right lg:table-cell" title="Сумма в валюте операции">Сумма</th><th className="!pr-4 text-right">В долларах</th>
              </tr>
            </thead>
            {groups.map(g => {
              const o1 = g.list[0], kind = flowKind(o1), on = shown.includes(g.key), sign = o1.type === 'expense' ? '−' : '+'
              const sums = [...Map.groupBy(g.list, o => o.currency)].map(([c, l]) => inCurrency(l.reduce((s, o) => s + Number(o.amount), 0), c)).join(' + ')
              return (
                <tbody key={g.key} className="divide-y divide-slate-100 border-t border-slate-100 first:border-t-0">
                  <tr onClick={() => setShown(on ? shown.filter(k => k !== g.key) : [...shown, g.key])} aria-expanded={on} className="cursor-pointer hover:bg-slate-50/70">
                    <td className={cn('whitespace-nowrap py-3 pl-4 pr-3 tabular-nums', note)}><ChevronDown className={cn('mr-1.5 inline size-4 text-slate-400 transition-transform', on && 'rotate-180')} aria-hidden="true" />{g.list.length}</td>
                    <td className="px-3">
                      <div className="flex items-center gap-2">
                        <p className={cn('truncate', strong)}>{o1.counterparty || o1.client?.name || 'Без названия'}</p>
                        {/* The client's profile: its shipments, payments and debt. */}
                        {o1.client_id && (
                          <Link href={`/dashboard/clients/${o1.client_id}`} onClick={e => e.stopPropagation()} title="Открыть профиль клиента" aria-label={`Профиль клиента ${o1.client?.name ?? ''}`}
                            className="flex h-6 shrink-0 items-center gap-1 rounded-md bg-slate-100 px-1.5 text-[11px] font-medium text-slate-600 hover:bg-slate-200 hover:text-slate-900">
                            <UserRound className="size-3.5" aria-hidden="true" /><span className="max-md:hidden">Профиль</span>
                          </Link>
                        )}
                      </div>
                    </td>
                    <td className="hidden px-3 md:table-cell"><Chip tone={FLOW_TONES[kind]}>{FLOW_LABELS[kind]}</Chip></td>
                    <td className={cn('hidden whitespace-nowrap px-3 text-right tabular-nums lg:table-cell', body)}>{sums}</td>
                    <td className={cn('whitespace-nowrap pl-3 pr-4 text-right tabular-nums', strong, sign === '−' && 'text-red-600')}>{g.list.every(o => flowUsd(o) == null) ? <span className="font-normal text-slate-300" title="Валюта не переводится в доллары">—</span> : `${sign}${usd(g.sum)}`}</td>
                  </tr>
                  {on && g.list.map(o => {
                    const v = flowUsd(o)
                    return (
                      <tr key={o.id} onClick={() => onOpen(o.id)} className="cursor-pointer bg-slate-50/60 hover:bg-slate-100/70">
                        <td className={cn('whitespace-nowrap py-2 pl-4 pr-3 tabular-nums', note)}>{fmtDate(o.date)}</td>
                        <td className="px-3"><p className={cn('truncate', note)}>{o.description || '—'}</p></td>
                        <td className="hidden md:table-cell" />
                        <td className={cn('hidden whitespace-nowrap px-3 text-right tabular-nums lg:table-cell', note)}>{inCurrency(o.amount, o.currency)}</td>
                        <td className={cn('whitespace-nowrap pl-3 pr-4 text-right tabular-nums', body)}>{v == null ? <span className="text-slate-300">—</span> : `${sign}${usd(v)}`}</td>
                      </tr>
                    )
                  })}
                </tbody>
              )
            })}
          </table>
        </div>
      )}
    </details>
  )
}

// One card per loading month: the header says what the month brought, the containers open on click.
// Native <details>; the rows are rendered only while the card is open — there are two thousand of them.
function MonthCard({ ym, list, open, onOpen }: { ym: string; list: Ship[]; open: boolean; onOpen: (id: string) => void }) {
  const [opened, setOpened] = useState(open)
  const [search, setSearch] = useState('')
  const [st, setSt] = useState<'all' | typeof STAGES[number]>('all')
  const sums = list.map(calc).filter(c => c != null), guessed = sums.filter(c => c.approx).length, gaps = list.length - sums.length
  const revenue = sums.reduce((t, c) => t + c.revenue, 0), cost = sums.reduce((t, c) => t + c.cost, 0)
  const q = search.trim().toLowerCase(), pre = guessed ? '≈ ' : ''
  const rows = list.filter(s => (st === 'all' || stage(s).label === st) && (!q || [s.container_number, s.client?.name].some(v => v?.toLowerCase().includes(q))))
  return (
    <details open={opened || open} onToggle={e => setOpened(e.currentTarget.open)} className="group rounded-2xl bg-slate-100 open:pb-3">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-3 p-4 [&::-webkit-details-marker]:hidden">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white text-slate-600 shadow-sm"><CalendarDays className="size-[18px]" aria-hidden="true" /></div>
        <div className="mr-auto min-w-0">
          <p className="font-heading text-[16px] font-bold leading-tight tracking-tight text-slate-900 first-letter:uppercase">{monthName(ym)}</p>
          <p className={cn('mt-0.5', note)}>{list.length} {containers(list.length)}{guessed > 0 && ` · ${guessed} примерно`}{gaps > 0 && ` · ${gaps} без цен`}</p>
        </div>
        {sums.length > 0 && (
          // Fixed-width figures: the three numbers stand in the same place on every card, so months compare by eye.
          <dl className="order-last grid w-full grid-cols-3 gap-3 lg:order-none lg:flex lg:w-auto lg:gap-0 lg:divide-x lg:divide-slate-200">
            {([['Выручка', Banknote, revenue], ['Затраты', ReceiptText, cost], ['Прибыль', TrendingUp, revenue - cost]] as const).map(([label, Icon, value], k) => (
              <div key={label} className="lg:w-[148px] lg:px-4 lg:text-right">
                <dt className="flex items-center gap-1.5 text-[12px] font-medium text-slate-500 lg:justify-end"><Icon className="size-3.5" aria-hidden="true" />{label}</dt>
                <dd className={cn('mt-0.5 whitespace-nowrap font-heading leading-6 tracking-tight tabular-nums', k < 2 ? 'text-[15px] font-semibold text-slate-600' : 'text-[18px] font-bold text-slate-900', value < 0 && 'text-red-600')}>{pre}{usd(value)}</dd>
              </div>
            ))}
          </dl>
        )}
        <ChevronDown className="size-5 shrink-0 text-slate-400 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      {(opened || open) && (
        <div className="mx-3 overflow-hidden rounded-xl bg-white">
          <FilterBar className="border-b border-slate-100 px-4 py-3">
            <FilterTabs label="Этап" value={st} onChange={setSt} options={[
              { key: 'all', label: 'Все', count: list.length },
              ...STAGES.map(k => ({ key: k, label: k, count: list.filter(s => stage(s).label === k).length })),
            ]} />
            <SearchInput value={search} onChange={setSearch} placeholder="Контейнер, клиент" />
          </FilterBar>
          {rows.length === 0 ? <p className="px-6 py-10 text-center text-[13px] font-medium text-slate-500">Ничего не найдено</p> : (
            <table className="w-full table-fixed text-[13px]">
          <colgroup>
            <col className="md:w-[200px] lg:w-[150px] xl:w-[200px]" /><col className="hidden w-[110px] 2xl:table-column" /><col className="hidden md:table-column" />
            <col className="hidden w-[110px] md:table-column lg:w-[96px] xl:w-[110px]" />
            <col className="hidden w-[122px] lg:table-column" /><col className="hidden w-[108px] lg:table-column xl:w-[116px]" /><col className="hidden w-[100px] lg:table-column" /><col className="hidden w-[90px] xl:table-column" />
            <col className="w-[150px] md:w-[120px] lg:w-[104px] xl:w-[120px]" />
          </colgroup>
          <thead className="max-md:hidden">
            <tr className="border-b border-slate-100 text-[12px] text-slate-500 [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-medium">
              <th className="!pl-4 text-left">Контейнер</th>
              <th className={cn('text-left', dateCol)}>Загрузка</th>
              <th className={cn('text-left', clientCol)}>Клиент</th>
              <th className="text-right">Цена</th>
              <th className={cn('text-right', wide)} title="Цена поставщика за доставку до Казахстана">Доставка до РК</th>
              <th className={cn('text-right', wide)}>Растаможка</th>
              <th className={cn('text-right', wide)} title="Доставка на авто до клиента">Авто</th>
              <th className={cn('text-right', extra)} title="Доп. расходы">Доп.</th>
              <th className="!pr-4 text-right">Маржа</th>
            </tr>
          </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map(s => {
                  const c = calc(s), margin = c ? c.revenue - c.cost : 0
                  const st = stage(s), client = s.client?.name || 'Без клиента'
                  const unknown = profitState(s) === 'unknown'
                  const paidNote = !unknown && s.paid > 0 && s.paid < s.price! ? `оплачено ${usd(s.paid)} из ${usd(s.price!)}` : null
                  const result = !c
                    ? <Chip tone="amber" className="align-middle">{profitGap(s)}</Chip>
                    : <span className={cn('max-md:text-[14px]', c.approx ? 'font-medium text-slate-500' : strong, margin < 0 && 'text-red-600')}>{c.approx && '≈ '}{usd(margin)}</span>
                  return (
              <tr key={s.id} onClick={() => onOpen(s.id)} className="cursor-pointer hover:bg-slate-50/70">
                <td className="py-3 pl-4 pr-2 md:px-4 md:py-2.5">
                  <div className="flex items-center gap-2.5">
                    <div className="hidden size-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500 md:flex lg:hidden xl:flex"><Container className="size-4" aria-hidden="true" /></div>
                    <div className="min-w-0">
                      <p className={cn('whitespace-nowrap tabular-nums max-md:text-[14px]', strong, !s.container_number && 'text-slate-400')}>{s.container_number || 'Без номера'}</p>
                      <p className={cn('mt-1 truncate md:hidden', note)}>{client}</p>
                      <Chip tone={st.tone} className="mt-0.5 max-md:hidden">{st.label}</Chip>
                    </div>
                  </div>
                </td>
                <td className={cn('whitespace-nowrap px-3 tabular-nums', body, dateCol)}>{fmtDate(s.departure_date)}</td>
                <td className={cn('px-3', clientCol)}>
                  <p className={cn('truncate', body)}>{client}</p>
                  {paidNote && <p className={cn('truncate', note)}>{paidNote}</p>}
                </td>
                <td className={cn('hidden whitespace-nowrap px-3 text-right tabular-nums md:table-cell', body)}>{approx(s.price, c?.revenue)}</td>
                <td className={cn('whitespace-nowrap px-3 text-right tabular-nums', body, wide)}>{approx(s.delivery_cost || null, s.guess.delivery_cost)}</td>
                <td className={cn('whitespace-nowrap px-3 text-right tabular-nums', body, wide)}>{s.customs == null && !unknown ? <Chip tone="amber" className="align-middle">нет суммы</Chip> : money(s.customs)}</td>
                <td className={cn('whitespace-nowrap px-3 text-right tabular-nums', body, wide)}>
                  {approx(s.truck_cost || null, s.guess.truck_cost)}
                  {!!s.additional_cost && <span className={cn('block xl:hidden', note)}>доп. {usd(s.additional_cost)}</span>}
                </td>
                <td className={cn('whitespace-nowrap px-3 text-right tabular-nums', body, extra)}>{money(s.additional_cost || null)}</td>
                <td className="whitespace-nowrap py-3 pl-2 pr-4 text-right tabular-nums md:py-2.5 md:pl-3">
                  {result}
                  <span className="mt-1 block md:hidden"><Chip tone={st.tone}>{st.label}</Chip></span>
                </td>
              </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      )}
    </details>
  )
}

// Финансы → Прибыль. Cards: this month's real money. «Движение денег» — real money month by month; «Прибыль по контейнерам» — the margin of every container. Admins only.
export default function ProfitPage() {
  const { profile, loading } = useProfile()
  const { openShipment } = useShipmentModal()
  const [data, setData] = useState<Data | null>(null)
  const [failed, setFailed] = useState(false)
  const [view, setView] = useState<'money' | 'ships'>('money')
  const [tab, setTab] = useState<'all' | ProfitState>('all') // every month is on screen by default
  const [search, setSearch] = useState('')
  const [opId, setOpId] = useState<string | null>(null)
  const [period, setPeriod] = useState<'month' | 'year'>('month') // what the cards add up
  const [pick, setPick] = useState('') // the chosen month or year; empty = the current one
  const [reload, setReload] = useState(0)
  const admin = profile?.role === 'admin'

  useEffect(() => { if (admin) load().then(setData, e => { console.error('profit', e); setFailed(true) }) }, [admin, reload])

  if (!loading && !admin) return (
    <div className="space-y-5 pb-6"><FinanceTabs /><p className="py-14 text-center text-[14px] text-slate-500">Нет доступа к этому разделу.</p></div>
  )
  const now = new Date().toISOString().slice(0, 7)
  const subtitle = 'Что получили и что оплатили'
  if (!data) return (
    <div className="space-y-5 pb-6">
      <FinanceTabs />
      <PageHeader title="Прибыль" subtitle={subtitle} />
      {failed
        ? <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-600">Не удалось загрузить данные. Обновите страницу.</p>
        : <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[...Array(4)].map((_, i) => <div key={i} className="skeleton h-[72px] rounded-2xl" />)}</div>}
    </div>
  )

  // The cards add up one month or one year: the current one unless another is chosen.
  const yms = [...new Set([now, ...data.flows.keys()])].sort().reverse()
  const periods = period === 'month' ? yms : [...new Set(yms.map(ym => ym.slice(0, 4)))]
  const sel = periods.includes(pick) ? pick : now.slice(0, period === 'month' ? 7 : 4)
  const cur = { clients: 0, suppliers: 0, customs: 0, truck: 0, other: 0, skipped: 0 }
  for (const [ym, m] of data.flows) if (ym.startsWith(sel)) for (const k of Object.keys(cur) as (keyof MonthFlow)[]) cur[k] += m[k]
  const cap = (s: string) => s.replace(/^./, c => c.toUpperCase())
  const skipped = [...data.flows.values()].reduce((n, m) => n + m.skipped, 0), unknown = data.ships.filter(s => profitState(s) === 'unknown').length
  const count = (st: ProfitState) => data.ships.filter(s => profitState(s) === st).length
  const q = search.trim().toLowerCase()
  const rows = data.ships.filter(s => (tab === 'all' || profitState(s) === tab) && (!q || [s.container_number, s.client?.name].some(v => v?.toLowerCase().includes(q))))
  const months = [...Map.groupBy(rows, s => s.departure_date.slice(0, 7))] // rows come newest first, so do the months
  const trucks = data.ships.filter(s => s.guess.truck_cost).length
  const noCustoms = data.ships.filter(s => profitState(s) !== 'unknown' && s.customs == null).length

  return (
    <div className="space-y-5 pb-6">
      <FinanceTabs />
      <PageHeader title="Прибыль" subtitle={subtitle} />

      <FilterBar>
        <FilterTabs label="Период" value={period} onChange={setPeriod} options={[{ key: 'month', label: 'Месяц' }, { key: 'year', label: 'Год' }]} />
        <select aria-label={period === 'month' ? 'Месяц' : 'Год'} value={sel} onChange={e => setPick(e.target.value)}
          className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-900 outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30">
          {periods.map(v => <option key={v} value={v}>{period === 'month' ? cap(monthName(v)) : `${v} год`}</option>)}
        </select>
      </FilterBar>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={HandCoins} label="Получено от клиентов" value={usd(cur.clients)} />
        <StatCard icon={ShipIcon} label="Оплачено поставщикам" value={usd(cur.suppliers)} />
        <StatCard icon={ReceiptText} label="Растаможка, авто, прочее" value={usd(cur.customs + cur.truck + cur.other)} />
        <StatCard icon={TrendingUp} label={period === 'month' ? 'Остаток за месяц' : 'Остаток за год'} value={usd(flowBalance(cur))} />
      </div>

      <FilterBar>
        <FilterTabs label="Вид" value={view} onChange={setView} options={[{ key: 'money', label: 'Движение денег' }, { key: 'ships', label: 'Прибыль по контейнерам' }]} />
      </FilterBar>

      {view === 'money' ? <>
        {data.flows.size === 0 && <p className="rounded-2xl bg-slate-100 px-6 py-14 text-center text-[14px] font-medium text-slate-500">Операций пока нет</p>}
        {[...data.flows].sort((a, b) => b[0].localeCompare(a[0])).map(([ym, m], i) => <MoneyCard key={ym} ym={ym} m={m} ops={data.ops.filter(o => o.date.startsWith(ym))} open={i === 0} onOpen={setOpId} />)}
      </> : <>
        <FilterBar>
          <FilterTabs label="Контейнеры" value={tab} onChange={setTab} options={[
            { key: 'all', label: 'Все', count: data.ships.length },
            { key: 'received', label: 'Оплачены', count: count('received') },
            { key: 'expected', label: 'Ждём оплату', count: count('expected') },
            { key: 'unknown', label: 'Без цен', count: count('unknown') },
          ]} />
          <SearchInput value={search} onChange={setSearch} placeholder="Контейнер, клиент" />
        </FilterBar>
        {rows.length === 0 && <p className="rounded-2xl bg-slate-100 px-6 py-14 text-center text-[14px] font-medium text-slate-500">{q ? 'Ничего не найдено' : 'Контейнеров нет'}</p>}

        {months.map(([ym, list], i) => <MonthCard key={ym} ym={ym} list={list} open={i === 0 || !!q} onOpen={openShipment} />)}
      </>}

      <section className={cn('rounded-2xl bg-slate-100 p-4 text-[13px] leading-relaxed', body)}>
        <h2 className={strong}>Как считается</h2>
        {view === 'money' ? (
          <ul className="mt-2 space-y-1">
            <li>Здесь реальные деньги из «Операций» по дате платежа, а не цены контейнеров. Из приходов считаются только с категорией «Оплата от клиента».</li>
            <li>Поставщикам — расходы, где контрагент есть в списке перевозчиков. Растаможка — расходы с категорией «Растаможка». Авто — расходы с категорией «Доставка» не поставщикам. Остальное — «Прочее».</li>
            <li>Всё в долларах; дирхамы переведены по 3,6725 за доллар.</li>
            {skipped > 0 && <li className="flex items-start gap-2"><span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />{skipped} операций в других валютах в суммы не вошли.</li>}
          </ul>
        ) : (
          <ul className="mt-2 space-y-1">
            <li>Маржа контейнера = цена клиенту − доставка до РК − растаможка − авто − доп. расходы. Растаможка — по сетке от веса.</li>
            {noCustoms > 0 && <li className="flex items-start gap-2"><span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />У {noCustoms} контейнеров нет суммы растаможки (нет веса или веса нет в сетке) — их маржа завышена на её сумму.</li>}
            {unknown > 0 && <li className="flex items-start gap-2"><span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />{unknown} контейнеров без цены клиенту или поставщика. Им подставлена примерная цена «≈» — середина цен контейнеров с тем же маршрутом и размером за три месяца до загрузки.</li>}
            {trucks > 0 && <li className="flex items-start gap-2"><span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />{trucks} контейнерам в пути подставлена примерная цена авто «≈» — середина цен авто за последние три месяца с того же погранперехода в тот же город. Где таких машин ещё не было, авто не посчитано.</li>}
          </ul>
        )}
      </section>
      {opId && <OperationPopup id={opId} onClose={() => setOpId(null)} onChanged={() => setReload(r => r + 1)} />}
    </div>
  )
}
