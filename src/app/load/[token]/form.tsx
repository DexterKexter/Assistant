'use client'

import { useState, type ReactNode } from 'react'
import { Camera, CheckCircle2, FileText, Lock, Package, Paperclip, Ticket, Weight, X } from 'lucide-react'
import { ContainerArt, containerTypeColor } from '@/components/container-art'
import { MAX_FILES, MAX_FILE_MB } from '@/lib/loading-sheet'
import type { Shipment } from './page'

// Bilingual (RU / EN): senders are agents in Dubai and China.
const inputCls = 'h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-[15px] text-slate-900 placeholder:text-slate-400 focus:border-indigo-300 focus:outline-none focus:ring-2 focus:ring-indigo-500/20'

function Field({ icon, ru, en, children }: { icon: ReactNode; ru: string; en: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 flex items-center gap-1.5 text-[12px] font-medium text-slate-500">{icon}{ru} <span className="text-slate-400">· {en}</span></span>
      {children}
    </label>
  )
}

export function LoadingSheetForm({ token, shipment: s }: { token: string; shipment: Shipment }) {
  const [f, setF] = useState({
    seal_number: s.seal_number ?? '', weighbridge_ticket: s.weighbridge_ticket ?? '',
    gross_kg: s.gross_kg ? String(s.gross_kg) : '', cargo_description: s.cargo_description ?? '', notes: '',
  })
  const [files, setFiles] = useState<File[]>([])
  const [state, setState] = useState<'idle' | 'sending' | 'done'>('idle')
  const [error, setError] = useState('')
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF(x => ({ ...x, [k]: e.target.value }))
  const add = (list: FileList | null) => {
    if (!list) return
    const next = [...files, ...Array.from(list)]
    if (next.length > MAX_FILES) return setError(`Не больше ${MAX_FILES} файлов · Max ${MAX_FILES} files`)
    if (next.some(x => x.size > MAX_FILE_MB * 1024 * 1024)) return setError(`Файл больше ${MAX_FILE_MB} МБ · File over ${MAX_FILE_MB} MB`)
    setError(''); setFiles(next)
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setState('sending'); setError('')
    const body = new FormData()
    Object.entries(f).forEach(([k, v]) => body.set(k, v))
    files.forEach(x => body.append('files', x))
    const res = await fetch(`/api/load/${token}`, { method: 'POST', body })
    if (res.ok) { setState('done'); setFiles([]); return }
    setState('idle')
    setError((await res.json().catch(() => null))?.error ?? 'Ошибка, попробуйте ещё раз · Error, try again')
  }

  if (state === 'done') return (
    <main className="flex min-h-dvh items-center justify-center bg-slate-50 p-6 text-center">
      <div>
        <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" strokeWidth={1.6} />
        <p className="mt-3 font-heading text-[20px] font-bold text-slate-900">Спасибо! · Thank you!</p>
        <p className="mt-1 text-[14px] text-slate-500">Данные отправлены в STI Logistics · Sent to STI Logistics</p>
        <button onClick={() => setState('idle')} className="mt-5 h-10 rounded-xl border border-slate-200 bg-white px-4 text-[14px] font-medium text-slate-700">Отправить ещё · Send more</button>
      </div>
    </main>
  )

  const route = [s.origin, s.destination_city || s.destination_station].filter(Boolean).join(' → ')
  return (
    <main className="min-h-dvh bg-slate-50 px-4 py-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      <form onSubmit={submit} className="mx-auto max-w-lg space-y-4">
        <div>
          <p className="text-[12px] font-semibold uppercase tracking-wider text-indigo-600">STI Logistics</p>
          <h1 className="mt-1 font-heading text-[22px] font-bold leading-tight text-slate-900">Загрузочный лист</h1>
          <p className="text-[14px] text-slate-500">Loading sheet</p>
        </div>

        {/* Which container: the sender checks it is the right one before filling. */}
        <div className="flex items-center gap-4 rounded-2xl bg-white p-4 ring-1 ring-slate-900/[0.04]">
          <div className="w-24 shrink-0"><ContainerArt size={String(s.container_size ?? 40)} color={containerTypeColor(s.container_type ?? '')} /></div>
          <div className="min-w-0">
            <p className="truncate font-mono text-[18px] font-bold text-slate-900">{s.container_number || '—'}</p>
            <p className="text-[13px] text-slate-500">{[s.container_size && `${s.container_size} ft`, route].filter(Boolean).join(' · ')}</p>
          </div>
        </div>

        <div className="space-y-4 rounded-2xl bg-white p-4 ring-1 ring-slate-900/[0.04]">
          <div className="grid gap-4 sm:grid-cols-2 sm:gap-3">
            <Field icon={<Lock className="h-3.5 w-3.5" />} ru="Пломба" en="Seal No."><input className={inputCls} value={f.seal_number} onChange={set('seal_number')} /></Field>
            <Field icon={<Ticket className="h-3.5 w-3.5" />} ru="Тикет весов" en="Weighbridge"><input className={inputCls} value={f.weighbridge_ticket} onChange={set('weighbridge_ticket')} /></Field>
          </div>
          <Field icon={<Weight className="h-3.5 w-3.5" />} ru="Брутто, кг" en="Gross weight, kg">
            <input className={inputCls} inputMode="decimal" value={f.gross_kg} onChange={set('gross_kg')} placeholder="31 450" />
          </Field>
          <Field icon={<Package className="h-3.5 w-3.5" />} ru="Груз" en="Cargo"><input className={inputCls} value={f.cargo_description} onChange={set('cargo_description')} /></Field>
          <Field icon={<FileText className="h-3.5 w-3.5" />} ru="Комментарий" en="Notes">
            <textarea className={`${inputCls} h-20 py-2.5`} value={f.notes} onChange={set('notes')} />
          </Field>
        </div>

        {/* Photos straight from the phone camera; documents from files. */}
        <div className="space-y-3 rounded-2xl bg-white p-4 ring-1 ring-slate-900/[0.04]">
          <div className="grid grid-cols-2 gap-3">
            <label className="flex h-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-slate-200 text-[13px] font-medium text-slate-600 hover:border-indigo-300 hover:bg-indigo-50/40">
              <Camera className="h-5 w-5 text-slate-400" />Фото · Photo
              <input type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={e => { add(e.target.files); e.target.value = '' }} />
            </label>
            <label className="flex h-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-slate-200 text-[13px] font-medium text-slate-600 hover:border-indigo-300 hover:bg-indigo-50/40">
              <Paperclip className="h-5 w-5 text-slate-400" />Документ · File
              <input type="file" accept="image/*,.pdf,.xls,.xlsx,.doc,.docx" multiple className="hidden" onChange={e => { add(e.target.files); e.target.value = '' }} />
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
        </div>

        {error && <p role="alert" className="text-[14px] text-red-600">{error}</p>}
        <button type="submit" disabled={state === 'sending'} className="h-12 w-full rounded-xl bg-slate-900 text-[15px] font-semibold text-white hover:bg-slate-800 disabled:opacity-60">
          {state === 'sending' ? 'Отправка… · Sending…' : 'Отправить · Submit'}
        </button>
      </form>
    </main>
  )
}
