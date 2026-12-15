'use client'

import { useEffect, useState } from 'react'
import { Container, Plus } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

// «+ Цена» in an empty price cell: the dashed button and the window it opens, for one dollar figure of one shipment —
// what the client pays (price) or what the supplier charges (delivery_cost). Hints are past figures, filled in by a click.
export type PriceHint = { label: string; note: string; price: number }

const usd = (n: number) => `$${Math.round(n).toLocaleString('ru-RU')}`

export function AddPriceButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={e => { e.stopPropagation(); onClick() }}
      className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-lg border border-dashed border-slate-300 px-2 text-[12px] font-medium text-slate-500 hover:border-indigo-400 hover:bg-indigo-50/60 hover:text-indigo-600">
      <Plus className="size-3.5" aria-hidden="true" />Цена
    </button>
  )
}

export function PriceDialog({ title, description, field, row, detail, loadHints, onClose, onSaved }: {
  title: string; description: string; field: 'price' | 'delivery_cost'; row: { id: string; container_number: string | null }; detail: string
  loadHints: () => Promise<PriceHint[]>; onClose: () => void; onSaved: (price: number) => void
}) {
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [hints, setHints] = useState<PriceHint[] | null>(null)
  useEffect(() => { loadHints().then(setHints) }, [row.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const price = Number(value)
    if (!(price > 0)) return setError('Впишите сумму больше нуля')
    setSaving(true)
    // .select() returns nothing when RLS silently blocks the update.
    const { data, error } = await createClient().from('shipments').update({ [field]: price }).eq('id', row.id).select('id')
    setSaving(false)
    if (error || !data?.length) return setError('Не удалось сохранить: ' + (error?.message ?? 'нет прав'))
    onSaved(price)
  }
  return (
    <Dialog open onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent className="gap-5 p-5 sm:max-w-[400px]">
        <DialogHeader className="gap-1">
          <DialogTitle className="font-heading text-[18px] font-bold leading-tight text-slate-900">{title}</DialogTitle>
          <DialogDescription className="text-[13px] text-slate-500">{description}</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="min-w-0 space-y-4">
          <div className="flex items-center gap-3 rounded-xl bg-slate-100 p-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-white text-slate-500"><Container className="size-4" aria-hidden="true" /></div>
            <div className="min-w-0">
              <p className="whitespace-nowrap text-[13px] font-semibold tabular-nums text-slate-900">{row.container_number || 'Без номера'}</p>
              <p className="truncate text-[12px] text-slate-500">{detail}</p>
            </div>
          </div>
          <label className="block">
            <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-slate-500">Цена, $</span>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[15px] text-slate-400">$</span>
              <input autoFocus required type="number" min="0" step="any" inputMode="decimal" placeholder="0" value={value} onChange={e => { setValue(e.target.value); setError('') }}
                className="h-11 w-full rounded-lg border border-slate-200 bg-white pl-7 pr-3 text-[17px] font-semibold tabular-nums text-slate-900 placeholder:font-normal placeholder:text-slate-300 focus:border-indigo-300 focus:outline-none focus:ring-1 focus:ring-indigo-500/30" />
            </div>
          </label>
          {hints === null ? <div className="skeleton h-11 w-full rounded-lg" /> : hints.length > 0 && (
            <div>
              <p className="mb-1 text-[11px] font-medium uppercase tracking-wider text-slate-500">По прошлым перевозкам</p>
              <div className="space-y-1.5">
                {hints.map(h => (
                  <button key={h.label} type="button" onClick={() => { setValue(String(h.price)); setError('') }}
                    className={cn('flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left hover:border-indigo-300 hover:bg-indigo-50/50',
                      Number(value) === h.price ? 'border-indigo-300 bg-indigo-50/50' : 'border-slate-200 bg-white')}>
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-medium text-slate-800">{h.label}</span>
                      <span className="block text-[12px] text-slate-500">{h.note}</span>
                    </span>
                    <span className="shrink-0 whitespace-nowrap text-[14px] font-semibold tabular-nums text-slate-900">{usd(h.price)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {error && <p role="alert" className="text-[13px] text-red-600">{error}</p>}
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button type="button" onClick={onClose} className="inline-flex h-9 items-center rounded-lg border border-slate-200 bg-white px-4 text-[13px] font-medium text-slate-700 hover:bg-slate-50">Отмена</button>
            <button type="submit" disabled={saving} className="inline-flex h-9 items-center justify-center rounded-lg bg-slate-900 px-4 text-[13px] font-medium text-white hover:bg-slate-800 disabled:opacity-50">{saving ? 'Сохраняю…' : 'Сохранить'}</button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
