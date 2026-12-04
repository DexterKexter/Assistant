'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useState } from 'react'
import { ClipboardList, Clock, Check, Stamp, Plus, Copy, ExternalLink, Container, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { PageHeader, PageAction } from '@/components/page-header'
import { StatCard } from '@/components/stat-card'
import { FilterBar, FilterTabs, SearchInput } from '@/components/filter-bar'
import { SearchableSelect } from '@/components/searchable-select'
import { useShipmentModal } from '@/lib/shipment-modal'
import { useProfile } from '@/lib/useProfile'
import { loadingLink } from '@/lib/loading-link'
import { itemsTotal, type PackingItem } from '@/lib/loading-sheet'
import { PACKING, packingStatus, type PackingKey } from '@/lib/packing-status'
import { cn, fmtDate } from '@/lib/utils'

type Ship = {
  id: string; container_number: string | null; container_size: number | null; origin: string | null; destination_city: string | null
  packing_list: PackingItem[] | null; declaration_at: string | null; client: { name: string } | null
}
type Link = { token: string; shipment_id: string; created_at: string; expires_at: string; submitted_at: string | null; shipment: Ship | null }
type Row = Link & { shipment: Ship; status: PackingKey }
type Tab = 'all' | PackingKey

const SHIP = 'id, container_number, container_size, origin, destination_city, packing_list, declaration_at, client:clients(name)'
const day = (iso: string) => fmtDate(new Date(iso).toLocaleDateString('sv-SE'))
const shipName = (s: { container_number: string | null; client: { name: string } | null }) => [s.container_number || 'без номера', s.client?.name].filter(Boolean).join(' · ')

// One row per shipment: its newest link (a link the client already answered wins over a newer empty one).
async function load(): Promise<Row[]> {
  const { data } = await createClient().from('loading_links')
    .select(`token, shipment_id, created_at, expires_at, submitted_at, shipment:shipments(${SHIP})`).order('created_at', { ascending: false }).limit(1000)
  const byShipment = new Map<string, Row>()
  for (const l of (data as unknown as Link[] | null) ?? []) {
    if (!l.shipment) continue
    const seen = byShipment.get(l.shipment_id)
    if (seen && (seen.submitted_at || !l.submitted_at)) continue
    byShipment.set(l.shipment_id, { ...l, shipment: l.shipment, status: packingStatus({ ...l, declaration_at: l.shipment.declaration_at }) })
  }
  return [...byShipment.values()]
}

// «Листы»: packing lists of shipments. The client gets a link, fills the list (goods, quantity, weight, photos),
// the declarant makes the declaration from it. A list always belongs to a shipment.
export default function PackingPage() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [tab, setTab] = useState<Tab>('all')
  const [search, setSearch] = useState('')
  const [asking, setAsking] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)
  const { openShipment, selectedId } = useShipmentModal()
  const { hasRole } = useProfile()
  const canAsk = hasRole('admin', 'manager')

  useEffect(() => { load().then(setRows) }, [selectedId]) // selectedId: the list may change in the shipment window

  const copy = async (token: string) => {
    await navigator.clipboard.writeText(`${location.origin}/load/${token}`)
    setCopied(token); setTimeout(() => setCopied(null), 1500)
  }

  const count = (k: PackingKey) => (rows ?? []).filter(r => r.status === k).length
  const q = search.trim().toLowerCase()
  const visible = (rows ?? []).filter(r => (tab === 'all' || r.status === tab)
    && (!q || [r.shipment.container_number, r.shipment.client?.name].some(v => v?.toLowerCase().includes(q))))

  return (
    <div className="space-y-5 pb-6">
      <PageHeader title="Упаковочные листы" subtitle="Список груза от клиента по каждой перевозке">
        {canAsk && <PageAction icon={Plus} onClick={() => setAsking(true)}>Запросить лист</PageAction>}
      </PageHeader>

      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <StatCard icon={ClipboardList} label="Всего листов" value={rows?.length ?? '—'} />
        <StatCard icon={Clock} label="Ждём клиента" value={rows ? count('wait') : '—'} />
        <StatCard icon={Check} label="Получено" value={rows ? count('received') + count('declared') : '—'} />
        <StatCard icon={Stamp} label="Ждут декларацию" value={rows ? count('received') : '—'} />
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white">
        <FilterBar className="border-b border-slate-100 px-4 py-3">
          <FilterTabs label="Статус листа" value={tab} onChange={setTab} options={[
            { key: 'all', label: 'Все', count: rows?.length ?? 0 },
            ...(Object.keys(PACKING) as PackingKey[]).map(k => ({ key: k, label: PACKING[k], count: count(k) })),
          ]} />
          <SearchInput value={search} onChange={setSearch} placeholder="Контейнер или клиент" />
        </FilterBar>

        {rows === null ? (
          <div className="space-y-2 p-4">{[...Array(4)].map((_, i) => <div key={i} className="skeleton h-14 w-full rounded-lg" />)}</div>
        ) : visible.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-[14px] font-medium text-slate-600">{rows.length ? 'Ничего не найдено' : 'Листов пока нет'}</p>
            {!rows.length && <p className="mt-1 text-[13px] text-slate-500">Нажмите «Запросить лист», выберите перевозку и отправьте клиенту ссылку.</p>}
          </div>
        ) : (
          <table className="w-full table-fixed text-[13px]">
            <colgroup><col className="w-[190px]" /><col /><col className="hidden md:table-column" /><col className="hidden w-[150px] md:table-column" /><col className="w-[150px]" /><col className="w-[92px]" /></colgroup>
            <thead>
              <tr className="border-b border-slate-100 text-left text-[12px] text-slate-500">
                <th className="px-4 py-2.5 font-semibold">Контейнер</th>
                <th className="px-3 py-2.5 font-semibold">Клиент</th>
                <th className="hidden px-3 py-2.5 font-normal md:table-cell">Маршрут</th>
                <th className="hidden px-3 py-2.5 font-normal md:table-cell">Груз</th>
                <th className="px-3 py-2.5 font-normal">Статус</th>
                <th className="px-3 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visible.map(r => {
                const s = r.shipment, t = itemsTotal(s.packing_list ?? [])
                return (
                  <tr key={r.token} onClick={() => openShipment(s.id)} className="cursor-pointer hover:bg-slate-50/70">
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2.5">
                        <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500"><Container className="size-4" aria-hidden="true" /></div>
                        <div className="min-w-0">
                          <p className="truncate font-semibold tabular-nums text-slate-900">{s.container_number || '—'}</p>
                          {s.container_size && <p className="text-[11.5px] text-slate-500">{s.container_size} ft</p>}
                        </div>
                      </div>
                    </td>
                    <td className="truncate px-3 py-2.5 font-medium text-slate-800">{s.client?.name || 'Без клиента'}</td>
                    <td className="hidden truncate px-3 py-2.5 text-slate-600 md:table-cell">{[s.origin, s.destination_city].filter(Boolean).join(' → ') || '—'}</td>
                    <td className="hidden px-3 py-2.5 text-slate-600 md:table-cell">
                      {t.rows ? `${t.rows} поз.${t.weight ? ` · ${Math.round(t.weight).toLocaleString('ru-RU')} кг` : ''}` : <span className="text-slate-300">—</span>}
                    </td>
                    <td className="px-3 py-2.5">
                      <p className={cn('font-medium', r.status === 'wait' || r.status === 'expired' ? 'text-slate-500' : 'text-slate-900')}>{PACKING[r.status]}</p>
                      <p className="text-[11.5px] text-slate-500">{r.submitted_at ? `получен ${day(r.submitted_at)}` : `запрошен ${day(r.created_at)}`}</p>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex justify-end gap-1" onClick={e => e.stopPropagation()}>
                        <button type="button" onClick={() => copy(r.token)} aria-label="Скопировать ссылку для клиента" title="Скопировать ссылку для клиента"
                          className="flex size-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800">
                          {copied === r.token ? <Check className="size-4" /> : <Copy className="size-4" />}
                        </button>
                        <a href={`/load/${r.token}`} target="_blank" rel="noreferrer" aria-label="Открыть лист как клиент" title="Открыть лист как клиент"
                          className="flex size-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"><ExternalLink className="size-4" /></a>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>

      {asking && <AskDialog onClose={() => setAsking(false)} onDone={() => load().then(setRows)} />}
    </div>
  )
}

// «Запросить лист»: pick a shipment → its link for the client (copy it, or send it to the client's WhatsApp).
function AskDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [ships, setShips] = useState<{ value: string; label: string }[]>([])
  const [id, setId] = useState('')
  const [url, setUrl] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [sent, setSent] = useState<'idle' | 'busy' | 'sent'>('idle')

  // ponytail: the 500 newest shipments not yet delivered — a server search if someone needs an older one
  useEffect(() => {
    createClient().from('shipments').select('id, container_number, client:clients(name)').eq('kind', 'shipment').is('delivery_date', null)
      .order('created_at', { ascending: false }).limit(500)
      .then(({ data }) => setShips(((data as unknown as { id: string; container_number: string | null; client: { name: string } | null }[] | null) ?? []).map(s => ({ value: s.id, label: shipName(s) }))))
  }, [])

  const pick = async (shipmentId: string) => {
    setId(shipmentId); setUrl(null); setSent('idle')
    if (!shipmentId) return
    const res = await loadingLink(shipmentId)
    if ('error' in res) return alert('Не удалось создать ссылку: ' + res.error)
    setUrl(res.url); onDone()
  }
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
        <SearchableSelect options={ships} value={id} onChange={pick} placeholder="Контейнер или клиент" autoFocus />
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
