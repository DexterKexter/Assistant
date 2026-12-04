'use client'

export const dynamic = 'force-dynamic'

import { createElement, useEffect, useState } from 'react'
import {
  Plus, Pencil, Trash2, X, History, Sparkles, Inbox, Package, Truck, Anchor, MapPin, Flag, Stamp, Check, Wallet, FileText, Camera, Scale, Send,
  MessageSquare, Ship, Clock, Link2, User, Users, Calculator, Building2, MessageCircle, Circle, type LucideIcon,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { PageHeader, PageAction } from '@/components/page-header'
import { confirmDialog } from '@/components/confirm-dialog'
import { useProfile } from '@/lib/useProfile'
import { cn } from '@/lib/utils'

type Who = { full_name: string | null } | null
type Step = {
  id: string; parent_id: string | null; title: string; note: string | null; icon: string | null; actors: string[]; sort: number
  created_at: string; updated_at: string | null; author: Who; editor: Who
}
type LogRow = { id: number; action: 'added' | 'changed' | 'deleted'; title: string; parent_title: string | null; at: string; who: Who }
// The edit window: a new node (parent null), a new branch (parent = node id) or an existing step.
type Draft = { id?: string; parent_id: string | null; title: string; note: string; icon: string; actors: string[]; after?: number } // after: insert the new operation after nodes[after]

// Icons a step can have (the key is what the database stores).
const ICONS: Record<string, LucideIcon> = {
  inbox: Inbox, package: Package, truck: Truck, ship: Ship, anchor: Anchor, 'map-pin': MapPin, flag: Flag, stamp: Stamp, check: Check,
  wallet: Wallet, file: FileText, camera: Camera, scale: Scale, send: Send, message: MessageSquare, clock: Clock, link: Link2, user: User, ai: Sparkles,
}
// Who does the step: our roles, the outside parties and the channels the site talks through.
// tone: the channels carry their brand colour (Telegram blue, WhatsApp green); people stay grey.
const ACTORS: Record<string, { label: string; icon: LucideIcon; tone?: string }> = {
  manager: { label: 'Менеджер', icon: Users }, accountant: { label: 'Бухгалтер', icon: Calculator }, declarant: { label: 'Декларант', icon: Stamp },
  auto: { label: 'Авто', icon: Truck }, client: { label: 'Клиент', icon: User }, carrier: { label: 'Перевозчик', icon: Building2 },
  telegram: { label: 'Telegram', icon: Send, tone: 'bg-[#229ED9] text-white' }, whatsapp: { label: 'WhatsApp', icon: MessageCircle, tone: 'bg-[#25D366] text-emerald-950' },
  // The AI steps (reading photos and documents, the assistant): a violet gradient so they stand out from people and channels.
  ai: { label: 'ИИ', icon: Sparkles, tone: 'bg-gradient-to-r from-violet-500 via-fuchsia-500 to-indigo-500 text-white shadow-sm shadow-violet-500/30' },
}
const icon = (key: string | null, className: string) => createElement(ICONS[key ?? ''] ?? Circle, { className, 'aria-hidden': true })
const blank = (parent_id: string | null, after?: number): Draft => ({ parent_id, title: '', note: '', icon: parent_id ? 'check' : 'package', actors: [], after })

const load = () => createClient().from('process_steps')
  .select('id, parent_id, title, note, icon, actors, sort, created_at, updated_at, author:profiles!process_steps_created_by_fkey(full_name), editor:profiles!process_steps_updated_by_fkey(full_name)')
  .order('sort').order('created_at')
  .then(({ data }) => (data as Step[] | null) ?? [])

// «Процесс»: the path of one shipment on a canvas. Nodes (main operations) left to right, their branches (sub-operations) under them;
// every step shows its icon and who does it. One scheme for the whole team, kept in the database.
export default function ProcessPage() {
  const [steps, setSteps] = useState<Step[] | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [history, setHistory] = useState(false)
  const { hasRole } = useProfile()
  const canEdit = hasRole('admin', 'manager')

  useEffect(() => { load().then(setSteps) }, [])

  const nodes = (steps ?? []).filter(s => !s.parent_id)
  const branches = (id: string) => (steps ?? []).filter(s => s.parent_id === id)
  // ponytail: no drag — a new operation goes where its «+» was pressed; sub-operations go to the end
  const nextSort = (parent: string | null) => Math.max(0, ...(steps ?? []).filter(s => s.parent_id === parent).map(s => s.sort)) + 1

  async function save() {
    if (!draft?.title.trim()) return
    const row = { title: draft.title.trim(), note: draft.note.trim() || null, icon: draft.icon, actors: draft.actors }
    const db = () => createClient().from('process_steps')
    let sort = nextSort(draft.parent_id)
    if (!draft.id && draft.after !== undefined && draft.after < nodes.length - 1) {
      // Inserted between two operations: shift every later one by one to make room.
      sort = nodes[draft.after].sort + 1
      for (const n of nodes.slice(draft.after + 1)) await db().update({ sort: n.sort + 1 }).eq('id', n.id)
    }
    const { error } = draft.id ? await db().update(row).eq('id', draft.id) : await db().insert({ ...row, parent_id: draft.parent_id, sort })
    if (error) return alert(`Не сохранилось: ${error.message}`)
    setDraft(null); setSteps(await load())
  }

  async function remove() {
    if (!draft?.id) return
    const kids = branches(draft.id).length
    // The site's own dialog: the native confirm() is blocked in embedded browsers.
    if (!(await confirmDialog(kids ? `Удалить «${draft.title}» и ${kids} подопераций?` : `Удалить «${draft.title}»?`, 'Удалить'))) return
    const { error } = await createClient().from('process_steps').delete().eq('id', draft.id)
    if (error) return alert(`Не удалилось: ${error.message}`)
    setDraft(null); setSteps(await load())
  }

  const edit = (s: Step) => canEdit && setDraft({ id: s.id, parent_id: s.parent_id, title: s.title, note: s.note ?? '', icon: s.icon ?? 'check', actors: s.actors ?? [] })

  return (
    <div className="flex min-h-[calc(100dvh-120px)] flex-col gap-5 pb-6">
      <PageHeader title="Процесс" subtitle="Путь одной перевозки: операции, что вокруг них и кто это делает">
        <PageAction icon={History} variant="secondary" onClick={() => setHistory(true)}>История</PageAction>
      </PageHeader>

      {steps === null ? (
        <div className="space-y-3">{[...Array(4)].map((_, i) => <div key={i} className="skeleton h-20 w-full rounded-2xl" />)}</div>
      ) : (
        // Canvas like n8n / Make: dotted board, operation cards left to right joined by arrows,
        // sub-operations hang under their card on a line. ponytail: CSS layout, no drag — add a canvas lib if free placement is needed
        <div className="flex-1 overflow-x-auto rounded-2xl bg-slate-50 ring-1 ring-slate-900/[0.05] [background-image:radial-gradient(#cbd5e1_1px,transparent_1px)] [background-size:18px_18px]">
          <div className="flex w-max items-start gap-0 p-8">
            {nodes.map((n, i) => (
              <div key={n.id} className="flex items-start">
                <div className="flex w-80 flex-col items-center">
                  <button type="button" onClick={() => edit(n)} disabled={!canEdit}
                    className="group w-full rounded-xl bg-white p-3 text-left shadow-[0_1px_2px_rgba(15,23,42,0.06),0_8px_24px_-8px_rgba(15,23,42,0.12)] ring-1 ring-slate-900/[0.08] transition enabled:hover:ring-indigo-300">
                    <div className="flex items-center gap-2.5">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white">{icon(n.icon, 'size-4')}</span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[11.5px] font-medium leading-none text-slate-500">Шаг {i + 1}</p>
                        <p className="mt-1 text-[15px] font-bold leading-tight text-slate-900">{n.title}</p>
                      </div>
                      {canEdit && <Pencil className="size-3.5 shrink-0 text-slate-300 opacity-0 transition group-hover:opacity-100" />}
                    </div>
                    {n.note && <p className="mt-2 text-[13.5px] leading-snug text-slate-700">{n.note}</p>}
                    <Actors keys={n.actors} />
                    <Stamp_ s={n} />
                  </button>

                  {/* Branches: a chain under the card — a line drops from the centre of the one above into the next. */}
                  {branches(n.id).map(b => (
                    <div key={b.id} className="flex w-full flex-col items-center">
                      <span className="h-4 w-0.5 bg-slate-300" />
                      <button type="button" onClick={() => edit(b)} disabled={!canEdit}
                        className="w-[calc(100%-2rem)] rounded-lg bg-white px-2.5 py-2 text-left ring-1 ring-slate-900/[0.08] transition enabled:hover:ring-indigo-300">
                        <div className="flex items-center gap-2">
                          <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-600">{icon(b.icon, 'size-3.5')}</span>
                          <p className="min-w-0 flex-1 text-[14px] font-semibold leading-tight text-slate-900">{b.title}</p>
                        </div>
                        {b.note && <p className="mt-1.5 text-[13px] leading-snug text-slate-700">{b.note}</p>}
                        <Actors keys={b.actors} />
                        <Stamp_ s={b} />
                      </button>
                    </div>
                  ))}
                  {canEdit && (
                    <>
                      <span className="h-4 w-0.5 bg-slate-300" />
                      <button type="button" onClick={() => setDraft(blank(n.id))}
                        className="flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium text-slate-500 hover:text-indigo-600">
                        <Plus className="size-4" />Подоперация
                      </button>
                    </>
                  )}
                </div>

                {/* Link to the next operation with a «+» on it that inserts one right here; after the last — the «+» that adds one at the end. */}
                {i < nodes.length - 1 ? (
                  <div className="flex h-[60px] w-20 items-center">
                    <span className="h-0.5 flex-1 bg-slate-300" />
                    {canEdit && <AddNode onClick={() => setDraft(blank(null, i))} small />}
                    <span className="h-0.5 flex-1 bg-slate-300" />
                    <span className="size-0 border-y-[5px] border-l-[7px] border-y-transparent border-l-slate-300" />
                  </div>
                ) : canEdit && (
                  <div className="flex h-[60px] items-center">
                    <span className="h-0.5 w-8 bg-slate-300" />
                    <AddNode onClick={() => setDraft(blank(null, i))} />
                  </div>
                )}
              </div>
            ))}
            {!nodes.length && (canEdit
              ? <button type="button" onClick={() => setDraft(blank(null))}
                  className="flex h-[60px] w-80 items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-white/70 text-[13px] font-medium text-slate-500 hover:border-slate-400 hover:text-slate-700"><Plus className="size-4" />Первая операция</button>
              : <p className="px-10 py-14 text-[14px] text-slate-500">Операций пока нет</p>)}
          </div>
        </div>
      )}

      {history && <HistoryPanel onClose={() => setHistory(false)} />}

      {draft && (
        <div data-overlay className="fixed inset-0 z-[1200] flex items-center justify-center bg-slate-900/30 p-4" onClick={() => setDraft(null)}>
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl" onClick={e => e.stopPropagation()}>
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

            <p className="mt-3 text-[12px] font-medium text-slate-500">Иконка</p>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {Object.keys(ICONS).map(k => (
                <button key={k} type="button" onClick={() => setDraft({ ...draft, icon: k })} aria-label={k} aria-pressed={draft.icon === k}
                  className={cn('flex size-9 items-center justify-center rounded-lg transition-colors', draft.icon === k ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200')}>
                  {icon(k, 'size-4')}
                </button>
              ))}
            </div>

            <p className="mt-3 text-[12px] font-medium text-slate-500">Кто делает</p>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {Object.entries(ACTORS).map(([k, a]) => {
                const on = draft.actors.includes(k)
                return (
                  <button key={k} type="button" aria-pressed={on}
                    onClick={() => setDraft({ ...draft, actors: on ? draft.actors.filter(x => x !== k) : [...draft.actors, k] })}
                    className={cn('flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium transition-colors', on ? 'bg-slate-900 text-white' : a.tone ?? 'bg-slate-100 text-slate-600 hover:bg-slate-200')}>
                    {createElement(a.icon, { className: 'size-3.5', 'aria-hidden': true })}{a.label}
                  </button>
                )
              })}
            </div>

            <div className="mt-5 flex items-center gap-2">
              {draft.id && <button type="button" onClick={remove} className="flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium text-red-600 hover:bg-red-50"><Trash2 className="size-4" />Удалить</button>}
              <button type="button" onClick={() => setDraft(null)} className="ml-auto h-9 rounded-lg border border-slate-200 px-3 text-[13px] font-medium text-slate-700 hover:bg-slate-50">Отмена</button>
              <button type="button" onClick={save} disabled={!draft.title.trim()} className="h-9 rounded-lg bg-slate-900 px-4 text-[13px] font-medium text-white hover:bg-slate-800 disabled:opacity-40">Сохранить</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

const when = (iso: string) => new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const nameOf = (w: Who) => w?.full_name || 'кто-то'

// Who added the card and who changed it last, and when.
function Stamp_({ s }: { s: Step }) {
  const line = s.updated_at ? `Изменил ${nameOf(s.editor)} · ${when(s.updated_at)}` : s.author ? `Добавил ${nameOf(s.author)} · ${when(s.created_at)}` : null
  return line ? <p className="mt-2 border-t border-slate-100 pt-1.5 text-[11px] text-slate-400">{line}</p> : null
}

const ACTION = { added: 'добавил', changed: 'изменил', deleted: 'удалил' } as const
// «История»: every card added, changed or deleted — who, what and when (newest first).
function HistoryPanel({ onClose }: { onClose: () => void }) {
  const [rows, setRows] = useState<LogRow[] | null>(null)
  useEffect(() => {
    createClient().from('process_steps_log').select('id, action, title, parent_title, at, who:profiles(full_name)').order('at', { ascending: false }).limit(200)
      .then(({ data }) => setRows((data as unknown as LogRow[] | null) ?? []))
  }, [])
  return (
    <div data-overlay className="fixed inset-0 z-[1200] flex justify-end bg-slate-900/30" onClick={onClose}>
      <div className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h2 className="text-[16px] font-bold text-slate-900">История изменений</h2>
          <button type="button" onClick={onClose} aria-label="Закрыть" className="flex size-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100"><X className="size-4" /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-3">
          {rows === null ? <div className="space-y-2">{[...Array(5)].map((_, i) => <div key={i} className="skeleton h-12 rounded-lg" />)}</div>
            : !rows.length ? <p className="py-10 text-center text-[13px] text-slate-500">Пока никто ничего не менял</p>
            : (
              <ul className="divide-y divide-slate-100">
                {rows.map(r => (
                  <li key={r.id} className="py-2.5">
                    <p className="text-[13.5px] text-slate-800"><b className="font-semibold">{nameOf(r.who)}</b> {ACTION[r.action]} «{r.title}»</p>
                    <p className="text-[12px] text-slate-500">{r.parent_title ? `подоперация в «${r.parent_title}» · ` : ''}{when(r.at)}</p>
                  </li>
                ))}
              </ul>
            )}
        </div>
      </div>
    </div>
  )
}

// Who does the step: small grey chips under the card text.
function Actors({ keys }: { keys: string[] | null }) {
  const list = (keys ?? []).filter(k => ACTORS[k])
  if (!list.length) return null
  return (
    <div className="mt-2 flex flex-wrap gap-1">
      {list.map(k => (
        <span key={k} className={cn('flex items-center gap-1 rounded-md px-2 py-0.5 text-[12px] font-medium', ACTORS[k].tone ?? 'bg-slate-100 text-slate-700')}>
          {createElement(ACTORS[k].icon, { className: 'size-3.5', 'aria-hidden': true })}{ACTORS[k].label}
        </span>
      ))}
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
