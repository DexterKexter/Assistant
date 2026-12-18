'use client'

import { useState } from 'react'
import { shrinkAll, shrinkImage } from '@/lib/shrink-image'
import { Camera, CheckCircle2, FileText, Paperclip, X } from 'lucide-react'
import { ContainerArt, containerTypeColor } from '@/components/container-art'
import { MAX_FILES, MAX_FILE_MB, cleanItems, itemsTotal, listText, parseListText } from '@/lib/loading-sheet'
import type { Shipment } from './page'

// Bilingual (RU / EN): clients and their suppliers are in Dubai, China, Kazakhstan and Russia.
// One text box instead of a table: clients type the cargo as a plain list anyway («Двигатели 120»), so the page takes it as is.
const card = 'rounded-2xl bg-white p-4 ring-1 ring-slate-900/[0.04]'
const pick = 'flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white text-[15px] font-medium text-slate-700 hover:bg-slate-50'

export function LoadingSheetForm({ token, shipment: s }: { token: string; shipment: Shipment }) {
  const [text, setText] = useState(listText(s.packing_list ?? []))
  const [files, setFiles] = useState<File[]>([])
  const [invoice, setInvoice] = useState<File | null>(null)
  const [state, setState] = useState<'idle' | 'sending' | 'scanning' | 'done'>('idle')
  const [error, setError] = useState('')

  const addFiles = async (list: FileList | null) => {
    if (!list) return
    const next = [...files, ...await shrinkAll(Array.from(list))] // phone photos are shrunk before upload (the server refuses huge bodies)
    if (next.length > MAX_FILES) return setError(`Не больше ${MAX_FILES} файлов · Max ${MAX_FILES} files`)
    if (next.some(x => x.size > MAX_FILE_MB * 1024 * 1024)) return setError(`Файл больше ${MAX_FILE_MB} МБ · File over ${MAX_FILE_MB} MB`)
    setError(''); setFiles(next)
  }

  // Photo / PDF / Excel of a ready list → lines added to the text; the client checks them.
  const scan = async (picked: File | undefined) => {
    if (!picked) return
    setState('scanning'); setError('')
    const file = await shrinkImage(picked)
    const body = new FormData(); body.set('file', file)
    const res = await fetch(`/api/load/${token}/parse`, { method: 'POST', body })
    const json = await res.json().catch(() => null)
    setState('idle')
    setFiles(f => [...f, file]) // the original goes along as a document, read or not
    if (!res.ok || !json?.items?.length) return setError('Не удалось прочитать список — файл приложен, допишите товары вручную · Could not read the list — the file is attached, type the items')
    setText(t => [t.trim(), listText(json.items)].filter(Boolean).join('\n'))
  }

  const typed = parseListText(text)
  const parsed = cleanItems(typed.rows)
  const total = 'items' in parsed ? itemsTotal(parsed.items) : null

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if ('error' in parsed) return setError(parsed.error)
    if (!parsed.items.length && !typed.notes && !files.length && !invoice) return setError('Напишите, что загружено, или приложите фото списка · Type what is loaded or attach a photo of the list')
    // One request carries everything and the server takes about 4 MB: past that, ask to send the files in two goes.
    const size = [...files, ...(invoice ? [invoice] : [])].reduce((n, f) => n + f.size, 0)
    if (size > 4 * 1024 * 1024) return setError('Файлы слишком большие вместе — отправьте часть, потом остальные · Files too large together — send some, then the rest')
    setState('sending'); setError('')
    const body = new FormData()
    body.set('items', JSON.stringify(parsed.items))
    body.set('notes', typed.notes) // lines without a quantity
    files.forEach(x => body.append('files', x))
    if (invoice) body.append('invoice', invoice)
    const res = await fetch(`/api/load/${token}`, { method: 'POST', body })
    if (res.ok) { setState('done'); setFiles([]); setInvoice(null); return }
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
  const step = (n: number, ru: string, en: string, optional?: boolean) => (
    <p className="mb-2.5 flex items-baseline gap-2 text-[15px] font-semibold text-slate-900">
      <span className="flex size-6 shrink-0 items-center justify-center self-center rounded-full bg-slate-900 text-[12px] font-bold text-white">{n}</span>
      <span>{ru} <span className="font-normal text-slate-400">· {en}</span>{optional && <span className="font-normal text-slate-400"> (если есть)</span>}</span>
    </p>
  )
  return (
    <main className="min-h-dvh bg-slate-50 px-4 py-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      <form onSubmit={submit} className="mx-auto max-w-xl space-y-4">
        <div className="flex items-center gap-4">
          <div className="w-20 shrink-0"><ContainerArt size={String(s.container_size ?? 40)} color={containerTypeColor(s.container_type ?? '')} /></div>
          <div className="min-w-0">
            <p className="text-[12px] font-semibold uppercase tracking-wider text-indigo-600">STI Logistics</p>
            <h1 className="whitespace-nowrap font-mono text-[20px] font-bold leading-tight text-slate-900">{s.container_number || '—'}</h1>
            <p className="text-[13px] text-slate-500">{[s.container_size && `${s.container_size} ft`, route].filter(Boolean).join(' · ')}</p>
          </div>
        </div>

        <div className={card}>
          {step(1, 'Что в контейнере', 'What is loaded')}
          <p className="mb-2 text-[13px] text-slate-500">Каждый товар с новой строки: название и количество · One item per line: name and quantity</p>
          <textarea value={text} onChange={e => setText(e.target.value)} rows={8} aria-label="Список товаров · Items"
            placeholder={'Двигатели 120\nДвери 6\nКапот 1'}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-[16px] leading-relaxed text-slate-900 placeholder:text-slate-300 focus:border-indigo-300 focus:outline-none focus:ring-2 focus:ring-indigo-500/20" />
          {total && total.rows > 0 && (
            <p className="mt-1.5 text-[13px] text-slate-500">
              Товаров: <b className="text-slate-900">{total.rows}</b> · мест: <b className="text-slate-900">{total.qty.toLocaleString('ru-RU')}</b>{total.weight ? <> · <b className="text-slate-900">{total.weight.toLocaleString('ru-RU')}</b> кг</> : null}
            </p>
          )}
          {/* Lines the page could not turn into an item: said out loud, so the client can add the number. */}
          {typed.notes && <p className="mt-1.5 text-[13px] text-amber-700">Без количества — уйдёт как комментарий · No quantity — sent as a note: {typed.notes.split('\n').join('; ')}</p>}
          <label className={`${pick} mt-3 ${state === 'scanning' ? 'pointer-events-none opacity-60' : ''}`}>
            <Camera className="h-5 w-5 text-slate-500" />{state === 'scanning' ? 'Читаем список… · Reading…' : 'Или фото списка · Or a photo'}
            <input type="file" accept="image/*,application/pdf,.xlsx" className="hidden" onChange={e => { scan(e.target.files?.[0]); e.target.value = '' }} />
          </label>
        </div>

        {/* The invoice on its own: it marks «Инвойс» for the team, separate from cargo photos and other papers. */}
        <div className={card}>
          {step(2, 'Инвойс', 'Invoice', true)}
          {invoice ? (
            <div className="flex h-12 items-center gap-2 rounded-xl bg-slate-50 px-3 text-[14px]">
              <FileText className="h-4 w-4 shrink-0 text-slate-400" /><span className="min-w-0 flex-1 truncate text-slate-700">{invoice.name}</span>
              <button type="button" onClick={() => setInvoice(null)} aria-label="Убрать инвойс" className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-200"><X className="h-4 w-4" /></button>
            </div>
          ) : (
            <label className={pick}>
              <FileText className="h-5 w-5 text-slate-500" />Приложить · Attach
              <input type="file" accept="image/*,.pdf,.xls,.xlsx,.doc,.docx" className="hidden" onChange={async e => { const f = e.target.files?.[0]; e.target.value = ''; setInvoice(f ? await shrinkImage(f) : null) }} />
            </label>
          )}
        </div>

        <div className={card}>
          {step(3, 'Фото груза', 'Photos', true)}
          {files.length > 0 && (
            <ul className="mb-3 divide-y divide-slate-100 rounded-xl bg-slate-50">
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
          <label className={pick}>
            <Paperclip className="h-5 w-5 text-slate-500" />Добавить · Add
            <input type="file" accept="image/*,.pdf,.xls,.xlsx,.doc,.docx" multiple className="hidden" onChange={e => { addFiles(e.target.files); e.target.value = '' }} />
          </label>
        </div>

        {error && <p role="alert" className="text-[14px] text-red-600">{error}</p>}
        <button type="submit" disabled={state !== 'idle'} className="h-12 w-full rounded-xl bg-slate-900 text-[15px] font-semibold text-white hover:bg-slate-800 disabled:opacity-60">
          {state === 'sending' ? 'Отправка… · Sending…' : 'Отправить · Submit'}
        </button>
      </form>
    </main>
  )
}
