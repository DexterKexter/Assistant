'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { FileText, FileCheck2, FileClock, FileX2, ExternalLink } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { PageHeader } from '@/components/page-header'
import { StatCard } from '@/components/stat-card'
import { FilterBar, FilterTabs, SearchInput } from '@/components/filter-bar'
import { Chip } from '@/components/chip'
import { fmtDate } from '@/lib/utils'
import { NOT_RF, pdfNo, type ContractData } from '@/lib/contract'
import { packingNeeds, type PackingShip } from '@/lib/packing-status'

type Row = PackingShip & {
  id: string; container_number: string | null; container_size: number | null; origin: string | null; destination_city: string | null; contract_pdf: string | null; contract: ContractData | null
  contract_at: string | null; departure_date: string | null; delivery_date: string | null; is_completed: boolean | null
  client: { name: string } | null; recipient: { name: string } | null
}
type Tab = 'due' | 'all' | 'has' | 'none'

const has = (r: Row) => !!(r.contract_pdf || r.contract)
// The client's packing list and invoice are in and the container is still on its way: the contract is the next step.
const isDue = (r: Row) => !has(r) && !r.contract_at && !r.delivery_date && !r.is_completed && packingNeeds(r, []).done

const number = (r: Row) => r.contract?.no ?? pdfNo(r.contract_pdf)
const inTab = (r: Row, tab: Tab) => tab === 'all' || (tab === 'due' ? isDue(r) : (tab === 'has') === has(r))

export default function ContractsPage() {
  const router = useRouter()
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<Tab>('none') // what's left to do opens first
  const [search, setSearch] = useState('')
  // Lazy rendering: 50 rows at first, 50 more each time the bottom comes near.
  const [shown, setShown] = useState(50)
  const more = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    // Every shipment, in pages: the API returns at most 1000 rows per request.
    (async () => {
      const db = createClient(), all: Row[] = []
      for (let from = 0; ; from += 1000) {
        const { data } = await db.from('shipments')
          .select('id, container_number, container_size, origin, destination_city, contract_pdf, contract, contract_at, departure_date, delivery_date, is_completed, packing_list, packing_at, invoice_at, invoice_amount, client:clients(name), recipient:recipients(name)')
          .not('destination_city', 'is', null).not('destination_city', 'in', NOT_RF) // supply contracts: containers going to Russia only
          .or('departure_date.is.null,departure_date.gte.2026-01-01') // older containers are history, not shown
          .order('created_at', { ascending: false }).order('id').range(from, from + 999)
        all.push(...((data as unknown as Row[]) ?? []))
        if (!data || data.length < 1000) break
      }
      setRows(all); setLoading(false)
    })()
  }, [])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows.filter(r => inTab(r, tab) &&
      (!q || [r.container_number, r.client?.name, r.recipient?.name, number(r), r.destination_city].some(v => v?.toLowerCase().includes(q))))
      // Due contracts first, then the latest departures; not sent yet — last.
      .sort((a, b) => +isDue(b) - +isDue(a) || (b.departure_date ?? '').localeCompare(a.departure_date ?? ''))
  }, [rows, tab, search])
  useEffect(() => setShown(50), [tab, search])
  useEffect(() => {
    const el = more.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setShown(n => n + 50), { root: el.closest('main'), rootMargin: '0px 0px 400px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [filtered, shown])

  const count = (t: Tab) => rows.filter(r => inTab(r, t)).length
  const status = (r: Row, bg?: string) => (
    <Chip className={bg} tone={r.contract_pdf ? 'green' : r.contract ? 'indigo' : isDue(r) ? 'amber' : 'gray'}>
      {r.contract_pdf ? 'PDF есть' : r.contract ? 'Составлен' : isDue(r) ? 'Пора делать' : 'Нет'}
    </Chip>
  )
  const contractNo = (r: Row) => number(r) && `№ ${number(r)}${r.contract?.no ? ` от ${fmtDate(r.contract.date)}` : ''}`
  const pdf = (r: Row, cls: string) => r.contract_pdf && (
    <a href={r.contract_pdf} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} aria-label={`Открыть PDF договора ${r.container_number ?? ''}`}
      className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-[13px] font-medium text-slate-700 ${cls}`}><ExternalLink className="size-4" aria-hidden="true" /><span className="max-sm:hidden">PDF</span></a>
  )
  const visible = filtered.slice(0, shown)

  return (
    <div className="space-y-5 pb-6">
      <PageHeader title="Договоры" subtitle="Договор поставки на каждую перевозку в Россию" />

      <div className="grid grid-cols-3 gap-2 md:gap-3 max-sm:[&>button]:flex-col max-sm:[&>button]:items-start max-sm:[&>button]:gap-2 max-sm:[&>button]:p-3">
        <StatCard icon={FileClock} label="Пора делать" value={loading ? '—' : count('due')} onClick={() => setTab('due')} />
        <StatCard icon={FileX2} label="Нет договора" value={loading ? '—' : count('none')} onClick={() => setTab('none')} />
        <StatCard icon={FileCheck2} label="Есть договор" value={loading ? '—' : count('has')} onClick={() => setTab('has')} />
      </div>

      <div className="space-y-3">
      <FilterBar>
        <FilterTabs label="Договоры" value={tab} onChange={setTab} options={[
          { key: 'none', label: 'Нет договора', count: count('none') },
          { key: 'due', label: 'Пора делать', count: count('due') },
          { key: 'has', label: 'Есть договор', count: count('has') },
          { key: 'all', label: 'Все', count: rows.length },
        ]} />
        <SearchInput value={search} onChange={setSearch} placeholder="Контейнер, клиент, город, №" className="[&_input]:border-transparent [&_input]:bg-slate-100" />
      </FilterBar>

      {loading ? (
        <div className="space-y-2">{[...Array(6)].map((_, i) => <div key={i} className="skeleton h-16 w-full rounded-2xl" />)}</div>
      ) : filtered.length === 0 ? (
        <p className="rounded-2xl bg-slate-100 px-6 py-14 text-center text-[14px] font-medium text-slate-600">{search.trim() ? 'Ничего не найдено' : tab === 'has' ? 'Договоров пока нет' : 'Все договоры сделаны'}</p>
      ) : (<>
        <ul className="space-y-2 lg:hidden">
          {visible.map(r => (
            // The whole card opens the contract: the number's ::after covers it, the PDF button sits on top.
            <li key={r.id} className="relative flex items-center gap-3 rounded-2xl bg-slate-100 p-3 transition-colors hover:bg-slate-200/70">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white text-slate-500 shadow-sm"><FileText className="size-[18px]" aria-hidden="true" /></div>
              <div className="min-w-0 flex-1">
                <Link href={`/dashboard/contracts/${r.id}`} className="block truncate text-[14px] font-bold tabular-nums text-slate-900 after:absolute after:inset-0 after:rounded-2xl">{r.container_number || 'Без номера'}</Link>
                <p className="truncate text-[12.5px] font-medium text-slate-800">{r.client?.name || 'Без клиента'}</p>
                <p className="truncate text-[12px] text-slate-500">{contractNo(r) || r.recipient?.name || 'Без получателя'}</p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                {status(r, 'bg-white')}
                {r.departure_date && <span className="text-[11.5px] tabular-nums text-slate-500" title="Дата отправки">{fmtDate(r.departure_date)}</span>}
              </div>
              {pdf(r, 'relative z-10 shrink-0 bg-white shadow-sm')}
            </li>
          ))}
        </ul>
        <div className="hidden rounded-2xl bg-slate-100 p-2 pt-0 lg:block">
          <table className="w-full table-fixed text-[13px]">
            <colgroup><col className="w-[185px]" /><col /><col /><col className="w-[110px]" /><col className="w-[170px]" /><col className="w-[100px]" /></colgroup>
            <thead>
              <tr className="text-left text-[12px] text-slate-500">
                <th className="px-4 py-2.5 font-medium">Контейнер</th>
                <th className="px-3 py-2.5 font-medium">Клиент</th>
                <th className="px-3 py-2.5 font-medium">Маршрут</th>
                <th className="px-3 py-2.5 font-medium">Отправка</th>
                <th className="px-3 py-2.5 font-medium">Договор</th>
                <th className="px-4 py-2.5"><span className="sr-only">PDF</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 [&_td]:bg-white [&_tr:first-child>td:first-child]:rounded-tl-xl [&_tr:first-child>td:last-child]:rounded-tr-xl [&_tr:last-child>td:first-child]:rounded-bl-xl [&_tr:last-child>td:last-child]:rounded-br-xl">
              {visible.map(r => (
                <tr key={r.id} onClick={() => router.push(`/dashboard/contracts/${r.id}`)} className="cursor-pointer hover:[&>td]:bg-slate-50!">
                  <td className="px-4 py-2">
                    <div className="flex items-center gap-2.5">
                      <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-400"><FileText className="size-4" aria-hidden="true" /></div>
                      <div className="min-w-0">
                        <Link href={`/dashboard/contracts/${r.id}`} onClick={e => e.stopPropagation()} className="block truncate font-semibold tabular-nums text-slate-900">{r.container_number || 'Без номера'}</Link>
                        {r.container_size && <p className="text-[11.5px] text-slate-500">{r.container_size} фут</p>}
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <p className="truncate font-medium text-slate-800" title={r.client?.name}>{r.client?.name || 'Без клиента'}</p>
                    <p className="truncate text-[11.5px] text-slate-500" title={r.recipient?.name}>{r.recipient?.name || 'Без получателя'}</p>
                  </td>
                  <td className="px-3 py-2"><p className="truncate text-slate-800">{[r.origin, r.destination_city].filter(Boolean).join(' → ')}</p></td>
                  <td className="px-3 py-2 tabular-nums text-slate-600">{fmtDate(r.departure_date)}</td>
                  <td className="px-3 py-2"><div className="flex flex-col items-start gap-1">
                    {status(r)}
                    {contractNo(r) && <span className="max-w-full truncate text-[11.5px] text-slate-500">{contractNo(r)}</span>}
                  </div></td>
                  <td className="px-4 py-2 text-right">{pdf(r, 'bg-slate-100 hover:bg-slate-200')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>)}
      </div>
      {shown < filtered.length && <div ref={more} className="py-3 text-center text-[12px] text-slate-400">Загрузка…</div>}
    </div>
  )
}
