'use client'

import { useRef, useState } from 'react'
import { shrinkAll } from '@/lib/shrink-image'
import { Camera, CheckCircle2, FileText, Paperclip, X } from 'lucide-react'
import { ContainerArt, containerTypeColor } from '@/components/container-art'
import { MAX_FILES, MAX_FILE_MB, cleanItems, itemsTotal, listText, parseListText } from '@/lib/loading-sheet'
import type { Shipment } from './page'

// Bilingual (RU / EN): clients and their suppliers are in Dubai, China, Kazakhstan and Russia.
// One text box instead of a table: clients type the cargo as a plain list anyway («Двигатели 120»), so the page takes it as is.
// Three steps: the list as text, the list as a file, cargo photos. The invoice is made by STI, so the client is never asked for one.
const card = 'rounded-2xl bg-white p-4 ring-1 ring-slate-900/[0.04]'
const pick = 'flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white text-[15px] font-medium text-slate-700 hover:bg-slate-50'
const OFFLINE = 'Нет связи — попробуйте ещё раз, введённое сохранено · No connection — try again, nothing is lost'
const readable = (f: File) => f.type.startsWith('image/') || f.type === 'application/pdf' || /\.xlsx$/i.test(f.name) // what the server can read rows from

export function LoadingSheetForm({ token, shipment: s, got: had }: { token: string; shipment: Shipment; got: { list: number; photos: number } }) {
  const [text, setText] = useState(listText(s.packing_list ?? []))
  const [sheets, setSheets] = useState<File[]>([]) // the loading sheet as a file
  const [photos, setPhotos] = useState<File[]>([]) // cargo photos
  const [got, setGot] = useState(had) // already with STI from earlier sends
  const [state, setState] = useState<'idle' | 'sending' | 'scanning' | 'done'>('idle')
  const [step, setStep] = useState('')
  const [error, setError] = useState('')
  const stored = useRef(new Map<File, string>()) // file → its url once uploaded, so a retry after a failure does not send it again

  // A sheet attached while the text box is empty is read into it (photo / PDF / .xlsx); the client checks the lines.
  // The file itself goes along either way, so a failed reading is not an error.
  const scan = async (file: File) => {
    setState('scanning')
    try {
      const body = new FormData(); body.set('file', file)
      const res = await fetch(`/api/load/${token}/parse`, { method: 'POST', body })
      const json = await res.json().catch(() => null)
      if (res.ok && json?.items?.length) setText(t => t.trim() ? t : listText(json.items))
    } catch { /* offline: the file stays attached */ }
    setState('idle')
  }

  const add = async (list: FileList | null, sheet: boolean) => {
    if (!list?.length) return
    const added = await shrinkAll(Array.from(list)) // phone photos are shrunk before upload
    const big = added.find(x => x.size > MAX_FILE_MB * 1024 * 1024)
    if (big) return setError(`«${big.name}» больше ${MAX_FILE_MB} МБ — сожмите файл или пришлите его менеджеру · File over ${MAX_FILE_MB} MB — compress it or send it to your manager`)
    if (sheets.length + photos.length + added.length > MAX_FILES) return setError(`Не больше ${MAX_FILES} файлов за раз — отправьте эти, потом добавьте остальные · Max ${MAX_FILES} files at a time`)
    setError('')
    if (!sheet) return setPhotos([...photos, ...added])
    setSheets([...sheets, ...added])
    const file = added.find(readable)
    if (file && !text.trim()) scan(file)
  }

  const typed = parseListText(text)
  const parsed = cleanItems(typed.rows)
  const total = 'items' in parsed ? itemsTotal(parsed.items) : null

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if ('error' in parsed) return setError(parsed.error)
    if (!parsed.items.length && !typed.notes && !sheets.length && !photos.length) return setError('Напишите, что загружено, или приложите файл списка · Type what is loaded or attach the list as a file')
    setState('sending'); setError('')
    const post = async (body: FormData) => {
      const res = await fetch(`/api/load/${token}`, { method: 'POST', body })
      const json = await res.json().catch(() => null)
      if (!res.ok) throw new Error(json?.error ?? 'Ошибка, попробуйте ещё раз · Error, try again')
      return json
    }
    try {
      // One request per file: the server takes about 4 MB at a time, so files never travel together.
      const all = [...sheets, ...photos]
      for (const [i, f] of all.entries()) {
        if (stored.current.has(f)) continue
        setStep(`${i + 1} / ${all.length}`)
        const body = new FormData(); body.set('kind', i < sheets.length ? 'list' : 'photo'); body.set('file', f)
        stored.current.set(f, (await post(body)).url)
      }
      setStep('')
      const body = new FormData()
      body.set('items', JSON.stringify(parsed.items))
      body.set('notes', typed.notes) // lines without a quantity
      body.set('list_files', JSON.stringify(sheets.map(f => stored.current.get(f))))
      body.set('photos', JSON.stringify(photos.map(f => stored.current.get(f))))
      await post(body)
      setGot({ list: got.list + sheets.length, photos: got.photos + photos.length })
      setState('done'); setSheets([]); setPhotos([])
    } catch (e) {
      // fetch itself throws only when the request did not get through
      setState('idle'); setStep(''); setError(e instanceof TypeError ? OFFLINE : (e as Error).message)
    }
  }

  if (state === 'done') return (
    <main className="flex min-h-dvh items-center justify-center bg-slate-50 p-6 text-center">
      <div>
        <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" strokeWidth={1.6} />
        <p className="mt-3 font-heading text-[20px] font-bold text-slate-900">Спасибо! · Thank you!</p>
        <p className="mt-1 text-[14px] text-slate-500">Отправлено в STI Logistics · Sent to STI Logistics</p>
        <button onClick={() => setState('idle')} className="mt-5 h-10 rounded-xl border border-slate-200 bg-white px-4 text-[14px] font-medium text-slate-700">Изменить · Edit</button>
      </div>
    </main>
  )

  const route = [s.origin, s.destination_city || s.destination_station].filter(Boolean).join(' → ')
  const head = (n: number, ru: string, en: string, optional?: boolean) => (
    <p className="mb-2.5 flex items-baseline gap-2 text-[15px] font-semibold text-slate-900">
      <span className="flex size-6 shrink-0 items-center justify-center self-center rounded-full bg-slate-900 text-[12px] font-bold text-white">{n}</span>
      <span>{ru} <span className="font-normal text-slate-400">· {en}</span>{optional && <span className="font-normal text-slate-400"> (если есть)</span>}</span>
    </p>
  )
  const chosen = (list: File[], set: (f: File[]) => void) => list.length > 0 && (
    <ul className="mb-3 divide-y divide-slate-100 rounded-xl bg-slate-50">
      {list.map((x, i) => (
        <li key={i} className="flex items-center gap-2 px-3 py-2 text-[13px]">
          {x.type.startsWith('image/') ? <Camera className="h-4 w-4 shrink-0 text-slate-400" /> : <FileText className="h-4 w-4 shrink-0 text-slate-400" />}
          <span className="min-w-0 flex-1 truncate text-slate-700">{x.name}</span>
          <span className="shrink-0 text-[12px] text-slate-400">{(x.size / 1024 / 1024).toFixed(1)} МБ</span>
          <button type="button" onClick={() => set(list.filter((_, j) => j !== i))} aria-label={`Убрать ${x.name}`} className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-200"><X className="h-4 w-4" /></button>
        </li>
      ))}
    </ul>
  )
  const already = (n: number) => n > 0 && <p className="mb-2 text-[13px] text-emerald-700">Уже получено: {n} — повторно прикладывать не нужно · Already received: {n}</p>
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
          {head(1, 'Что в контейнере', 'What is loaded')}
          <p className="mb-2 text-[13px] text-slate-500">Каждый товар с новой строки: название и количество · One item per line: name and quantity</p>
          <textarea value={text} onChange={e => setText(e.target.value)} rows={8} aria-label="Список товаров · Items"
            placeholder={'Двигатели 120\nДвери 6\nКапот 1'}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-[16px] leading-relaxed text-slate-900 placeholder:text-slate-300 focus:border-indigo-300 focus:outline-none focus:ring-2 focus:ring-indigo-500/20" />
          {/* How each line was read, before sending: the number on the right is what goes into the papers. */}
          {'items' in parsed && parsed.items.length > 0 && (
            <>
              <p className="mt-2 mb-1 text-[13px] text-slate-500">Так мы прочитали — проверьте количество · Read as</p>
              <ul className="max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-xl bg-slate-50">
                {parsed.items.map((x, i) => (
                  <li key={i} className="flex items-baseline justify-between gap-3 px-3 py-1.5 text-[13px]">
                    <span className="min-w-0 truncate text-slate-700">{x.name}</span>
                    <span className="shrink-0 whitespace-nowrap tabular-nums text-slate-500"><b className="text-slate-900">{x.qty.toLocaleString('ru-RU')}</b> мест{x.weight_kg ? <> · {x.weight_kg.toLocaleString('ru-RU')} кг</> : null}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {total && total.rows > 0 && (
            <p className="mt-1.5 text-[13px] text-slate-500">
              Товаров: <b className="text-slate-900">{total.rows}</b> · мест: <b className="text-slate-900">{total.qty.toLocaleString('ru-RU')}</b>{total.weight ? <> · <b className="text-slate-900">{total.weight.toLocaleString('ru-RU')}</b> кг</> : null}
            </p>
          )}
          {/* Lines the page could not turn into an item: said out loud, so the client can add the number. */}
          {typed.notes && <p className="mt-1.5 text-[13px] text-amber-700">Без количества — уйдёт как комментарий · No quantity — sent as a note: {typed.notes.split('\n').join('; ')}</p>}
        </div>

        {/* The same list as a file. It is stored as the loading sheet, apart from the cargo photos. */}
        <div className={card}>
          {head(2, 'Файл загрузочного листа', 'Loading sheet file', true)}
          <p className="mb-2 text-[13px] text-slate-500">Фото, PDF, Excel или Word, до {MAX_FILE_MB} МБ · Photo, PDF, Excel or Word, up to {MAX_FILE_MB} MB</p>
          {already(got.list)}
          {chosen(sheets, setSheets)}
          <label className={`${pick} ${state === 'scanning' ? 'pointer-events-none opacity-60' : ''}`}>
            <FileText className="h-5 w-5 text-slate-500" />{state === 'scanning' ? 'Читаем список из файла… · Reading…' : 'Приложить · Attach'}
            <input type="file" accept="image/*,.pdf,.xls,.xlsx,.doc,.docx" multiple className="hidden" onChange={e => { add(e.target.files, true); e.target.value = '' }} />
          </label>
        </div>

        <div className={card}>
          {head(3, 'Фото груза', 'Photos', true)}
          {already(got.photos)}
          {chosen(photos, setPhotos)}
          <label className={pick}>
            <Paperclip className="h-5 w-5 text-slate-500" />Добавить · Add
            <input type="file" accept="image/*" multiple className="hidden" onChange={e => { add(e.target.files, false); e.target.value = '' }} />
          </label>
        </div>

        {error && <p role="alert" className="text-[14px] text-red-600">{error}</p>}
        <button type="submit" disabled={state !== 'idle'} className="h-12 w-full rounded-xl bg-slate-900 text-[15px] font-semibold text-white hover:bg-slate-800 disabled:opacity-60">
          {state === 'sending' ? `Отправка${step && ` ${step}`}… · Sending…` : 'Отправить · Submit'}
        </button>
      </form>
    </main>
  )
}
