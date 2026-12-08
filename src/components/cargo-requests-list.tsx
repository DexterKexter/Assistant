'use client'

import { useEffect, useState } from 'react'
import { ClipboardList, Container } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useProfile } from '@/lib/useProfile'
import { CARRIER_STAGES, carrierStage, type CargoRequest, CARGO_REQUEST_SELECT } from '@/lib/cargo-requests'
import { CargoRequestDialog } from '@/components/cargo-request-dialog'
import { Button } from '@/components/ui/button'
import { FilterBar, FilterTabs, SearchInput } from '@/components/filter-bar'
import { Chip, containerTypeTone } from '@/components/chip'
import { useShipmentModal } from '@/lib/shipment-modal'
import { fmtDate } from '@/lib/utils'

const date = (value: string) => new Date(value).toLocaleDateString('ru-RU')

// Cargo-request list: own page and the «Заявки» tab on «Перевозки». Pass `search` to use the parent's search box.
export function CargoRequestsList({ search: outerSearch, reload = 0 }: { search?: string; reload?: number }) {
  const { hasRole, loading: profileLoading } = useProfile()
  const canManage = hasRole('admin', 'manager')
  const [requests, setRequests] = useState<CargoRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)
  const [ownSearch, setSearch] = useState('')
  const search = outerSearch ?? ownSearch
  const [status, setStatus] = useState('all')
  const [selected, setSelected] = useState<CargoRequest | null>(null)
  const { openShipment } = useShipmentModal()
  // Container provided → the request became a shipment: open its card, not the request.
  const open = (r: CargoRequest) => r.shipment_id ? openShipment(r.shipment_id) : setSelected(r)
  useEffect(() => {
    if (!canManage) return
    const controller = new AbortController()
    async function load() {
      setLoading(true)
      setError('')
      try {
        const { data, error } = await createClient().from('cargo_requests').select(CARGO_REQUEST_SELECT).order('created_at', { ascending: false }).abortSignal(controller.signal)
        if (controller.signal.aborted) return
        if (error) throw error
        setRequests(data as CargoRequest[])
      } catch {
        if (!controller.signal.aborted) setError('Не удалось загрузить заявки. Попробуйте ещё раз.')
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void load()
    return () => controller.abort()
  }, [canManage, version, reload])

  if (profileLoading) return <p className="p-6 text-sm text-slate-500">Загружаем заявки…</p>
  if (!canManage) return <p className="p-6 text-sm text-slate-600">Заявки доступны менеджерам и администратору.</p>

  const query = search.trim().toLocaleLowerCase('ru')
  const filtered = requests.filter(r => (status === 'all' || carrierStage(r) === status) && `${r.request_number} ${r.client_name} ${r.container_number ?? ''}`.toLocaleLowerCase('ru').includes(query))

  return (
    <div className="space-y-4">
      {outerSearch === undefined && <FilterBar>
        <FilterTabs label="Статус заявки" value={status} onChange={setStatus}
          options={[{ key: 'all', label: 'Все', count: requests.length }, ...(['accepted', 'provided'] as const).map(key => [key, CARRIER_STAGES[key]] as const).map(([key, v]) => ({ key, label: v.label, count: requests.filter(r => carrierStage(r) === key).length }))]} />
        <SearchInput value={search} onChange={setSearch} placeholder="Клиент, контейнер, номер" />
      </FilterBar>}

      {requests.some(r => r.is_demo) && <p className="text-[12px] text-slate-400"><Chip tone="indigo" className="mr-1.5">Демо</Chip>— вымышленные примеры. Клиентская форма пока работает в режиме просмотра.</p>}

      <div className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white">
        <div className="hidden md:grid-cols-[22fr_13fr_11fr_14fr_14fr_14fr_12fr] border-b border-slate-200/70 bg-slate-50 text-[11px] font-medium text-slate-500 md:grid [&>span]:px-3 [&>span]:py-3"><span>Контейнер</span><span>Клиент</span><span>Перевозчик</span><span>Отправление</span><span>Граница</span><span>Доставка</span><span>Статус</span></div>
        {loading ? <div className="space-y-2 p-4" role="status" aria-label="Загружаем заявки">{[...Array(3)].map((_, i) => <div key={i} className="skeleton h-12 w-full rounded-lg" />)}</div> : error ? <div className="p-8 text-center"><p role="alert" className="text-sm text-red-600">{error}</p><Button variant="outline" className="mt-3" onClick={() => setVersion(v=>v+1)}>Повторить</Button></div> : filtered.length === 0 ? <div className="px-6 py-14 text-center"><ClipboardList className="mx-auto mb-3 size-10 text-slate-200" strokeWidth={1.5} /><p className="text-[14px] font-medium text-slate-500">{requests.length ? 'Заявки не найдены' : 'Здесь будут заявки клиентов'}</p><p className="mt-1 text-[12px] text-slate-400">{requests.length ? 'Измените запрос или выбранный статус.' : 'Создайте первую заявку или откройте пример формы.'}</p></div> : <ul>
          {filtered.map((request, i) => <li key={request.id} className={`border-b border-slate-100 last:border-0 ${i % 2 ? 'bg-slate-50' : 'bg-white'}`}><button type="button" onClick={() => open(request)} className="grid w-full grid-cols-2 items-center gap-y-1 py-3 text-left transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-500 md:grid-cols-[22fr_13fr_11fr_14fr_14fr_14fr_12fr] [&>div]:min-w-0 [&>div]:px-3">
            <div><div className="flex min-w-0 items-center gap-1.5"><Container aria-hidden="true" className="size-3.5 shrink-0 text-indigo-400" /><span className={`truncate font-mono text-[13px] font-semibold leading-5 tabular-nums ${request.container_number ? 'text-slate-900' : 'text-slate-300'}`}>{request.container_number || '—'}</span><Chip>{request.container_size}ft</Chip>{request.container_type && <Chip tone={containerTypeTone(request.container_type)} className="shrink">{request.container_type}</Chip>}</div>
              <p className="truncate pl-5 text-[11px] leading-4 text-slate-400">Заявка №{request.request_number.toString().padStart(4,'0')}{request.creator?.full_name && ` · ${request.creator.full_name}`}{request.is_demo && ' · Демо'}</p></div>
            <div><p className="truncate text-[13px] font-medium leading-5 text-slate-800">{request.client_name.replace(/^Демо · /,'')}</p></div>
            <div><p className="truncate text-[12px] leading-5 text-slate-500">{request.carrier?.name || '—'}</p></div>
            <div><p className="truncate text-[13px] leading-5 text-slate-700">{request.origin || '—'}</p>{request.loading_date && <p className="text-[11px] leading-4 text-slate-400">{fmtDate(request.loading_date)}</p>}</div>
            <div><p className="truncate text-[13px] leading-5 text-slate-700">{request.station || '—'}</p></div>
            <div><p className="truncate text-[13px] leading-5 text-slate-700">{request.destination || '—'}</p></div>
            <div><Chip tone={CARRIER_STAGES[carrierStage(request)].tone}>{CARRIER_STAGES[carrierStage(request)].label}</Chip><p className="mt-0.5 text-[11px] leading-4 tabular-nums text-slate-400">{date(request.created_at)}</p></div>
          </button></li>)}
        </ul>}
      </div>

      <CargoRequestDialog request={selected} onClose={() => setSelected(null)} onChange={r => { setSelected(r); setVersion(v => v + 1) }} onChanged={() => setVersion(v => v + 1)} />

    </div>
  )
}
