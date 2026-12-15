'use client'

import type { ReactNode } from 'react'
import { Paperclip, X } from 'lucide-react'
import type { createClient } from '@/lib/supabase/client'
import { SearchableSelect } from '@/components/searchable-select'
import { safeName } from '@/lib/loading-sheet'
import { cn } from '@/lib/utils'

// Parts of every window that records money (a payment, an expense, any finance operation). The model is «Принять оплату»
// on Финансы → Перевозки: big amount with what is owed above it, accounts as a tap list, date and receipt in a quiet block, footer.

export const moneyLabelCls = 'mb-1 block text-[11px] font-medium uppercase tracking-wider text-slate-500'
export const moneyInputCls = 'h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-[13px] text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500/30 focus:border-indigo-300'

// 1. The one figure that matters. `side` = what is owed (right of the label), `note` = what is left after it, `currency` = select or a fixed tag.
// `readOnly`: the amount is the sum of MoneyItems below, not typed.
export function MoneyAmount({ label, value, onChange, side, currency, note, readOnly }: {
  label: string; value: string; onChange: (v: string) => void; side?: ReactNode; currency: ReactNode; note?: ReactNode; readOnly?: boolean
}) {
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500">{label}</span>
        {side && <span className="text-[12px] text-slate-500">{side}</span>}
      </div>
      <div className="flex h-14 items-center rounded-xl border border-slate-200 bg-white pl-4 pr-2 focus-within:border-indigo-300 focus-within:ring-1 focus-within:ring-indigo-500/30">
        <input readOnly={readOnly} autoFocus={!readOnly} onFocus={e => e.target.select()} aria-label={label} type="number" step="any" min="0" required inputMode="decimal" placeholder="0" value={value} onChange={e => onChange(e.target.value)}
          className="min-w-0 flex-1 bg-transparent font-heading text-[24px] font-bold tabular-nums text-slate-900 placeholder:font-normal placeholder:text-slate-300 focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none" />
        {currency}
      </div>
      {note}
    </div>
  )
}

// A currency that cannot change, in the place of the currency select.
export const MoneyCurrencyTag = ({ code }: { code: string }) => <span className="flex h-9 shrink-0 items-center rounded-lg bg-slate-100 px-2.5 text-[13px] font-semibold text-slate-700">{code}</span>

// What is left after the payment: grey while something remains, green when it closes the debt, amber when it is more.
export function MoneyLeftNote({ left, closed, fmt }: { left: number | null; closed: string; fmt: (n: number) => string }) {
  if (left == null) return null
  return (
    <p className={cn('mt-1.5 text-[12px]', left > 0 ? 'text-slate-500' : left === 0 ? 'text-emerald-600' : 'text-amber-600')}>
      {left > 0 ? <>После оплаты останется <span className="font-semibold tabular-nums">{fmt(left)}</span></> : left === 0 ? closed : <>Переплата <span className="font-semibold tabular-nums">{fmt(-left)}</span></>}
    </p>
  )
}

// 2. Which account: up to four are tapped in a list, more are picked from a search.
export function AccountPicker({ label, accounts, value, onChange }: {
  label: string; accounts: { id: string; name: string; currency: string }[]; value: string; onChange: (id: string) => void
}) {
  return (
    <div>
      <span className={moneyLabelCls}>{label}</span>
      {accounts.length > 4 ? (
        <SearchableSelect placeholder="Выберите счёт" options={accounts.map(a => ({ value: a.id, label: `${a.name} · ${a.currency}` }))} value={value} onChange={onChange} />
      ) : (
        <div role="radiogroup" aria-label="Счёт" className="grid gap-1 rounded-xl bg-slate-100 p-1">
          {accounts.map(a => (
            <button key={a.id} type="button" role="radio" aria-checked={a.id === value} onClick={() => onChange(a.id)}
              className={cn('flex h-10 items-center justify-between gap-3 rounded-lg px-3 text-left text-[13px]', a.id === value ? 'bg-white font-semibold text-slate-900 shadow-sm' : 'text-slate-600 hover:bg-white/60')}>
              <span className="flex min-w-0 items-center gap-2.5">
                <span className={cn('size-4 shrink-0 rounded-full border', a.id === value ? 'border-[5px] border-slate-900' : 'border-slate-300 bg-white')} aria-hidden="true" />
                <span className="truncate">{a.name}</span>
              </span>
              <span className="shrink-0 text-[12px] font-medium text-slate-400">{a.currency}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// 2b. What the payment covers, item by item (containers…): picked by search, each with its own amount. The total is their sum.
export type MoneyItem = { value: string; label: string; amount: string }
export function MoneyItems({ label, options, items, onChange }: {
  label: string; options: { value: string; label: string; amount: number | null }[]; items: MoneyItem[]; onChange: (items: MoneyItem[]) => void
}) {
  const picked = new Set(items.map(i => i.value))
  const add = (v: string) => { const o = options.find(o => o.value === v); if (o) onChange([...items, { value: o.value, label: o.label, amount: o.amount ? String(o.amount) : '' }]) }
  return (
    <div>
      <span className={moneyLabelCls}>{label}</span>
      <div className="space-y-1.5 rounded-xl bg-slate-100 p-1.5">
        {items.map(it => (
          <div key={it.value} className="flex items-center gap-2 rounded-lg bg-white py-1 pl-3 pr-1">
            <span className="min-w-0 flex-1 truncate text-[13px] text-slate-700">{it.label}</span>
            <input aria-label={`Сумма за ${it.label}`} type="number" step="any" min="0" required inputMode="decimal" placeholder="0" value={it.amount}
              onChange={e => onChange(items.map(x => (x.value === it.value ? { ...x, amount: e.target.value } : x)))}
              className={cn(moneyInputCls, 'h-8 w-28 text-right tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none')} />
            <button type="button" aria-label={`Убрать ${it.label}`} onClick={() => onChange(items.filter(x => x.value !== it.value))} className="flex size-8 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X className="size-4" /></button>
          </div>
        ))}
        {/* Remounted after each pick (key): the field empties and the list closes instead of keeping the picked label. */}
        <SearchableSelect key={items.length} placeholder={items.length ? 'Добавить ещё' : 'Выбрать — или оставить общей оплатой'} options={options.filter(o => !picked.has(o.value)).map(o => ({ value: o.value, label: `${o.label} · ${o.amount ? `$${o.amount.toLocaleString('ru-RU')}` : 'нет цены'}` }))} value="" onChange={add} />
      </div>
    </div>
  )
}

// 3. Secondary, quiet block: the date, the receipt, and any extra rows (children) such as a comment.
export function MoneyDetails({ date, onDate, files, onFiles, children }: {
  date: string; onDate: (v: string) => void; files: File[]; onFiles: (f: File[]) => void; children?: ReactNode
}) {
  return (
    <div className="divide-y divide-slate-200/70 rounded-xl bg-slate-100 px-3">
      {children}
      <label className="flex h-12 items-center justify-between gap-3">
        <span className="text-[13px] text-slate-600">Дата оплаты</span>
        <input type="date" required value={date} onChange={e => onDate(e.target.value)} className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-[13px] tabular-nums text-slate-700 focus:border-indigo-300 focus:outline-none" />
      </label>
      <div className="py-2">
        <div className="flex h-8 items-center justify-between gap-3">
          <span className="text-[13px] text-slate-600">Чек или фото</span>
          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-dashed border-slate-300 bg-white px-2.5 text-[13px] font-medium text-slate-600 hover:border-indigo-400 hover:text-indigo-600">
            <Paperclip className="size-3.5" aria-hidden="true" />Прикрепить
            <input type="file" multiple className="hidden" onChange={e => { onFiles([...files, ...Array.from(e.target.files ?? [])]); e.target.value = '' }} />
          </label>
        </div>
        {files.length > 0 && (
          <ul className="mt-2 space-y-1">
            {files.map((file, i) => (
              <li key={i} className="flex items-center gap-2 rounded-lg bg-white py-1 pl-2.5 pr-1 text-[13px] text-slate-700">
                <Paperclip className="size-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{file.name}</span>
                <button type="button" aria-label={`Убрать ${file.name}`} onClick={() => onFiles(files.filter((_, j) => j !== i))}
                  className="flex size-6 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X className="size-3.5" /></button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

// A text row inside MoneyDetails, e.g. «За что».
export function MoneyTextRow({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <label className="flex h-12 items-center justify-between gap-3">
      <span className="shrink-0 text-[13px] text-slate-600">{label}</span>
      <input value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder}
        className="h-8 w-full max-w-[240px] rounded-lg border border-slate-200 bg-white px-2 text-right text-[13px] text-slate-700 placeholder:text-slate-400 focus:border-indigo-300 focus:outline-none" />
    </label>
  )
}

// 4. Footer: cancel and the action, which names the sum.
export function MoneyFooter({ onCancel, saving, label }: { onCancel: () => void; saving: boolean; label: string }) {
  return (
    <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-4">
      <button type="button" onClick={onCancel} className="inline-flex h-10 items-center rounded-lg border border-slate-200 bg-white px-4 text-[13px] font-medium text-slate-700 hover:bg-slate-50">Отмена</button>
      <button type="submit" disabled={saving} className="inline-flex h-10 items-center justify-center rounded-lg bg-slate-900 px-5 text-[13px] font-semibold text-white hover:bg-slate-800 disabled:opacity-50">{saving ? 'Записываю…' : label}</button>
    </div>
  )
}

// Receipts go to the shipment-docs bucket under `folder`; returns public links, or the error text.
export async function uploadReceipts(db: ReturnType<typeof createClient>, folder: string, files: File[]): Promise<string[] | string> {
  const urls: string[] = []
  for (const [i, file] of files.entries()) {
    const path = `${folder}/${Date.now()}_${i}_${safeName(file.name)}`
    const { error } = await db.storage.from('shipment-docs').upload(path, file, { contentType: file.type || undefined })
    if (error) return `Не удалось загрузить «${file.name}»: ${error.message}`
    urls.push(db.storage.from('shipment-docs').getPublicUrl(path).data.publicUrl)
  }
  return urls
}
