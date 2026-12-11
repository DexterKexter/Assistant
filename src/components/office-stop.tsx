'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ArrowRight, CalendarDays, ChevronRight, Clock, Package, type LucideIcon } from 'lucide-react'
import { Chip } from '@/components/chip'
import { SearchInput } from '@/components/filter-bar'
import { StatCard } from '@/components/stat-card'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { useShipmentModal } from '@/lib/shipment-modal'
import { fmtDate } from '@/lib/utils'

export type Box = { id: string; number: string; size: number | null; client: string; route: string; carrier: string; where: string; date: string | null; days: number | null }
// since: what the date means; spent: what the days mean.
export type Stop = { label: string; href: string; icon: LucideIcon; since: string; spent: string; boxes: Box[] }

// Containers standing at one stop of the «Офис» strip. A row opens the shipment; closing it brings this list back.
export function StopDialog({ stop, onClose }: { stop: Stop; onClose: () => void }) {
  const { openShipment, selectedId } = useShipmentModal()
  const [find, setFind] = useState('')
  const boxes = [...stop.boxes].sort((a, b) => (b.days ?? -1) - (a.days ?? -1))
  const days = boxes.flatMap(b => b.days ?? [])
  const q = find.trim().toLowerCase()
  const shown = boxes.filter(b => `${b.number} ${b.client} ${b.route} ${b.carrier} ${b.where}`.toLowerCase().includes(q))

  return (
    <Dialog open={!selectedId} onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent className="flex max-h-[88dvh] flex-col gap-3 p-3 sm:max-w-3xl sm:p-4">
        <div className="flex items-center gap-3 pr-9">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600"><stop.icon className="size-[18px]" aria-hidden="true" /></span>
          <div className="min-w-0">
            <DialogTitle className="text-[17px] font-semibold leading-6 text-slate-900">{stop.label}</DialogTitle>
            <Link href={stop.href} className="inline-flex items-center gap-1 text-[12px] text-slate-500 hover:text-slate-900">Открыть раздел <ArrowRight className="size-3" aria-hidden="true" /></Link>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 max-sm:[&>div>div:first-child]:hidden max-sm:[&>div]:p-3">
          <StatCard icon={Package} label="Всего" value={boxes.length} />
          <StatCard icon={Clock} label="В среднем" value={days.length ? `${Math.round(days.reduce((t, d) => t + d, 0) / days.length)} дн.` : '—'} />
          <StatCard icon={CalendarDays} label="Максимум" value={days.length ? `${Math.max(...days)} дн.` : '—'} />
        </div>

        {boxes.length > 8 && <SearchInput value={find} onChange={setFind} placeholder="Контейнер, клиент, город" className="sm:w-full" />}

        <div className="min-h-0 flex-1 overflow-y-auto rounded-2xl bg-slate-100 p-1.5">
          {shown.length ? (
            <ul className="space-y-1">
              {shown.map(b => (
                <li key={b.id}>
                  <button type="button" onClick={() => openShipment(b.id)} className="flex w-full items-center gap-3 rounded-xl bg-white px-3 py-2.5 text-left transition-shadow hover:shadow-sm">
                    <span className="grid min-w-0 flex-1 gap-x-4 gap-y-1 sm:grid-cols-[1.15fr_1.3fr_1fr]">
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5"><span className="truncate font-mono text-[13px] font-semibold text-slate-900">{b.number}</span>{b.size && <Chip>{b.size}</Chip>}</span>
                        <span className="block truncate text-[12px] leading-5 text-slate-500">{b.client}</span>
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-[13px] leading-5 text-slate-800">{b.route}</span>
                        <span className="block truncate text-[12px] leading-5 text-slate-500">{b.carrier}</span>
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-[13px] leading-5 text-slate-800">{stop.since} {fmtDate(b.date)}</span>
                        <span className="block truncate text-[12px] leading-5 text-slate-500" title={b.where}>{b.where}</span>
                      </span>
                    </span>
                    <b className="w-14 shrink-0 text-right text-[14px] tabular-nums text-slate-900" title={stop.spent}>{b.days === null ? '—' : `${b.days} дн.`}</b>
                    <ChevronRight className="size-4 shrink-0 text-slate-400" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="py-10 text-center text-[13px] text-slate-500">{q ? 'Ничего не нашли' : 'Здесь пока нет контейнеров'}</p>}
        </div>
      </DialogContent>
    </Dialog>
  )
}
