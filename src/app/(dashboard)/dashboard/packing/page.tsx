'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useState } from 'react'
import { ClipboardList, Clock, Check, FileText, Plus, Copy, Container, Send, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { PageHeader, PageAction } from '@/components/page-header'
import { StatCard } from '@/components/stat-card'
import { FilterBar, FilterTabs, SearchInput } from '@/components/filter-bar'
import { SearchableSelect } from '@/components/searchable-select'
import { useShipmentModal } from '@/lib/shipment-modal'
import { useProfile } from '@/lib/useProfile'
import { loadingLink } from '@/lib/loading-link'
import { packingNeeds, type ListState, type PackingShip } from '@/lib/packing-status'
import { cn, fmtDate } from '@/lib/utils'

type Ship = PackingShip & {
  id: string; container_number: string | null; container_size: number | null; origin: string | null; destination_city: string | null
  weight_tons: number | null; departure_date: string | null; client: { name: string } | null
}
type Link = { shipment_id: string; submitted_at: string | null; expires_at: string }
type Row = Ship & { list: ListState; invoice: boolean; done: boolean }
type Tab = 'need' | 'no_list' | 'no_invoice' | 'done'

const COLS = 'id, container_number, container_size, origin, destination_city, weight_tons, departure_date, packing_list, packing_at, invoice_at, invoice_amount, client:clients(name)'
const LIST: Record<ListState, string> = { have: 'Получен', asked: 'Ждём клиента', none: 'Нет' }
const shipName = (s: { container_number: string | null; client: { name: string } | null }) => [s.container_number || 'без номера', s.client?.name].filter(Boolean).join(' · ')

// Containers that left the warehouse — weighed, not delivered yet — and what the client still owes for each: packing list, invoice.
// ponytail: up to 1000 active weighed containers in one request; page it if there are ever more
async function load(): Promise<Row[]> {
  const db = createClient()
  const { data } = await db.from('shipments').select(COLS).eq('kind', 'shipment').is('delivery_date', null).gt('weight_tons', 0)
    .order('departure_date', { ascending: false, nullsFirst: true }).order('created_at', { ascending: false }).limit(1000)
  const ships = (data as unknown as Ship[] | null) ?? []
  if (!ships.length) return []
  const { data: links } = await db.from('loading_links').select('shipment_id, submitted_at, expires_at').in('shipment_id', ships.map(s => s.id))
  const byShip = Map.groupBy((links as Link[] | null) ?? [], l => l.shipment_id)
  return ships.map(s => ({ ...s, ...packingNeeds(s, byShip.get(s.id) ?? []) }))
}

// «Списки»: weighed containers without the client's papers. Ask for the packing list by link; the row leaves «Ждут» once both are in.
export default function PackingPage() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [tab, setTab] = useState<Tab>('need')
  const [search, setSearch] = useState('')
  const [asking, setAsking] = useState<string | null>(null) // '' = pick a shipment, id = that shipment
  const { openShipment, selectedId } = useShipmentModal()
  const { hasRole } = useProfile()
  const canAsk = hasRole('admin', 'manager')

  useEffect(() => { load().then(setRows) }, [selectedId]) // selectedId: papers may change in the shipment window

  const all = rows ?? []
  const of: Record<Tab, Row[]> = {
    need: all.filter(r => !r.done), no_list: all.filter(r => r.list !== 'have'), no_invoice: all.filter(r => !r.invoice), done: all.filter(r => r.done),
  }
  const q = search.trim().toLowerCase()
  const visible = of[tab].filter(r => !q || [r.container_number, r.client?.name].some(v => v?.toLowerCase().includes(q)))

  return (
    <div className="space-y-5 pb-6">
      <PageHeader title="Списки" subtitle="Контейнеры уехали со склада и взвешены — ждём от клиента упаковочный лист и инвойс">
        {canAsk && <PageAction icon={Plus} onClick={() => setAsking('')}>Запросить лист</PageAction>}
      </PageHeader>

      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <StatCard icon={Container} label="Ждут документы" value={rows ? of.need.length : '—'} />
        <StatCard icon={ClipboardList} label="Нет упаковочного листа" value={rows ? of.no_list.length : '—'} />
        <StatCard icon={FileText} label="Нет инвойса" value={rows ? of.no_invoice.length : '—'} />
        <StatCard icon={Clock} label="Ссылка у клиента" value={rows ? all.filter(r => r.list === 'asked').length : '—'} />
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white">
        <FilterBar className="border-b border-slate-100 px-4 py-3">
          <FilterTabs label="Чего не хватает" value={tab} onChange={setTab} options={[
            { key: 'need', label: 'Ждут', count: of.need.length }, { key: 'no_list', label: 'Нет листа', count: of.no_list.length },
            { key: 'no_invoice', label: 'Нет инвойса', count: of.no_invoice.length }, { key: 'done', label: 'Собрано', count: of.done.length },
          ]} />
          <SearchInput value={search} onChange={setSearch} placeholder="Контейнер или клиент" />
        </FilterBar>

        {rows === null ? (
          <div className="space-y-2 p-4">{[...Array(4)].map((_, i) => <div key={i} className="skeleton h-14 w-full rounded-lg" />)}</div>
        ) : visible.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-[14px] font-medium text-slate-600">{q ? 'Ничего не найдено' : tab === 'done' ? 'Пока ни по одному контейнеру не собрано' : 'Все документы собраны'}</p>
            {!q && tab !== 'done' && <p className="mt-1 text-[13px] text-slate-500">Сюда попадает контейнер, когда у него появляется вес, а листа или инвойса ещё нет.</p>}
          </div>
        ) : (
          <table className="w-full table-fixed text-[13px]">
            <colgroup>
              <col className="w-[190px]" /><col /><col className="hidden md:table-column" /><col className="hidden w-[110px] md:table-column" />
              <col className="w-[130px]" /><col className="w-[100px]" /><col className="w-[60px]" />
            </colgroup>
            <thead>
              <tr className="border-b border-slate-100 text-left text-[12px] text-slate-500">
                <th className="px-4 py-2.5 font-semibold">Контейнер</th>
                <th className="px-3 py-2.5 font-semibold">Клиент</th>
                <th className="hidden px-3 py-2.5 font-normal md:table-cell">Маршрут</th>
                <th className="hidden px-3 py-2.5 text-right font-normal md:table-cell">Вес нетто</th>
                <th className="px-3 py-2.5 font-normal">Упак. лист</th>
                <th className="px-3 py-2.5 font-normal">Инвойс</th>
                <th className="px-3 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visible.map(s => (
                <tr key={s.id} onClick={() => openShipment(s.id)} className="cursor-pointer hover:bg-slate-50/70">
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500"><Container className="size-4" aria-hidden="true" /></div>
                      <div className="min-w-0">
                        <p className="truncate font-semibold tabular-nums text-slate-900">{s.container_number || '—'}</p>
                        <p className="truncate text-[11.5px] text-slate-500">{[s.container_size && `${s.container_size} ft`, s.departure_date && `уехал ${fmtDate(s.departure_date)}`].filter(Boolean).join(' · ')}</p>
                      </div>
                    </div>
                  </td>
                  <td className="truncate px-3 py-2.5 font-medium text-slate-800">{s.client?.name || 'Без клиента'}</td>
                  <td className="hidden truncate px-3 py-2.5 text-slate-600 md:table-cell">{[s.origin, s.destination_city].filter(Boolean).join(' → ') || '—'}</td>
                  <td className="hidden px-3 py-2.5 text-right tabular-nums text-slate-700 md:table-cell">{Math.round(Number(s.weight_tons) * 1000).toLocaleString('ru-RU')} кг</td>
                  <td className="px-3 py-2.5"><Mark ok={s.list === 'have'} wait={s.list === 'asked'}>{LIST[s.list]}</Mark></td>
                  <td className="px-3 py-2.5"><Mark ok={s.invoice}>{s.invoice ? 'Есть' : 'Нет'}</Mark></td>
                  <td className="px-3 py-2.5" onClick={e => e.stopPropagation()}>
                    {canAsk && s.list !== 'have' && (
                      <button type="button" onClick={() => setAsking(s.id)} aria-label="Запросить упаковочный лист у клиента" title="Запросить упаковочный лист у клиента"
                        className="ml-auto flex size-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"><Send className="size-4" /></button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {asking !== null && <AskDialog initial={asking} onClose={() => setAsking(null)} onDone={() => load().then(setRows)} />}
    </div>
  )
}

// A paper's state in a row: a tick when it is in, a clock while the client has the link, plain grey when missing.
function Mark({ ok, wait, children }: { ok: boolean; wait?: boolean; children: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 font-medium', ok ? 'text-slate-900' : 'text-slate-500')}>
      {ok ? <Check className="size-3.5" aria-hidden="true" /> : wait ? <Clock className="size-3.5" aria-hidden="true" /> : <span className="size-3.5 rounded-full border-[1.5px] border-slate-300" />}
      {children}
    </span>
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
  // ponytail: the 500 newest shipments not yet delivered — a server search if someone needs an older one
  useEffect(() => {
    createClient().from('shipments').select('id, container_number, client:clients(name)').eq('kind', 'shipment').is('delivery_date', null)
      .order('created_at', { ascending: false }).limit(500)
      .then(({ data }) => setShips(((data as unknown as { id: string; container_number: string | null; client: { name: string } | null }[] | null) ?? []).map(s => ({ value: s.id, label: shipName(s) }))))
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
