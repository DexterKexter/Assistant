'use client'

import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { CHECKS, MANUAL, STEPS, shipState, type CheckKey } from '@/lib/next-step'
import { cn } from '@/lib/utils'
import type { Shipment } from '@/types/database'

// Inside the shipment: where it is («Что дальше» step) and its documents in process order.
// Hand marks (Договор, Инвойс, Коносамент, Реквизиты, Оплата, Возврат) toggle here — today's date or empty.
export function ShipmentChecklist({ shipment: s, toRussia, canEdit, onChange }: {
  shipment: Shipment; toRussia: boolean; canEdit: boolean; onChange: (patch: Partial<Shipment>) => void
}) {
  const [packingSent, setPackingSent] = useState(false)
  const [paidTx, setPaidTx] = useState(false)
  const [now] = useState(() => Date.now())
  useEffect(() => {
    createClient().from('loading_links').select('shipment_id').eq('shipment_id', s.id).not('submitted_at', 'is', null).limit(1)
      .then(({ data }) => setPackingSent(!!data?.length))
    createClient().from('transactions').select('id').eq('shipment_id', s.id).eq('type', 'income').limit(1)
      .then(({ data }) => setPaidTx(!!data?.length))
  }, [s.id])

  if (s.is_completed && !s.delivery_date) return null
  const { step, checks, manual } = shipState(s as never, { packingSent, toRussia, paidTx }, now)
  const st = STEPS.find(x => x.key === step)!
  const all = CHECKS.filter(c => checks[c.key] !== null)
  const have = all.filter(c => checks[c.key]).length

  async function toggle(k: CheckKey) {
    const patch = { [MANUAL[k]!]: checks[k] ? null : new Date().toLocaleDateString('sv-SE') }
    const { error } = await createClient().from('shipments').update(patch).eq('id', s.id)
    if (error) return alert(`Не сохранилось: ${error.message}`)
    onChange(patch as Partial<Shipment>)
  }

  return (
    <div className="rounded-2xl bg-white px-4 py-3 shadow-[0_1px_3px_0_rgba(15,23,42,0.03),0_4px_16px_-4px_rgba(15,23,42,0.06)] ring-1 ring-slate-900/[0.04]">
      <div className="mb-2 flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">{st.stage}</p>
          <p className="truncate text-[14px] font-semibold text-slate-900">{st.title}</p>
        </div>
        <span className="shrink-0 text-[12px] tabular-nums text-slate-500">Документы {have} из {all.length}</span>
      </div>
      <div className="mb-2 h-1 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-indigo-500" style={{ width: `${(have / all.length) * 100}%` }} /></div>
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5 lg:grid-cols-9">
        {all.map(c => {
          const ok = !!checks[c.key], can = canEdit && manual(c.key)
          return (
            <button key={c.key} type="button" disabled={!can} onClick={() => toggle(c.key)}
              title={can ? (ok ? 'Снять отметку' : 'Отметить: сделано сегодня') : ok ? 'Есть' : 'Появится само, когда добавят в перевозку'}
              className={cn('flex h-8 items-center gap-2 rounded-lg bg-slate-100 px-2.5 text-left text-[12px] font-medium transition-colors',
                ok ? 'text-slate-800' : 'text-slate-400', can ? 'cursor-pointer hover:bg-slate-200/70' : 'cursor-default')}>
              <span className={cn('flex size-4 shrink-0 items-center justify-center rounded-full', ok ? 'bg-indigo-600 text-white' : 'border-[1.5px] border-slate-300 bg-white')}>
                {ok && <Check className="size-3" strokeWidth={3} />}
              </span>
              <span className="truncate">{c.label}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
