'use client'

import type { ReactNode } from 'react'
import { useState } from 'react'
import { Check, Package, Send, Truck, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { CARGO_STATUSES, type CargoRequest } from '@/lib/cargo-requests'
import { ContainerArt, containerTypeColor } from '@/components/container-art'
import { cn } from '@/lib/utils'

const day = (v: string) => new Date(v).toLocaleDateString('ru-RU')
const at = (v: string) => new Date(v).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-2.5">
      <dt className="shrink-0 text-[13px] text-slate-500">{label}</dt>
      <dd className="min-w-0 truncate text-right text-[13px] font-medium text-slate-900">{children}</dd>
    </div>
  )
}

// Request details, shared by the cargo requests list and the pipeline board. Same glass sheet as the other windows.
export function CargoRequestDialog({ request: r, onClose, onChange }: { request: CargoRequest | null; onClose: () => void; onChange: (r: CargoRequest) => void }) {
  const [error, setError] = useState('')
  if (!r) return null
  const status = CARGO_STATUSES[r.status]
  const items = [...r.cargo_request_items].sort((a, b) => a.position - b.position)
  // Carrier side, in order: request posted to its Telegram group → accepted → container provided.
  const steps = [
    { icon: Send, label: 'Отправлена перевозчику', done: !!r.carrier_message_id, note: r.carrier_message_id ? 'в Telegram' : 'не отправлялась' },
    { icon: Check, label: 'Принял', done: !!r.carrier_accepted_at, note: r.carrier_accepted_at ? `${r.carrier_accepted_by ?? ''} · ${at(r.carrier_accepted_at)}` : 'ждём' },
    { icon: Package, label: 'Контейнер дан', done: !!r.carrier_provided_at, note: r.carrier_provided_at ? `${r.container_number ?? ''} · ${at(r.carrier_provided_at)}` : '—' },
  ]

  const saveSupplier = async (value: string) => {
    const supplier = value.trim() || null
    if (supplier === (r.supplier ?? null)) return
    const { error } = await createClient().from('cargo_requests').update({ supplier }).eq('id', r.id)
    if (error) setError('Не удалось сохранить перевозчика.')
    else { setError(''); onChange({ ...r, supplier }) }
  }

  return (
    <div data-overlay className="fixed inset-0 z-[100] flex items-end justify-center md:items-center md:p-4" onClick={onClose}
      onKeyDown={e => { if (e.key === 'Escape') onClose() }}>
      <div className="absolute inset-0 bg-black/30 backdrop-blur-sm animate-in fade-in duration-150" />
      <div role="dialog" aria-modal="true" aria-label={`Заявка №${r.request_number}`} onClick={e => e.stopPropagation()}
        className="relative mx-3 mb-3 flex max-h-[92vh] w-full flex-col overflow-hidden rounded-[28px] border border-white/60 bg-gradient-to-br from-indigo-50/70 via-white/60 to-violet-50/70 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_12px_40px_-4px_rgba(79,70,229,0.25),0_4px_12px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_0_rgba(255,255,255,0.8)] backdrop-blur-[24px] backdrop-saturate-200 animate-in slide-in-from-bottom duration-200 md:mx-0 md:mb-0 md:max-w-[600px] md:zoom-in-95">
        <div className="flex items-start justify-between gap-3 border-b border-white/60 px-5 pb-3 pt-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="font-heading text-[17px] font-bold text-slate-900">Заявка №{r.request_number.toString().padStart(4, '0')}</p>
              <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', status.className)}>{status.label}</span>
            </div>
            <p className="mt-0.5 truncate text-[13px] text-slate-500">{[r.client_name, r.phone].filter(Boolean).join(' · ')}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Закрыть" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/50 active:bg-white/80"><X className="h-4 w-4 text-slate-500" /></button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
          {r.is_demo && <p className="rounded-xl bg-indigo-50 p-3 text-[12px] text-indigo-700">Демонстрационная заявка. Все сведения вымышлены.</p>}

          {/* What and where: the container picture, route and loading date. */}
          <div className="flex items-center gap-4 rounded-2xl bg-white p-4 ring-1 ring-slate-900/[0.04]">
            <div className="w-28 shrink-0"><ContainerArt size={String(r.container_size)} color={containerTypeColor(r.container_type ?? '')} number={r.container_number} /></div>
            <div className="min-w-0">
              <p className="truncate font-heading text-[17px] font-bold text-slate-900">{r.origin || '—'} → {r.destination || '—'}</p>
              <p className="mt-0.5 text-[13px] text-slate-500">{[`${r.container_size} ft`, r.container_type, r.via && `через ${r.via}`].filter(Boolean).join(' · ')}</p>
              <p className="mt-1.5 text-[13px] text-slate-700">Загрузка: <b>{r.loading_date ? day(r.loading_date) : 'дата не указана'}</b></p>
            </div>
          </div>

          {/* Carrier progress: three steps, done ones dark. */}
          <div className="grid grid-cols-3 gap-2">
            {steps.map(({ icon: Icon, label, done, note }) => (
              <div key={label} className={cn('rounded-2xl p-3', done ? 'bg-slate-900 text-white' : 'bg-white text-slate-500 ring-1 ring-slate-900/[0.04]')}>
                <Icon className={cn('h-4 w-4', done ? 'text-white' : 'text-slate-400')} />
                <p className={cn('mt-2 text-[12px] font-semibold leading-tight', done ? 'text-white' : 'text-slate-700')}>{label}</p>
                <p className={cn('mt-0.5 truncate text-[11px]', done ? 'text-white/70' : 'text-slate-400')}>{note}</p>
              </div>
            ))}
          </div>

          <dl className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white ring-1 ring-slate-900/[0.04]">
            <div className="flex items-center justify-between gap-4 px-4 py-1.5">
              <dt className="flex shrink-0 items-center gap-1.5 text-[13px] text-slate-500"><Truck className="h-3.5 w-3.5" />Перевозчик</dt>
              {/* Uncontrolled + save on blur: the carrier is often known only after the request arrives. */}
              <dd className="min-w-0 flex-1"><input key={r.id} maxLength={120} defaultValue={r.supplier ?? ''} placeholder="Не указан" onBlur={e => saveSupplier(e.target.value)}
                className="h-9 w-full rounded-lg border border-transparent bg-transparent px-2 text-right text-[13px] font-medium text-slate-900 placeholder:text-slate-400 hover:border-slate-200 focus:border-indigo-300 focus:bg-white focus:outline-none" /></dd>
            </div>
            {r.sender_name && <Row label="Отправитель">{r.sender_name}</Row>}
            {r.weight_kg && <Row label="Вес">{Number(r.weight_kg).toLocaleString('ru-RU')} кг</Row>}
            <Row label="Создана">{day(r.created_at)}</Row>
          </dl>
          {error && <p role="alert" className="text-[12px] text-red-600">{error}</p>}

          {!!r.cargo_request_replies?.length && (
            <div className="space-y-2">
              <p className="text-[12px] font-medium uppercase tracking-wider text-slate-500">Ответы перевозчика</p>
              {[...r.cargo_request_replies].sort((a, b) => a.created_at.localeCompare(b.created_at)).map(reply => (
                <div key={reply.id} className="rounded-2xl bg-white p-3 ring-1 ring-slate-900/[0.04]">
                  <p className="text-[11px] text-slate-400">{reply.author} · {at(reply.created_at)}</p>
                  <p className="mt-1 whitespace-pre-wrap text-[13px] text-slate-800">{reply.text}</p>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-2">
            <p className="text-[12px] font-medium uppercase tracking-wider text-slate-500">Груз</p>
            {items.length ? (
              <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white ring-1 ring-slate-900/[0.04]">
                {items.map(item => (
                  <li key={item.id} className="flex items-center gap-3 px-4 py-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100"><Package className="h-4 w-4 text-slate-600" /></div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-semibold text-slate-900">{item.name}</p>
                      <p className="truncate text-[12px] text-slate-400">{[item.packages && `${item.packages} мест`, item.weight_kg && `${item.weight_kg} кг`, item.volume_m3 && `${item.volume_m3} м³`, item.notes].filter(Boolean).join(' · ') || 'без деталей'}</p>
                    </div>
                    <p className="shrink-0 text-[14px] font-semibold tabular-nums text-slate-900">{item.quantity} {item.unit}</p>
                  </li>
                ))}
              </ul>
            ) : <p className="rounded-2xl bg-white p-4 text-[13px] text-slate-500 ring-1 ring-slate-900/[0.04]">Клиент ещё не добавил товары.</p>}
          </div>

          {r.notes && <p className="whitespace-pre-wrap rounded-2xl bg-white p-4 text-[13px] text-slate-600 ring-1 ring-slate-900/[0.04]">{r.notes}</p>}
        </div>
      </div>
    </div>
  )
}
