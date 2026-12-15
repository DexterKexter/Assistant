'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, Coins, HandCoins, Stamp, Truck } from 'lucide-react'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import { createClient } from '@/lib/supabase/client'
import { useProfile } from '@/lib/useProfile'
import { FinanceTabs } from '@/components/finance-tabs'
import { PageHeader } from '@/components/page-header'
import { StatCard } from '@/components/stat-card'
import { FilterTabs } from '@/components/filter-bar'
import { MonthlyChart, OperationRows, OP_COLS, booked, type OpRow } from '@/components/operation-list'
import { OperationPopup } from '@/components/operation-popup'
import { money, totalsByCurrency, withMovements, type Account } from '@/lib/accounts'
import { cpKey } from '@/lib/counterparties'
import { paidUsd, reachedBorder, supplierDebt } from '@/lib/supplier-debt'
import { CUSTOMS_CATEGORY, customsDebt } from '@/lib/customs-debt'
import { loadReleased } from '../customs/debt'

type Tx = OpRow & { shipment_id: string | null; shipment_usd: number | null }
type Ship = {
  id: string; client_id: string | null; client: { name: string } | null; carrier_id: string | null; price: number | null; delivery_cost: number | null
  departure_date: string | null; arrival_date: string | null; customs_date: string | null; delivery_date: string | null; is_completed: boolean | null
}
type Owed = { key: string; name: string; sum: number; href: string }
type Data = { accounts: Account[]; txs: Tx[]; ships: Ship[]; carriers: { id: string; name: string }[]; customs: { debt: number; noAmount: number } | null }

const usd = (n: number) => `$${Math.round(n).toLocaleString('ru-RU')}`

// The database returns at most 1000 rows per request: read page by page. A failed page fails the whole screen —
// a debt counted from half of the rows would look real.
async function readAll<T>(table: string, cols: string): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await createClient().from(table).select(cols).order('id').range(from, from + 999)
    if (error) throw error
    out.push(...(data as unknown as T[]))
    if (data.length < 1000) return out
  }
}

async function load(): Promise<Data> {
  const [accounts, txs, ships, carriers, { data: seesCustoms }] = await Promise.all([
    readAll<Account>('accounts', '*'),
    readAll<Tx>('transactions', `${OP_COLS}, created_at, shipment_id, shipment_usd`),
    readAll<Ship>('shipments', 'id, client_id, client:clients(name), carrier_id, price, delivery_cost, departure_date, arrival_date, customs_date, delivery_date, is_completed'),
    readAll<{ id: string; name: string }>('carriers', 'id, name'),
    createClient().rpc('can_see_customs'),
  ])
  txs.sort((a, b) => b.date.localeCompare(a.date))
  // Customs money only for the people in customs_access, as on its own tab.
  const customsPaid = txs.filter(t => t.type === 'expense' && t.category === CUSTOMS_CATEGORY).map(t => ({ shipment_id: t.shipment_id, usd: paidUsd(t as never) }))
  return { accounts: withMovements(accounts, txs), txs, ships, carriers, customs: seesCustoms ? customsDebt(await loadReleased(), customsPaid) : null }
}

// Same rules as on «Перевозки»: loaded shipments with a price, minus the payments tied to them.
function clientDebts(ships: Ship[], txs: Tx[]): Owed[] {
  const paid = new Map<string, number>()
  for (const t of txs) if (t.type === 'income' && t.shipment_id) paid.set(t.shipment_id, (paid.get(t.shipment_id) ?? 0) + Number(t.shipment_usd ?? (t.currency === 'USD' ? t.amount : 0)))
  const by = new Map<string, Owed>()
  for (const s of ships) {
    const debt = s.departure_date && s.price != null ? Number(s.price) - (paid.get(s.id) ?? 0) : 0
    if (debt <= 0) continue
    const key = s.client_id ?? 'none'
    const row = by.get(key) ?? { key, name: s.client?.name ?? 'Без клиента', sum: 0, href: '/dashboard/finance/shipments' }
    row.sum += debt
    by.set(key, row)
  }
  return [...by.values()].sort((a, b) => b.sum - a.sum)
}

// Same rules as on «Поставщики»; `sum` is the current debt (reached the KZ border).
function supplierDebts({ ships, txs, carriers }: Data): Owed[] {
  return carriers.map(c => {
    const name = cpKey({ counterparty: c.name, client: null })
    const paid = txs.filter(t => t.type === 'expense' && cpKey(t) === name).reduce((s, t) => s + paidUsd(t as never), 0)
    const { current } = supplierDebt(ships.filter(s => s.carrier_id === c.id).map(s => ({ delivery_cost: s.delivery_cost, reachedBorder: reachedBorder(s) })), paid)
    return { key: c.id, name: c.name, sum: current, href: `/dashboard/finance/suppliers/${c.id}` }
  }).sort((a, b) => b.sum - a.sum)
}

const total = (rows: { sum: number }[]) => rows.reduce((t, r) => t + r.sum, 0)
const card = 'overflow-hidden rounded-2xl border border-slate-200/70 bg-white'

// Slice colours, checked for colour blindness in this order; «Остальные» is always gray.
const SLICES = ['#4f46e5', '#0d9488', '#f59e0b', '#db2777', '#0284c7']
const REST = '#cbd5e1'

// Who the debt consists of: a ring with the total inside, the five biggest and everybody else named beside it.
function DebtPie({ title, rows, href, empty }: { title: string; rows: Owed[]; href: string; empty: string }) {
  const owing = rows.filter(r => r.sum > 0)
  const all = total(owing)
  const rest = owing.slice(SLICES.length)
  const slices = [
    ...owing.slice(0, SLICES.length).map((r, i) => ({ ...r, color: SLICES[i] })),
    ...(rest.length ? [{ key: 'rest', name: `Остальные · ${rest.length}`, sum: total(rest), href, color: REST }] : []),
  ]
  const share = (n: number) => { const p = (n / all) * 100; return p < 1 ? '<1%' : `${Math.round(p)}%` }
  return (
    <section className={card}>
      <Heading title={title} href={href} />
      {slices.length === 0 ? <p className="px-4 py-10 text-center text-[13px] text-slate-500">{empty}</p> : (
        <div className="flex flex-col items-center gap-2 p-4 sm:flex-row sm:gap-4 lg:flex-col xl:flex-row">
          <div className="relative size-[180px] shrink-0">
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="font-heading text-[17px] font-bold tabular-nums text-slate-900">{usd(all)}</span>
              <span className="text-[12px] text-slate-500">всего</span>
            </div>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart accessibilityLayer={false}>
                <Pie data={slices} dataKey="sum" nameKey="name" innerRadius={62} outerRadius={88} startAngle={90} endAngle={-270} stroke="#fff" strokeWidth={2} isAnimationActive={false}>
                  {slices.map(r => <Cell key={r.key} fill={r.color} />)}
                </Pie>
                <Tooltip wrapperStyle={{ zIndex: 10 }} contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12 }} formatter={v => `${usd(Number(v))} · ${share(Number(v))}`} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <ul className="w-full min-w-0 flex-1">
            {slices.map(r => (
              <li key={r.key}><Link href={r.href} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-[13px] hover:bg-slate-50">
                <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: r.color }} aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate text-slate-700">{r.name}</span>
                <span className="shrink-0 font-semibold tabular-nums text-slate-900">{usd(r.sum)}</span>
                <span className="w-9 shrink-0 text-right text-[12px] tabular-nums text-slate-500">{share(r.sum)}</span>
              </Link></li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

const Heading = ({ title, href }: { title: string; href: string }) => (
  <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
    <h2 className="truncate text-[13px] font-semibold text-slate-900">{title}</h2>
    <Link href={href} className="flex shrink-0 items-center gap-1 text-[12px] font-medium text-slate-500 hover:text-slate-900">Все<ArrowRight className="size-3.5" aria-hidden="true" /></Link>
  </div>
)

// Финансы → Сводка: money, debts and movement on one screen, for admins (the director is one). Every figure is
// counted by the same rule as on its own tab; currencies are never added together.
export default function FinanceSummaryPage() {
  const { profile, loading } = useProfile()
  const [data, setData] = useState<Data | null>(null)
  const [failed, setFailed] = useState(false)
  const [currency, setCurrency] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const admin = profile?.role === 'admin'

  const reload = () => { load().then(d => { setData(d); setFailed(false) }, e => { console.error('finance summary', e); setFailed(true) }) }
  useEffect(() => { if (admin) reload() }, [admin])

  if (!loading && !admin) return (
    <div className="space-y-5 pb-6"><FinanceTabs /><p className="py-14 text-center text-[14px] text-slate-500">Нет доступа к этому разделу.</p></div>
  )
  if (!data) return (
    <div className="space-y-5 pb-6">
      <FinanceTabs />
      <PageHeader title="Сводка" subtitle="Деньги, долги и движение" />
      {failed
        ? <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-600">Не удалось загрузить данные. Обновите страницу.</p>
        : <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{[...Array(6)].map((_, i) => <div key={i} className="skeleton h-[72px] rounded-2xl" />)}</div>}
    </div>
  )

  const clients = clientDebts(data.ships, data.txs)
  const suppliers = supplierDebts(data)
  const balances = totalsByCurrency(data.accounts)
  const currencies = [...new Set([...balances.map(([c]) => c), ...data.txs.map(t => booked(t).currency)])]
  const chartCurrency = currency ?? (data.txs[0] ? booked(data.txs[0]).currency : currencies[0])

  // What makes the debts above wrong until somebody fills it in.
  const loaded = data.ships.filter(s => s.departure_date)
  const unpriced = loaded.filter(s => s.price == null).length
  const loose = data.txs.filter(t => t.type === 'income' && !t.shipment_id).length
  const supplierNames = new Set(data.carriers.map(c => cpKey({ counterparty: c.name, client: null })))
  const gaps = [
    unpriced > 0 && { text: `Без цены клиенту: ${unpriced} из ${loaded.length} перевозок — их долга в сумме нет`, href: '/dashboard/finance/shipments' },
    loose > 0 && { text: `Приходов без перевозки: ${loose} — долг клиентов на них не уменьшен`, href: '/dashboard/finance' },
    !data.txs.some(t => t.type === 'expense' && supplierNames.has(cpKey(t))) && { text: 'Оплат поставщикам не записано — их долг показан за всё время', href: '/dashboard/finance/suppliers' },
    !!data.customs?.noAmount && { text: `Растаможка без суммы: ${data.customs.noAmount} — в долг не вошли`, href: '/dashboard/finance/customs' },
  ].filter(g => !!g)

  return (
    <div className="space-y-5 pb-6">
      <FinanceTabs />
      <PageHeader title="Сводка" subtitle="Деньги, долги и движение" />

      <section className="space-y-2">
        <h2 className="text-[13px] font-semibold text-slate-900">Деньги на счетах</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {balances.map(([c, sum]) => (
            <StatCard key={c} icon={Coins} label={c} value={money(sum, c)} hint={data.accounts.filter(a => !a.archived_at && a.currency === c).map(a => a.name).join(', ')} />
          ))}
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-[13px] font-semibold text-slate-900">Долги</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <StatCard icon={HandCoins} label="Нам должны клиенты" value={usd(total(clients))} />
          <StatCard icon={Truck} label="Мы должны поставщикам" value={usd(total(suppliers))} />
          {data.customs && <StatCard icon={Stamp} label="Мы должны за растаможку" value={usd(data.customs.debt)} />}
        </div>
      </section>

      {gaps.length > 0 && (
        <section className="rounded-2xl bg-slate-100 p-4">
          <h2 className="text-[13px] font-semibold text-slate-900">Долги пока неточные</h2>
          <ul className="mt-2 space-y-1">
            {gaps.map(g => (
              <li key={g.text}><Link href={g.href} className="flex items-start gap-2 py-0.5 text-[13px] text-slate-600 hover:text-slate-900">
                <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />{g.text}
              </Link></li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid items-start gap-3 lg:grid-cols-2">
        <DebtPie title="Кто должен нам" rows={clients} href="/dashboard/finance/shipments" empty="Долгов нет" />
        <DebtPie title="Кому должны мы" rows={suppliers} href="/dashboard/finance/suppliers" empty="Долгов нет" />
      </div>

      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[13px] font-semibold text-slate-900">Приход и расход</h2>
          <FilterTabs label="Валюта" value={chartCurrency} onChange={setCurrency} options={currencies.map(c => ({ key: c, label: c }))} />
        </div>
        <MonthlyChart rows={data.txs} currency={chartCurrency} />
      </section>

      <section className={card}>
        <Heading title="Последние операции" href="/dashboard/finance" />
        {data.txs.length ? <OperationRows rows={data.txs.slice(0, 5)} onOpen={setOpenId} /> : <p className="px-4 py-10 text-center text-[13px] text-slate-500">Операций пока нет</p>}
      </section>

      {openId && <OperationPopup id={openId} onClose={() => setOpenId(null)} onChanged={reload} />}
    </div>
  )
}
