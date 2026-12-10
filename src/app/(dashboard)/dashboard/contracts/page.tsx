'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { FileText, ExternalLink } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { PageHeader } from '@/components/page-header'
import { FilterBar, FilterTabs, SearchInput } from '@/components/filter-bar'
import { Chip } from '@/components/chip'
import { fmtDate } from '@/lib/utils'
import { NOT_RF, pdfNo, type ContractData } from '@/lib/contract'
import { packingNeeds, type PackingShip } from '@/lib/packing-status'

type Row = PackingShip & {
  id: string; container_number: string | null; contract_pdf: string | null; contract: ContractData | null
  contract_at: string | null; departure_date: string | null; delivery_date: string | null; is_completed: boolean | null
  client: { name: string } | null; recipient: { name: string } | null
}
type Tab = 'all' | 'has' | 'none'

const has = (r: Row) => !!(r.contract_pdf || r.contract)
// The client's packing list and invoice are in and the container is still on its way: the contract is the next step.
const isDue = (r: Row) => !has(r) && !r.contract_at && !r.delivery_date && !r.is_completed && packingNeeds(r, []).done

export default function ContractsPage() {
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
          .select('id, container_number, contract_pdf, contract, contract_at, departure_date, delivery_date, is_completed, packing_list, packing_at, invoice_at, invoice_amount, client:clients(name), recipient:recipients(name)')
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
    return rows.filter(r => (tab === 'all' || (tab === 'has') === has(r)) &&
      (!q || [r.container_number, r.client?.name, r.recipient?.name, r.contract?.no ?? pdfNo(r.contract_pdf)].some(v => v?.toLowerCase().includes(q))))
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

  return (
    <div className="space-y-4">
      <PageHeader title="Договоры" subtitle="Договор поставки на каждую перевозку в Россию" />
      <FilterBar>
        <FilterTabs label="Договоры" value={tab} onChange={setTab} options={[
          { key: 'none', label: 'Нет договора', count: rows.filter(r => !has(r)).length },
          { key: 'has', label: 'Есть договор', count: rows.filter(has).length },
          { key: 'all', label: 'Все', count: rows.length },
        ]} />
        <SearchInput value={search} onChange={setSearch} placeholder="Контейнер, клиент, №" />
      </FilterBar>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loading ? <p className="py-10 text-center text-[13px] text-slate-400">Загрузка…</p>
          : filtered.length === 0 ? <p className="py-10 text-center text-[13px] text-slate-400">Ничего не найдено</p>
          : filtered.slice(0, shown).map(r => (
            <div key={r.id} className="flex items-center gap-3 border-b border-slate-100 px-4 py-2.5 last:border-0 hover:bg-slate-50">
              <Link href={`/dashboard/contracts/${r.id}`} className="flex min-w-0 flex-1 items-center gap-3">
                <FileText className="h-4 w-4 shrink-0 text-slate-400" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[13px] font-semibold text-slate-900">{r.container_number || '—'}</span>
                    {r.contract?.no ? <span className="text-[12px] text-slate-500">№ {r.contract.no} от {fmtDate(r.contract.date)}</span>
                      : pdfNo(r.contract_pdf) && <span className="text-[12px] text-slate-500">№ {pdfNo(r.contract_pdf)}</span>}
                  </div>
                  <p className="truncate text-[12px] text-slate-500">{r.client?.name || '—'} · {r.recipient?.name || '—'}</p>
                </div>
                <span className="hidden w-24 text-[12px] text-slate-500 sm:block">{fmtDate(r.departure_date)}</span>
                <Chip tone={r.contract_pdf ? 'green' : r.contract ? 'indigo' : isDue(r) ? 'amber' : 'gray'} className="w-28">
                  {r.contract_pdf ? 'PDF есть' : r.contract ? 'Составлен' : isDue(r) ? 'Пора делать' : 'Нет'}
                </Chip>
              </Link>
              {r.contract_pdf
                ? <a href={r.contract_pdf} target="_blank" rel="noopener noreferrer" title="Открыть PDF" aria-label="Открыть PDF" className="text-slate-400 hover:text-slate-700"><ExternalLink className="h-4 w-4" /></a>
                : <span className="w-4" />}
            </div>
          ))}
      </div>
      {shown < filtered.length && <div ref={more} className="py-3 text-center text-[12px] text-slate-400">Загрузка…</div>}
    </div>
  )
}
