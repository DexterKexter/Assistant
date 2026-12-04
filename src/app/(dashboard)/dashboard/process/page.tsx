'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useState } from 'react'
import { Plus, Pencil, Trash2, X } from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { useProfile } from '@/lib/useProfile'
import { cn } from '@/lib/utils'

// Array order = order on the canvas. parent_id null = operation (node), otherwise a sub-operation (branch) of that node.
type Step = { id: string; parent_id: string | null; title: string; note: string | null }
// The edit window: a new node (parent null), a new branch (parent = node id) or an existing step.
type Draft = { id?: string; parent_id: string | null; title: string; note: string; after?: number } // after: insert the new operation after nodes[after]

// The path as the CRM works today: [operation, note, [sub-operation, note][]].
const SEED: [string, string, [string, string][]][] = [
  ['Заявка', 'Менеджер создаёт заявку: клиент, маршрут, контейнер, цены. Уходит перевозчику в Telegram.', [
    ['Маршрут по точкам', 'Откуда → Порт → Транзит → Погранпереход → Город; подсказки самых частых шагов.'],
    ['Цены', '«Доставка до РК» — платим поставщику; «Цена клиенту».'],
    ['Ответ перевозчика', 'Не отправлена → ждём ответ → принял, ждём контейнер.'],
    ['Договор', 'Отметка в чек-листе документов.']]],
  ['Загрузка', 'Контейнер поставлен под загрузку. Статус «Загрузка».', [
    ['Вес нетто', 'Ждём конец загрузки и вес.'],
    ['Фото груза', 'Загружаются в «Документы».'],
    ['Загрузочный лист', 'Клиент заполняет по ссылке; декларантам Telegram, карточка «Ждут декларацию» на «Таможне».'],
    ['Упаковочный лист / инвойс', 'Файл сам уходит в чат перевозчика как «Упаковочный лист».']]],
  ['Экспорт', 'Загрузка закончена, контейнер отправлен (дата отправки). Статус «Экспорт».', [
    ['WhatsApp клиенту', '«Контейнер отправлен».'],
    ['Слежение', 'Бот читает статусы перевозчика и сам ставит даты и пункты.']]],
  ['Порт перевалки', 'Бандар-Аббас, Циндао, Поти — дата в порту.', [
    ['Погрузка на судно', 'Ждём погрузку.'],
    ['Коносамент', 'На судне — ждём коносамент.']]],
  ['Транзит', 'Амирабад, Баку, Сарахс, Хоргос — дата транзита.', [
    ['Подход к КЗ', 'Готовим машину, реквизиты, оплату.']]],
  ['Граница КЗ', 'Актау Порт, Алтынколь, Сары-агаш, Темир-Баба. Для РФ — транзит по КЗ.', [
    ['Долг поставщику', '«Доставка» переходит в текущий долг поставщику.'],
    ['Документы', 'Нет документов — «На границе — нет документов».'],
    ['WhatsApp клиенту', 'Прибыл на границу.']]],
  ['Таможня', 'Оформление на таможне КЗ.', [
    ['Декларация', 'Декларант делает декларацию по загрузочному листу, жмёт «Декларация готова».'],
    ['Растаможка', 'Стоимость по сетке: направление, размер, собственность, вес нетто.'],
    ['Выпуск', 'Вышел с таможни — нужна машина.']]],
  ['Доставка клиенту', 'Машина везёт клиенту, дата доставки — перевозка закрыта.', [
    ['Машина', 'Раздел «Авто»: перевозчик машины, стоимость авто.'],
    ['WhatsApp клиенту', 'Доставлен.']]],
  ['Закрытие', 'Финансы и возврат контейнера.', [
    ['Оплата клиента', 'Поступление в журнале операций.'],
    ['Финансы → Перевозки', 'Себестоимость и что остаётся от цены.'],
    ['Возврат контейнера', 'Для возвратных — вернуть порожний.']]],
]
const seed = (): Step[] => SEED.flatMap(([title, note, kids]) => {
  const id = crypto.randomUUID()
  return [{ id, parent_id: null, title, note }, ...kids.map(([t, n]) => ({ id: crypto.randomUUID(), parent_id: id, title: t, note: n }))]
})

// ponytail: the scheme lives in this browser only (localStorage) — a table in the database when the whole team should see and edit one scheme
const KEY = 'process_steps_v1'
const read = (): Step[] => {
  try { const raw = localStorage.getItem(KEY); if (raw) return JSON.parse(raw) as Step[] } catch {}
  return seed()
}

// «Процесс»: the path of one shipment on a canvas. Nodes (main operations) left to right, their branches (sub-operations) under them.
export default function ProcessPage() {
  const [steps, setSteps] = useState<Step[] | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const { hasRole } = useProfile()
  const canEdit = hasRole('admin', 'manager')

  useEffect(() => { Promise.resolve().then(() => setSteps(read())) }, [])
  const persist = (next: Step[]) => {
    setSteps(next); setDraft(null)
    try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { alert('Браузер не дал сохранить схему — она пропадёт после обновления страницы') }
  }

  const nodes = (steps ?? []).filter(s => !s.parent_id)
  const branches = (id: string) => (steps ?? []).filter(s => s.parent_id === id)

  function save() {
    if (!draft?.title.trim() || !steps) return
    const row = { title: draft.title.trim(), note: draft.note.trim() || null }
    if (draft.id) return persist(steps.map(s => s.id === draft.id ? { ...s, ...row } : s))
    const step: Step = { id: crypto.randomUUID(), parent_id: draft.parent_id, ...row }
    // A new operation goes right after the one whose «+» was pressed (before the next operation); anything else goes to the end.
    const nextNode = draft.parent_id === null && draft.after !== undefined ? nodes[draft.after + 1] : undefined
    const at = nextNode ? steps.indexOf(nextNode) : steps.length
    persist([...steps.slice(0, at), step, ...steps.slice(at)])
  }

  function remove() {
    if (!draft?.id || !steps) return
    const kids = branches(draft.id).length
    if (!confirm(kids ? `Удалить «${draft.title}» и ${kids} подопераций?` : `Удалить «${draft.title}»?`)) return
    persist(steps.filter(s => s.id !== draft.id && s.parent_id !== draft.id))
  }

  const edit = (s: Step) => canEdit && setDraft({ id: s.id, parent_id: s.parent_id, title: s.title, note: s.note ?? '' })

  return (
    <div className="flex min-h-[calc(100dvh-120px)] flex-col gap-5 pb-6">
      <PageHeader title="Процесс" subtitle="Путь одной перевозки: основные операции и что вокруг них" />

      {steps === null ? (
        <div className="space-y-3">{[...Array(4)].map((_, i) => <div key={i} className="skeleton h-20 w-full rounded-2xl" />)}</div>
      ) : (
        // Canvas like n8n / Make: dotted board, operation cards left to right joined by arrows,
        // sub-operations hang under their card on a line. ponytail: CSS layout, no drag — add a canvas lib if free placement is needed
        <div className="flex-1 overflow-x-auto rounded-2xl bg-slate-50 ring-1 ring-slate-900/[0.05] [background-image:radial-gradient(#cbd5e1_1px,transparent_1px)] [background-size:18px_18px]">
          <div className="flex w-max items-start gap-0 p-8">
            {nodes.map((n, i) => (
              <div key={n.id} className="flex items-start">
                <div className="flex w-60 flex-col items-center">
                  <button type="button" onClick={() => edit(n)} disabled={!canEdit}
                    className="group w-full rounded-xl bg-white p-3 text-left shadow-[0_1px_2px_rgba(15,23,42,0.06),0_8px_24px_-8px_rgba(15,23,42,0.12)] ring-1 ring-slate-900/[0.08] transition enabled:hover:ring-indigo-300">
                    <div className="flex items-center gap-2.5">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-[13px] font-bold text-white">{i + 1}</span>
                      <p className="min-w-0 flex-1 truncate text-[14px] font-bold text-slate-900">{n.title}</p>
                      {canEdit && <Pencil className="size-3.5 shrink-0 text-slate-300 opacity-0 transition group-hover:opacity-100" />}
                    </div>
                    {n.note && <p className="mt-2 text-[12px] leading-snug text-slate-500">{n.note}</p>}
                  </button>

                  {/* Branches: a line down from the card, each sub-operation joined to it. */}
                  <div className="ml-7 flex w-[calc(100%-1.75rem)] flex-col items-stretch self-start border-l-2 border-slate-300 pl-4 pt-3">
                    {branches(n.id).map(b => (
                      <div key={b.id} className="relative py-1">
                        <span className="absolute -left-4 top-1/2 h-0.5 w-4 bg-slate-300" />
                        <button type="button" onClick={() => edit(b)} disabled={!canEdit} title={b.note ?? undefined}
                          className="w-full rounded-lg bg-white px-3 py-2 text-left ring-1 ring-slate-900/[0.08] transition enabled:hover:ring-indigo-300">
                          <p className="text-[12.5px] font-semibold text-slate-800">{b.title}</p>
                          {b.note && <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-slate-500">{b.note}</p>}
                        </button>
                      </div>
                    ))}
                    {canEdit && (
                      <div className="relative py-1">
                        <span className="absolute -left-4 top-1/2 h-0.5 w-4 bg-slate-300" />
                        <button type="button" onClick={() => setDraft({ parent_id: n.id, title: '', note: '' })}
                          className="flex h-8 w-full items-center gap-1.5 rounded-lg border border-dashed border-slate-300 bg-white/60 px-3 text-[12px] font-medium text-slate-500 hover:border-slate-400 hover:text-slate-700">
                          <Plus className="size-3.5" />Подоперация
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Link to the next operation with a «+» on it that inserts one right here; after the last — the «+» that adds one at the end. */}
                {i < nodes.length - 1 ? (
                  <div className="flex h-[52px] w-20 items-center">
                    <span className="h-0.5 flex-1 bg-slate-300" />
                    {canEdit && <AddNode onClick={() => setDraft({ parent_id: null, title: '', note: '', after: i })} small />}
                    <span className="h-0.5 flex-1 bg-slate-300" />
                    <span className="size-0 border-y-[5px] border-l-[7px] border-y-transparent border-l-slate-300" />
                  </div>
                ) : canEdit && (
                  <div className="flex h-[52px] items-center">
                    <span className="h-0.5 w-8 bg-slate-300" />
                    <AddNode onClick={() => setDraft({ parent_id: null, title: '', note: '', after: i })} />
                  </div>
                )}
              </div>
            ))}
            {!nodes.length && (canEdit
              ? <button type="button" onClick={() => setDraft({ parent_id: null, title: '', note: '' })}
                  className="flex h-[52px] w-60 items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-white/70 text-[13px] font-medium text-slate-500 hover:border-slate-400 hover:text-slate-700"><Plus className="size-4" />Первая операция</button>
              : <p className="px-10 py-14 text-[14px] text-slate-500">Операций пока нет</p>)}
          </div>
        </div>
      )}

      {draft && (
        <div data-overlay className="fixed inset-0 z-[1200] flex items-center justify-center bg-slate-900/30 p-4" onClick={() => setDraft(null)}>
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-[16px] font-bold text-slate-900">
                {draft.id ? 'Изменить' : draft.parent_id ? `Подоперация · ${nodes.find(x => x.id === draft.parent_id)?.title}` : 'Новая операция'}
              </h2>
              <button type="button" onClick={() => setDraft(null)} aria-label="Закрыть" className="flex size-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100"><X className="size-4" /></button>
            </div>
            <label className="block text-[12px] font-medium text-slate-500">Название
              <input autoFocus value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} onKeyDown={e => e.key === 'Enter' && save()}
                className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-3 text-[14px] text-slate-900 outline-none focus:border-slate-400" />
            </label>
            <label className="mt-3 block text-[12px] font-medium text-slate-500">Описание
              <textarea value={draft.note} onChange={e => setDraft({ ...draft, note: e.target.value })} rows={3}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-[14px] text-slate-900 outline-none focus:border-slate-400" />
            </label>
            <div className="mt-5 flex items-center gap-2">
              {draft.id && <button type="button" onClick={remove} className="flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium text-red-600 hover:bg-red-50"><Trash2 className="size-4" />Удалить</button>}
              <button type="button" onClick={() => setDraft(null)} className="ml-auto h-9 rounded-lg border border-slate-200 px-3 text-[13px] font-medium text-slate-700 hover:bg-slate-50">Отмена</button>
              <button type="button" onClick={save} disabled={!draft.title.trim()} className={cn('h-9 rounded-lg bg-slate-900 px-4 text-[13px] font-medium text-white hover:bg-slate-800 disabled:opacity-40')}>Сохранить</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// The round «+» on the canvas that adds an operation.
function AddNode({ onClick, small }: { onClick: () => void; small?: boolean }) {
  return (
    <button type="button" onClick={onClick} aria-label="Добавить операцию" title="Добавить операцию"
      className={cn('flex shrink-0 items-center justify-center rounded-full border-2 border-dashed border-slate-300 bg-white text-slate-500 transition hover:border-indigo-400 hover:text-indigo-600',
        small ? 'size-6' : 'size-9')}>
      <Plus className={small ? 'size-3' : 'size-4'} />
    </button>
  )
}
