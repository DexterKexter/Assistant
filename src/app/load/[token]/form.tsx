'use client'

import { useRef, useState } from 'react'
import { shrinkAll, shrinkImage } from '@/lib/shrink-image'
import { Camera, CheckCircle2, FileText, Paperclip, Plus, ScanLine, Trash2, X } from 'lucide-react'
import { ContainerArt, containerTypeColor } from '@/components/container-art'
import { MAX_FILES, MAX_FILE_MB, cleanItems, itemsTotal } from '@/lib/loading-sheet'
import type { Shipment } from './page'

// Bilingual (RU / EN): clients and their suppliers are in Dubai, China, Kazakhstan and Russia.
type Row = { name: string; qty: string; weight_kg: string }
const blank = (): Row => ({ name: '', qty: '', weight_kg: '' })
const cell = 'h-11 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-[15px] text-slate-900 placeholder:text-slate-400 focus:border-indigo-300 focus:outline-none focus:ring-2 focus:ring-indigo-500/20'

export function LoadingSheetForm({ token, shipment: s }: { token: string; shipment: Shipment }) {
  const [rows, setRows] = useState<Row[]>(s.packing_list?.length
    ? s.packing_list.map(i => ({ name: i.name, qty: String(i.qty), weight_kg: i.weight_kg == null ? '' : String(i.weight_kg) }))
    : [blank(), blank(), blank()])
  const [notes, setNotes] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [invoice, setInvoice] = useState<File | null>(null)
  const [state, setState] = useState<'idle' | 'sending' | 'scanning' | 'done'>('idle')
  const [error, setError] = useState('')
  const table = useRef<HTMLDivElement>(null)

  const setCell = (i: number, k: keyof Row, v: string) => setRows(r => r.map((x, j) => j === i ? { ...x, [k]: v } : x))
  // New row and focus its name, so a long list is typed without the mouse.
  const addRow = () => {
    setRows(r => [...r, blank()])
    requestAnimationFrame(() => table.current?.querySelectorAll<HTMLInputElement>('input[data-name]')[rows.length]?.focus())
  }
  const addFiles = async (list: FileList | null) => {
    if (!list) return
    const next = [...files, ...await shrinkAll(Array.from(list))] // phone photos are shrunk before upload (the server refuses huge bodies)
    if (next.length > MAX_FILES) return setError(`Не больше ${MAX_FILES} файлов · Max ${MAX_FILES} files`)
    if (next.some(x => x.size > MAX_FILE_MB * 1024 * 1024)) return setError(`Файл больше ${MAX_FILE_MB} МБ · File over ${MAX_FILE_MB} MB`)
    setError(''); setFiles(next)
  }

  // Photo / PDF of a list → rows. They replace the empty rows and are added after filled ones; the client checks them.
  const scan = async (picked: File | undefined) => {
    if (!picked) return
    setState('scanning'); setError('')
    const file = await shrinkImage(picked)
    const body = new FormData(); body.set('file', file)
    const res = await fetch(`/api/load/${token}/parse`, { method: 'POST', body })
    const json = await res.json().catch(() => null)
    setState('idle')
    if (!res.ok || !json?.items) return setError(json?.error ?? 'Не удалось распознать · Could not read the list')
    if (!json.items.length) return setError('Строк не нашлось · No rows found')
    const found: Row[] = json.items.map((i: { name: string; qty: number | null; weight_kg: number | null }) => ({ name: i.name, qty: i.qty == null ? '' : String(i.qty), weight_kg: i.weight_kg == null ? '' : String(i.weight_kg) }))
    setRows(r => [...r.filter(x => x.name || x.qty || x.weight_kg), ...found])
    setFiles(f => [...f, file]) // the original goes along as a document
  }

  const parsed = cleanItems(rows)
  const total = 'items' in parsed ? itemsTotal(parsed.items) : null

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if ('error' in parsed) return setError(parsed.error)
    // One request carries everything and the server takes about 4 MB: past that, ask to send the files in two goes.
    const total = [...files, ...(invoice ? [invoice] : [])].reduce((n, f) => n + f.size, 0)
    if (total > 4 * 1024 * 1024) return setError('Файлы слишком большие вместе — отправьте часть, потом остальные · Files too large together — send some, then the rest')
    setState('sending'); setError('')
    const body = new FormData()
    body.set('items', JSON.stringify(parsed.items))
    body.set('notes', notes)
    files.forEach(x => body.append('files', x))
    if (invoice) body.append('invoice', invoice)
    const res = await fetch(`/api/load/${token}`, { method: 'POST', body })
    if (res.ok) { setState('done'); setFiles([]); setInvoice(null); setNotes(''); return }
    setState('idle')
    setError((await res.json().catch(() => null))?.error ?? 'Ошибка, попробуйте ещё раз · Error, try again')
  }

  if (state === 'done') return (
    <main className="flex min-h-dvh items-center justify-center bg-slate-50 p-6 text-center">
      <div>
        <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" strokeWidth={1.6} />
        <p className="mt-3 font-heading text-[20px] font-bold text-slate-900">Спасибо! · Thank you!</p>
        <p className="mt-1 text-[14px] text-slate-500">Список отправлен в STI Logistics · Sent to STI Logistics</p>
        <button onClick={() => setState('idle')} className="mt-5 h-10 rounded-xl border border-slate-200 bg-white px-4 text-[14px] font-medium text-slate-700">Изменить · Edit</button>
      </div>
    </main>
  )

  const route = [s.origin, s.destination_city || s.destination_station].filter(Boolean).join(' → ')
  return (
    <main className="min-h-dvh bg-slate-50 px-4 py-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      <form onSubmit={submit} className="mx-auto max-w-2xl space-y-4">
        <div>
          <p className="text-[12px] font-semibold uppercase tracking-wider text-indigo-600">STI Logistics</p>
          <h1 className="mt-1 font-heading text-[22px] font-bold leading-tight text-slate-900">Загрузочный лист</h1>
          <p className="text-[14px] text-slate-500">Packing list — что загружено в контейнер · what is loaded</p>
        </div>

        <div className="flex items-center gap-4 rounded-2xl bg-white p-4 ring-1 ring-slate-900/[0.04]">
          <div className="w-24 shrink-0"><ContainerArt size={String(s.container_size ?? 40)} color={containerTypeColor(s.container_type ?? '')} /></div>
          <div className="min-w-0">
            <p className="whitespace-nowrap font-mono text-[18px] font-bold text-slate-900">{s.container_number || '—'}</p>
            <p className="text-[13px] text-slate-500">{[s.container_size && `${s.container_size} ft`, route].filter(Boolean).join(' · ')}</p>
          </div>
        </div>

        {/* Fastest way: a photo of the list already on paper. */}
        <label className={`flex cursor-pointer items-center gap-3 rounded-2xl bg-indigo-50 p-4 ring-1 ring-indigo-100 hover:bg-indigo-100/70 ${state === 'scanning' ? 'pointer-events-none opacity-60' : ''}`}>
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-indigo-600 shadow-sm"><ScanLine className="h-5 w-5" /></div>
          <div className="min-w-0">
            <p className="text-[14px] font-semibold text-indigo-700">{state === 'scanning' ? 'Распознаём… · Reading…' : 'Распознать по фото · Scan a list'}</p>
            <p className="text-[12px] text-indigo-600/80">Фото, PDF или Excel списка — строки заполнятся сами · Photo, PDF or Excel fills the rows</p>
          </div>
          <input type="file" accept="image/*,application/pdf,.xlsx" className="hidden" onChange={e => { scan(e.target.files?.[0]); e.target.value = '' }} />
        </label>

        <div ref={table} className="rounded-2xl bg-white p-3 ring-1 ring-slate-900/[0.04] sm:p-4">
          <div className="mb-2 hidden grid-cols-[1fr_88px_104px_36px] gap-2 px-1 text-[12px] font-medium text-slate-500 sm:grid">
            <span>Наименование* · Item</span><span>Кол-во* · Qty</span><span>Вес, кг · Weight</span><span />
          </div>
          <div className="space-y-3 sm:space-y-2">
            {rows.map((r, i) => (
              // Phone: name on its own line, quantity and weight under it. Desktop: one line.
              <div key={i} className="grid grid-cols-[1fr_1fr_36px] gap-2 rounded-2xl bg-slate-50 p-2 sm:grid-cols-[1fr_88px_104px_36px] sm:bg-transparent sm:p-0">
                <input data-name className={`${cell} col-span-3 sm:col-span-1`} value={r.name} onChange={e => setCell(i, 'name', e.target.value)} placeholder={`${i + 1}. Наименование · Item`} aria-label={`Строка ${i + 1}: наименование`} />
                <input className={cell} inputMode="decimal" value={r.qty} onChange={e => setCell(i, 'qty', e.target.value)} placeholder="Кол-во · Qty" aria-label={`Строка ${i + 1}: количество`} />
                <input className={cell} inputMode="decimal" value={r.weight_kg} onChange={e => setCell(i, 'weight_kg', e.target.value)} placeholder="кг · kg" aria-label={`Строка ${i + 1}: вес`}
                  onKeyDown={e => { if (e.key === 'Enter' && i === rows.length - 1) { e.preventDefault(); addRow() } }} />
                <button type="button" onClick={() => setRows(rows.length > 1 ? rows.filter((_, j) => j !== i) : [blank()])} aria-label={`Удалить строку ${i + 1}`}
                  className="flex h-11 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-red-50 hover:text-red-500"><Trash2 className="h-4 w-4" /></button>
              </div>
            ))}
          </div>
          <div className="mt-3 flex items-center justify-between gap-2">
            <button type="button" onClick={addRow} className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-dashed border-slate-300 px-3.5 text-[14px] font-medium text-slate-600 hover:border-indigo-300 hover:text-indigo-600">
              <Plus className="h-4 w-4" /> Строка · Row
            </button>
            {total && total.rows > 0 && (
              <p className="text-right text-[13px] text-slate-500">
                {total.rows} поз. · <b className="text-slate-900">{total.qty.toLocaleString('ru-RU')}</b> мест{total.weight ? <> · <b className="text-slate-900">{total.weight.toLocaleString('ru-RU')}</b> кг</> : null}
              </p>
            )}
          </div>
        </div>

        {/* The invoice on its own: it marks «Инвойс» for the team, separate from cargo photos and other papers. */}
        <label className="flex cursor-pointer items-center gap-3 rounded-2xl bg-white p-4 ring-1 ring-slate-900/[0.04] hover:bg-slate-50">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600"><FileText className="h-5 w-5" /></div>
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-semibold text-slate-900">Инвойс · Invoice</p>
            <p className="truncate text-[12px] text-slate-500">{invoice ? invoice.name : 'PDF, Excel или фото · PDF, Excel or photo'}</p>
          </div>
          {invoice && <button type="button" onClick={e => { e.preventDefault(); setInvoice(null) }} aria-label="Убрать инвойс" className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-200"><X className="h-4 w-4" /></button>}
          <input type="file" accept="image/*,.pdf,.xls,.xlsx,.doc,.docx" className="hidden" onChange={async e => { const f = e.target.files?.[0]; e.target.value = ''; setInvoice(f ? await shrinkImage(f) : null) }} />
        </label>

        <div className="space-y-3 rounded-2xl bg-white p-4 ring-1 ring-slate-900/[0.04]">
          <div className="grid grid-cols-2 gap-3">
            <label className="flex h-16 cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-200 text-[13px] font-medium text-slate-600 hover:border-indigo-300 hover:bg-indigo-50/40">
              <Camera className="h-5 w-5 text-slate-400" />Фото груза · Photo
              <input type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={e => { addFiles(e.target.files); e.target.value = '' }} />
            </label>
            <label className="flex h-16 cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-200 text-[13px] font-medium text-slate-600 hover:border-indigo-300 hover:bg-indigo-50/40">
              <Paperclip className="h-5 w-5 text-slate-400" />Документ · File
              <input type="file" accept="image/*,.pdf,.xls,.xlsx,.doc,.docx" multiple className="hidden" onChange={e => { addFiles(e.target.files); e.target.value = '' }} />
            </label>
          </div>
          {files.length > 0 && (
            <ul className="divide-y divide-slate-100 rounded-xl bg-slate-50">
              {files.map((x, i) => (
                <li key={i} className="flex items-center gap-2 px-3 py-2 text-[13px]">
                  {x.type.startsWith('image/') ? <Camera className="h-4 w-4 shrink-0 text-slate-400" /> : <FileText className="h-4 w-4 shrink-0 text-slate-400" />}
                  <span className="min-w-0 flex-1 truncate text-slate-700">{x.name}</span>
                  <span className="shrink-0 text-[12px] text-slate-400">{(x.size / 1024 / 1024).toFixed(1)} МБ</span>
                  <button type="button" onClick={() => setFiles(files.filter((_, j) => j !== i))} aria-label={`Убрать ${x.name}`} className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-200"><X className="h-4 w-4" /></button>
                </li>
              ))}
            </ul>
          )}
          <textarea className={`${cell} h-20 py-2.5`} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Комментарий · Notes" aria-label="Комментарий" />
        </div>

        {error && <p role="alert" className="text-[14px] text-red-600">{error}</p>}
        <button type="submit" disabled={state !== 'idle'} className="h-12 w-full rounded-xl bg-slate-900 text-[15px] font-semibold text-white hover:bg-slate-800 disabled:opacity-60">
          {state === 'sending' ? 'Отправка… · Sending…' : 'Отправить · Submit'}
        </button>
      </form>
    </main>
  )
}
