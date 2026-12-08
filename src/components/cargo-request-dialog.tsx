'use client'

import type { ReactNode } from 'react'
import { useState } from 'react'
import dynamic from 'next/dynamic'
import { Check, FileText, Package, Pencil, Send, Ship, Trash2, Truck, User, UserPen, Wallet, Weight, X } from 'lucide-react'
import { ShipmentTimeline } from '@/components/shipment-timeline'
import type { Shipment } from '@/types/database'
import { NewCargoRequest } from '@/components/new-cargo-request'
import { confirmDialog } from '@/components/confirm-dialog'
import { createClient } from '@/lib/supabase/client'
import { useProfile } from '@/lib/useProfile'
import { CARRIER_STAGES, carrierStage, type CargoRequest } from '@/lib/cargo-requests'
import { cn } from '@/lib/utils'
import { Chip } from '@/components/chip'

const day = (v: string) => new Date(v).toLocaleDateString('ru-RU')
const at = (v: string) => new Date(v).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

const ShipmentMap = dynamic(() => import('@/components/shipment-map').then(m => ({ default: m.ShipmentMap })), { ssr: false })
// Same white card and icon fields as the shipment card (ShipmentDetailInline).
const card = 'rounded-2xl bg-white px-4 py-3 ring-1 ring-slate-900/[0.04] shadow-[0_1px_3px_0_rgba(15,23,42,0.03),0_4px_16px_-4px_rgba(15,23,42,0.06)]'
const title = 'mb-2 text-[12px] uppercase tracking-wider text-slate-500'
function Field({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-start gap-2">
      <span className="mt-0.5 shrink-0 text-slate-400">{icon}</span>
      <div className="min-w-0"><p className="text-[11px] text-slate-400">{label}</p><p className="truncate text-[13px] font-semibold text-slate-900">{children || '—'}</p></div>
    </div>
  )
}
const money = (v: number | string | null | undefined) => v == null ? '' : `$${Number(v).toLocaleString('ru-RU')}`

// Request details, shared by the cargo requests list and the pipeline board. Laid out like the shipment card: container, participants, route timeline, map.
export function CargoRequestDialog({ request: r, onClose, onChanged }: { request: CargoRequest | null; onClose: () => void; onChange?: (r: CargoRequest) => void; onChanged?: () => void }) {
  const { hasRole } = useProfile()
  const [editing, setEditing] = useState(false)
  if (!r) return null
  if (editing) return <NewCargoRequest editId={r.id} onClose={() => setEditing(false)} onCreated={() => { onChanged?.(); onClose() }} />
  const number = r.request_number.toString().padStart(4, '0')
  // Items, replies and attachments go with it (cascade); a shipment already made from it stays.
  const remove = async () => {
    if (!(await confirmDialog(`Удалить заявку №${number}?\nОтменить нельзя.`, 'Удалить'))) return
    const { error } = await createClient().from('cargo_requests').delete().eq('id', r.id)
    if (error) return alert(`Не удалось удалить: ${error.message}`)
    onChanged?.()
    onClose()
  }
  const status = CARRIER_STAGES[carrierStage(r)]
  const items = [...r.cargo_request_items].sort((a, b) => a.position - b.position)
  // Carrier side, in order: request posted to its Telegram group → accepted → container provided.
  const steps = [
    { icon: Send, label: 'Отправлена перевозчику', done: !!r.carrier_message_id, note: r.carrier_message_id ? 'в Telegram' : 'не отправлялась' },
    { icon: Check, label: 'Принял', done: !!r.carrier_accepted_at, note: r.carrier_accepted_at ? `${r.carrier_accepted_by ?? ''} · ${at(r.carrier_accepted_at)}` : 'ждём' },
    { icon: Package, label: 'Контейнер поставлен', done: !!r.carrier_provided_at, note: r.carrier_provided_at ? `${r.container_number ?? ''} · ${at(r.carrier_provided_at)}` : '—' },
  ]

  // The request read as a shipment that has only its loading planned, for the shared timeline.
  const asShipment = { origin: r.origin, port: r.port, via: r.transit, destination_station: r.station, destination_city: r.destination, loading_date: r.loading_date, created_at: r.created_at } as Shipment
  const ic = 'h-3.5 w-3.5'

  return (
    <div data-overlay className="fixed inset-0 z-[100] flex items-end justify-center md:items-center md:p-4" onClick={onClose}
      onKeyDown={e => { if (e.key === 'Escape') onClose() }}>
      <div className="absolute inset-0 bg-black/30 backdrop-blur-sm animate-in fade-in duration-150" />
      <div role="dialog" aria-modal="true" aria-label={`Заявка №${r.request_number}`} onClick={e => e.stopPropagation()}
        className="relative mx-3 mb-3 flex max-h-[92vh] w-full flex-col overflow-hidden rounded-[28px] border border-white/60 bg-gradient-to-br from-indigo-50/70 via-white/60 to-violet-50/70 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_12px_40px_-4px_rgba(79,70,229,0.25),0_4px_12px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_0_rgba(255,255,255,0.8)] backdrop-blur-[24px] backdrop-saturate-200 animate-in slide-in-from-bottom duration-200 md:mx-0 md:mb-0 md:w-[90vw] md:max-w-[1000px] md:zoom-in-95">
        <div className="flex items-center gap-2 border-b border-white/60 px-5 pb-3 pt-4">
          <button type="button" onClick={onClose} aria-label="Закрыть" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/60 active:bg-white/90"><X className="h-4 w-4 text-slate-500" /></button>
          <div className="ml-1 min-w-0">
            <p className="truncate font-mono text-[17px] font-bold leading-6 text-slate-900">{r.container_number || 'Контейнер не указан'}</p>
            <p className="text-[12px] leading-4 text-slate-400">Заявка №{number}</p>
          </div>
          <Chip tone={status.tone}>{status.label}</Chip>
          {hasRole('admin', 'manager') && <>
            <button type="button" onClick={() => setEditing(true)} aria-label="Редактировать заявку" title="Редактировать заявку" className="ml-auto flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/60 active:bg-white/90 hover:bg-white"><Pencil className="h-4 w-4 text-slate-600" /></button>
            {/* Same rule as the cargo_requests_delete_guard trigger: once a container or a shipment exists, the request stays. */}
            {!r.shipment_id && !r.container_number && !r.carrier_provided_at && <button type="button" onClick={remove} aria-label="Удалить заявку" title="Удалить заявку" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/60 active:bg-white/90 hover:bg-red-50"><Trash2 className="h-4 w-4 text-slate-600" /></button>}
          </>}
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {r.is_demo && <p className="rounded-xl bg-indigo-50 p-3 text-[12px] text-indigo-700">Демонстрационная заявка. Все сведения вымышлены.</p>}

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className={card}>
              <p className={title}>Контейнер</p>
              <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                <Field icon={<Ship className={ic} />} label="Номер">{r.container_number}</Field>
                <Field icon={<Package className={ic} />} label="Размер">{`${r.container_size}ft`}</Field>
                <Field icon={<FileText className={ic} />} label="Тип">{r.container_type}</Field>
                <Field icon={<Package className={ic} />} label="Груз">{items.map(i => i.name).join(', ')}</Field>
                <Field icon={<Weight className={ic} />} label="Вес">{r.weight_kg ? `${Number(r.weight_kg).toLocaleString('ru-RU')} кг` : ''}</Field>
              </div>
            </div>
            <div className={card}>
              <p className={title}>Участники</p>
              <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                <Field icon={<User className={ic} />} label="Клиент">{r.client_name}</Field>
                <Field icon={<User className={ic} />} label="Отправитель">{r.sender?.name ?? r.sender_name}</Field>
                <Field icon={<Truck className={ic} />} label="Перевозчик">{r.carrier?.name ?? r.supplier}</Field>
                <Field icon={<UserPen className={ic} />} label="Заполнил">{r.creator?.full_name && `${r.creator.full_name} · ${day(r.created_at)}`}</Field>
              </div>
            </div>
          </div>

          <ShipmentTimeline shipment={asShipment} requestDate={r.created_at.slice(0, 10)} canEdit={false} onDate={() => {}} />

          <div className="grid grid-cols-1 gap-3 md:grid-cols-[1.6fr_1fr]">
            {/* Carrier side, in order: request posted to its Telegram group → accepted → container provided. */}
            <div className={card}>
              <p className={title}>Перевозчик</p>
              <div className="grid grid-cols-3 gap-2">
                {steps.map(({ icon: Icon, label, done, note }) => (
                  <div key={label} className={cn('rounded-xl p-2.5', done ? 'bg-slate-900 text-white' : 'bg-slate-50 text-slate-500')}>
                    <Icon className={cn('h-4 w-4', done ? 'text-white' : 'text-slate-400')} />
                    <p className={cn('mt-1.5 text-[12px] font-semibold leading-tight', done ? 'text-white' : 'text-slate-700')}>{label}</p>
                    <p className={cn('mt-0.5 truncate text-[11px]', done ? 'text-white/70' : 'text-slate-400')}>{note}</p>
                  </div>
                ))}
              </div>
            </div>
            <div className={card}>
              <p className={title}>Стоимость</p>
              <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                <Field icon={<Wallet className={ic} />} label="Доставка до РК">{money(r.delivery_cost)}</Field>
                <Field icon={<Wallet className={ic} />} label="Цена клиенту">{money(r.price)}</Field>
              </div>
            </div>
          </div>

          {!!r.cargo_request_replies?.length && (
            <div className={card}>
              <p className={title}>Ответы перевозчика</p>
              <div className="space-y-2">
                {[...r.cargo_request_replies].sort((a, b) => a.created_at.localeCompare(b.created_at)).map(reply => (
                  <div key={reply.id}>
                    <p className="text-[11px] text-slate-400">{reply.author} · {at(reply.created_at)}</p>
                    <p className="mt-0.5 whitespace-pre-wrap text-[13px] text-slate-800">{reply.text}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {r.notes && <p className={cn(card, 'whitespace-pre-wrap text-[13px] text-slate-600')}>{r.notes}</p>}

          <div className="h-[220px] overflow-hidden rounded-2xl shadow-[0_1px_3px_0_rgba(15,23,42,0.03),0_4px_16px_-4px_rgba(15,23,42,0.06)]">
            <ShipmentMap origin={r.origin} port={r.port} via={r.transit} border={r.station ?? null} destination={r.destination} />
          </div>
        </div>
      </div>
    </div>
  )
}
