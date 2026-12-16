'use client'

import { Fragment, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { X, Ship, Filter, Send, Truck, Save, User, Anchor, MapPin, ArrowRight } from 'lucide-react'
import { ContainerArt, containerTypeColor } from '@/components/container-art'
import { SearchableSelect } from '@/components/searchable-select'
import { createClient } from '@/lib/supabase/client'
import { stationEn, cargoContactError, carrierRequestText } from '@/lib/cargo-requests'
import { topValues, type Habit } from '@/lib/client-habits'
import { nextHints, type RouteRow } from '@/lib/route-suggest'

const emptyDraft = { client_id: '', client_name: '', phone: '', container_number: '', origin: '', port: '', transit: '', station: '', destination: '', loading_date: '', supplier: '', carrier_id: '', sender_name: '', shipper_phone: '', weight_kg: '', delivery_cost: '', price: '', container_size: '40', container_type: 'Выкупной', for_sale: '', container_owner: '', transport: '', via: '', cargo: '' }
const CONTAINER_TYPES = [
  ['Выкупной', 'bg-indigo-500 text-white border-indigo-500'], ['Возвратный', 'bg-amber-500 text-white border-amber-500'],
  ['Малшы', 'bg-violet-500 text-white border-violet-500'], ['Sinorail', 'bg-indigo-500 text-white border-indigo-500'],
] as const
// Classes shared with the new shipment window (shipments/page.tsx).
const inpCls = 'h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-[13px] text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500/30 focus:border-indigo-300'
const labelCls = 'mb-1 block text-[11px] font-medium uppercase tracking-wider text-slate-500'
const sectionCls = 'mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400'
const cardCls = 'rounded-2xl bg-white/60 p-4 ring-1 ring-white/80'
const pill = (label: string, active: boolean, onClick: () => void, activeCls = 'border-slate-900 bg-slate-900 text-white') => (
  <button key={label} type="button" onClick={onClick} aria-pressed={active}
    className={`h-7 rounded-full border px-3 text-[11px] font-medium transition-all ${active ? activeCls : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300'}`}>{label}</button>
)
// Round icon above a field; `color` is set once the field is filled.
const step = (icon: ReactNode, label: string, color: string) => (
  <div className="flex flex-col items-center">
    <div className={`relative z-10 flex h-10 w-10 items-center justify-center rounded-full transition-all ${color ? `${color} text-white shadow-md` : 'bg-white text-slate-400 ring-2 ring-dashed ring-slate-300'}`}>{icon}</div>
    <p className="mt-1.5 text-center text-[10px] font-semibold uppercase tracking-wider text-slate-500">{label}</p>
  </div>
)

// Route points: draft field, label, icon, Справочники category.
const ROUTE = [
  ['origin', 'Откуда', <Ship key="o" className="h-4 w-4" />, 'city'],
  ['port', 'Порт перевалки', <Anchor key="p" className="h-4 w-4" />, 'port'],
  ['transit', 'Промежуточный', <MapPin key="t" className="h-4 w-4" />, 'via'],
  ['station', 'Погранпереход КЗ', <Filter key="s" className="h-4 w-4" />, 'station'],
  ['destination', 'Куда', <Ship key="d" className="h-4 w-4" />, 'city'],
] as const

// "New cargo request" window: same shell, cards and controls as the new shipment window on the shipments page.
// Opened from the cargo requests page, the shipments toolbar and a CRM chat. `onCreated(sendFailed)` fires after the request is saved.
// `editId`: edit that request instead — the form loads it, saving updates it and replaces its cargo; nothing is re-posted to the carrier.
// From a chat: `chat` fills the client and links the request to the chat; `habits` are the client's usual routes as presets; `footer` sits under the form.
export function NewCargoRequest({ onClose, onCreated, chat, habits = [], footer, editId }: {
  onClose: () => void; onCreated: (sendFailed: boolean) => void; editId?: string
  chat?: { id: string; client_id: string | null; client_name: string; phone: string }; habits?: Habit[]; footer?: ReactNode
}) {
  const [draft, setDraft] = useState(chat ? { ...emptyDraft, client_id: chat.client_id ?? '', client_name: chat.client_name, phone: chat.phone } : emptyDraft)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (!editId) return
    createClient().from('cargo_requests').select('*, cargo_request_items(name, position), sender:senders(name)').eq('id', editId).single().then(({ data }) => {
      if (!data) return
      const row = data as Record<string, unknown> & { cargo_request_items: { name: string; position: number }[]; sender: { name: string } | null }
      const fields = Object.fromEntries(Object.keys(emptyDraft).map(k => [k, row[k] == null ? emptyDraft[k as keyof typeof emptyDraft] : String(row[k])]))
      // Older requests point at the senders table; new ones hold the name from Справочники.
      setDraft({ ...emptyDraft, ...fields, sender_name: fields.sender_name || row.sender?.name || '', cargo: row.cargo_request_items.sort((a, b) => a.position - b.position)[0]?.name ?? '' })
    })
  }, [editId])
  const [saveError, setSaveError] = useState('')
  const [carriers, setCarriers] = useState<{ id: string; name: string; telegram_chat_id: number | null }[]>([])
  useEffect(() => {
    createClient().from('carriers').select('id, name, telegram_chat_id').order('name')
      .then(({ data }) => setCarriers(data ?? []))
  }, [])
  // Same reference lists as the shipment form (Справочники): cities and cargo.
  const [refs, setRefs] = useState<Record<string, { value: string; label: string; name_en?: string | null; phone?: string | null; maps_url?: string | null }[]>>({})
  useEffect(() => {
    createClient().from('reference_items').select('category, name, name_en, phone, maps_url').order('name').then(({ data }) =>
      setRefs(Object.groupBy((data ?? []).map(r => ({ ...r, category: r.category as string, value: r.name as string, label: r.name as string })), r => r.category) as typeof refs))
  }, [])
  const [clients, setClients] = useState<{ id: string; name: string; phone: string | null }[]>([])
  useEffect(() => {
    createClient().from('clients').select('id, name, phone').order('name').then(({ data }) => setClients(data ?? []))
  }, [])
  // Past routes for the next-point hints (shipments + earlier requests).
  // ponytail: up to ~6k rows counted in the browser; move to an SQL view if history outgrows that.
  const [history, setHistory] = useState<RouteRow[]>([])
  const [senderCount, setSenderCount] = useState<Record<string, number>>({})
  useEffect(() => {
    const db = createClient()
    Promise.all([
      db.from('shipments').select('origin, port, via, destination_station, destination_city, sender_name').limit(5000),
      db.from('cargo_requests').select('origin, port, transit, station, destination').limit(1000),
    ]).then(([s, r]) => {
      const count: Record<string, number> = {}
      for (const x of s.data ?? []) if (x.sender_name) count[x.sender_name] = (count[x.sender_name] ?? 0) + 1
      setSenderCount(count)
      setHistory([
        ...(s.data ?? []).map(x => ({ origin: x.origin, port: x.port, transit: x.via, station: x.destination_station, destination: x.destination_city })),
        ...(r.data ?? []),
      ])
    })
  }, [])
  // A value missing from Справочники is added there right away.
  const addRef = (category: string) => async (name: string) => {
    const { error } = await createClient().from('reference_items').insert({ category, name })
    if (error) { setSaveError(`Не удалось добавить в справочник: ${error.message}`); return }
    setRefs(r => ({ ...r, [category]: [...(r[category] ?? []), { value: name, label: name }].sort((x, y) => x.label.localeCompare(y.label, 'ru')) }))
  }
  // Shipments hold free text; a value missing from the lists is left for the manager to pick.
  const known = (list: string, v: string) => (refs[list] ?? []).some(o => o.value === v) ? v : ''
  const applyHabit = (h: Habit) => setDraft(d => ({
    ...d, origin: known('city', h.origin), destination: known('city', h.destination),
    container_size: h.size === 20 || h.size === 45 ? String(h.size) : '40', container_type: CONTAINER_TYPES.some(([t]) => t === h.type) ? h.type : d.container_type,
    cargo: known('cargo', h.cargo), sender_name: known('sender', h.sender) || d.sender_name,
  }))
  // The chosen client's own history: where they load most, which sender and which carrier work with them most.
  type Top = { value: string; label: string; pct: number }[]
  const [tops, setTops] = useState<{ origin: Top; sender: Top; carrier: Top }>({ origin: [], sender: [], carrier: [] })
  useEffect(() => {
    if (!draft.client_id) return
    createClient().from('shipments').select('origin, sender_name, carrier_id').eq('client_id', draft.client_id).order('created_at', { ascending: false }).limit(500)
      .then(({ data }) => {
        const rows = data ?? []
        setTops({
          origin: topValues(rows.map(r => r.origin)).map(t => ({ ...t, label: t.value })),
          sender: topValues(rows.map(r => r.sender_name)).map(t => ({ ...t, label: t.value })),
          carrier: topValues(rows.map(r => r.carrier_id)).flatMap(t => { const c = carriers.find(x => x.id === t.value); return c ? [{ value: c.id, label: c.name, pct: t.pct }] : [] }),
        })
      })
  }, [draft.client_id, carriers])
  const clientTops = draft.client_id ? tops : { origin: [], sender: [], carrier: [] }
  // One-click chips under a field: the client's usual values with their share.
  const chips = (list: Top, current: string, pick: (v: string) => void) => !current && list.length > 0 && (
    <div className="mt-1.5 flex flex-wrap gap-1">
      {list.map(t => (
        <button key={t.value} type="button" onClick={() => pick(t.value)} title={`${t.pct}% перевозок этого клиента`}
          className="flex h-6 max-w-full items-center gap-1 rounded-md bg-white px-2 text-[11px] font-medium text-slate-700 ring-1 ring-slate-200 hover:ring-indigo-300">
          <span className="truncate">{t.label}</span><span className="tabular-nums text-slate-400">{t.pct}%</span>
        </button>
      ))}
    </div>
  )
  const hint = nextHints(history, draft)
  const stationRef = (refs.station ?? []).find(o => o.value === draft.station)
  const via = draft.station ? stationEn(draft.station, stationRef?.name_en) : ''
  // Справочники hold the sender's English name, phone and map link; matched by name, as the carrier endpoint does.
  const senderRef = (refs.sender ?? []).find(o => o.value === draft.sender_name)
  // The same list as in the new shipment window: Справочники, the most used first. A saved name missing from it stays selectable.
  const senderOptions = [...(refs.sender ?? []), ...(draft.sender_name && !senderRef ? [{ value: draft.sender_name, label: draft.sender_name }] : [])]
    .sort((a, b) => (senderCount[b.value] ?? 0) - (senderCount[a.value] ?? 0) || a.label.localeCompare(b.label, 'ru'))
  // The carrier endpoint takes the phone from Справочники; one typed for the previous sender must not stay.
  const pickSender = (v: string) => setDraft(d => ({ ...d, sender_name: v, shipper_phone: '' }))
  // The carrier is also the container supplier. One with a Telegram group gets the request posted there by the bot.
  const carrier = carriers.find(c => c.id === draft.carrier_id)
  const willPost = !editId && !!carrier?.telegram_chat_id
  const set = (key: keyof typeof emptyDraft, value: string) => setDraft(d => ({ ...d, [key]: value }))
  const closeCreate = () => { if (!saving) onClose() }


  async function saveDraft(event: FormEvent) {
    event.preventDefault()
    const validation = cargoContactError(draft)
    if (validation) { setSaveError(validation); return }
    setSaving(true)
    setSaveError('')
    try {
      const shipper_phone = draft.shipper_phone.trim() || null
      const { cargo, ...fields } = draft
      const row = {
        ...fields, container_type: draft.container_type || null, for_sale: draft.container_type === 'Sinorail' && draft.for_sale === 'true', client_id: draft.client_id || null, client_name: draft.client_name.trim(), container_number: draft.container_number || null,
        loading_date: draft.loading_date || null, supplier: carrier?.name ?? null, carrier_id: draft.carrier_id || null,
        sender_id: null, sender_name: draft.sender_name || null, shipper_phone, weight_kg: draft.weight_kg ? Number(draft.weight_kg) : null,
        container_size: Number(draft.container_size), container_owner: draft.container_owner || null, transport: draft.transport || null,
        delivery_cost: draft.delivery_cost ? Number(draft.delivery_cost) : null, price: draft.price ? Number(draft.price) : null,
        port: draft.port || null, transit: draft.transit || null, station: draft.station || null, via: via || null,
      }
      if (editId) {
        const { error } = await createClient().from('cargo_requests').update(row).eq('id', editId)
        if (error) throw error
        await createClient().from('cargo_request_items').delete().eq('request_id', editId)
        if (cargo) await createClient().from('cargo_request_items').insert({ request_id: editId, name: cargo, quantity: 1 })
        return onCreated(false)
      }
      const { data, error } = await createClient().from('cargo_requests').insert({
        ...row, status: 'draft', ...(chat && { chat_id: chat.id, source: 'whatsapp' }),
      }).select('id').single()
      if (error) throw error
      // The request is saved either way; a failed item insert only loses the cargo name.
      if (cargo) await createClient().from('cargo_request_items').insert({ request_id: data.id, name: cargo, quantity: 1 })
      // The carrier endpoint posts the request to the carrier's Telegram group.
      onCreated(willPost && !(await fetch('/api/cargo-request/carrier', { method: 'POST', body: JSON.stringify({ id: data.id }) })).ok)
    } catch {
      setSaveError(editId ? 'Не удалось сохранить изменения. Данные остались в форме — попробуйте ещё раз.' : 'Не удалось сохранить заявку. Данные остались в форме — попробуйте ещё раз.')
    } finally { setSaving(false) }
  }

  return (
    <div data-overlay className="fixed inset-0 z-[100] flex items-end justify-center md:items-center md:p-4" onClick={closeCreate}>
      <div className="absolute inset-0 bg-black/30 backdrop-blur-sm animate-in fade-in duration-150" />
      <form onSubmit={saveDraft} onClick={e => e.stopPropagation()} onKeyDown={e => { if (e.key === 'Escape') closeCreate() }}
        className="relative mx-3 mb-3 flex max-h-[92vh] w-full flex-col overflow-hidden rounded-[28px] border border-white/60 bg-gradient-to-br from-indigo-50/70 via-white/60 to-violet-50/70 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_12px_40px_-4px_rgba(79,70,229,0.25),0_4px_12px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_0_rgba(255,255,255,0.8)] backdrop-blur-[24px] backdrop-saturate-200 animate-in slide-in-from-bottom duration-200 md:mx-0 md:mb-0 md:w-[90vw] md:max-w-[1100px] md:zoom-in-95">
        <div className="flex items-center justify-between border-b border-white/60 px-5 pb-3 pt-3">
          <p className="font-heading text-[15px] font-bold text-slate-900">{editId ? 'Редактирование заявки' : 'Новая заявка'}</p>
          <button type="button" onClick={closeCreate} aria-label="Закрыть" className="flex h-8 w-8 items-center justify-center rounded-full bg-white/50 transition-colors active:bg-white/80"><X className="h-4 w-4 text-slate-500" /></button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {habits.length > 0 && (
            <div>
              <p className={sectionCls}>Обычно возит</p>
              <div className="flex flex-wrap gap-1.5">
                {habits.map(h => (
                  <button key={`${h.origin}-${h.destination}`} type="button" onClick={() => applyHabit(h)} title={[h.size && `${h.size} ft`, h.cargo, h.sender].filter(Boolean).join(' · ')}
                    className="flex h-8 items-center gap-1.5 rounded-lg border border-white/80 bg-white/60 px-2.5 text-[12px] font-medium text-slate-700 hover:bg-white">
                    {h.origin} <ArrowRight className="size-3 text-slate-400" aria-hidden="true" /> {h.destination}
                    <span className="tabular-nums text-slate-400">{h.count}×</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          <div>
            <p className={sectionCls}>Участники</p>
            <div className={cardCls}>
              <div className="mb-3 hidden grid-cols-3 gap-3 sm:grid">
                {step(<User className="h-4 w-4" />, 'Клиент', draft.client_id ? 'bg-indigo-500' : '')}
                {step(<Send className="h-4 w-4" />, 'Отправитель', draft.sender_name ? 'bg-emerald-500' : '')}
                {step(<Truck className="h-4 w-4" />, 'Перевозчик', draft.carrier_id ? 'bg-amber-500' : '')}
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {/* Phones are not asked here: the client's comes from the client card, the sender's from the sender's record or the reference list. */}
                <SearchableSelect placeholder="Клиент *" options={clients.map(c => ({ value: c.id, label: c.name }))} value={draft.client_id}
                  onChange={v => { const c = clients.find(c => c.id === v); setDraft(d => ({ ...d, client_id: v, client_name: c?.name ?? '', phone: c?.phone ?? '' })) }} />
                <div className="min-w-0">
                  <SearchableSelect placeholder="Отправитель (yard)" options={senderOptions} value={draft.sender_name} onChange={pickSender} onCreate={addRef('sender')} />
                  {chips(clientTops.sender, draft.sender_name, pickSender)}
                </div>
                <div className="min-w-0">
                  <SearchableSelect placeholder="Перевозчик" options={carriers.map(c => ({ value: c.id, label: c.telegram_chat_id ? `${c.name} · Telegram` : c.name }))} value={draft.carrier_id} onChange={v => set('carrier_id', v)} />
                  {chips(clientTops.carrier, draft.carrier_id, v => set('carrier_id', v))}
                </div>
              </div>
            </div>
          </div>

          {/* Container: the same block as the new shipment window (picture left; size, type, date, cargo right) — a request has no container number yet. */}
          <div className="grid grid-cols-1 items-center gap-5 rounded-2xl bg-white/50 p-4 ring-1 ring-white/80 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
            <div className="flex min-h-[140px] items-center justify-center"><ContainerArt size={draft.container_size} color={containerTypeColor(draft.container_type)} /></div>
            <div className="space-y-3">
              <div>
                <p className={labelCls}>Размер</p>
                <div className="flex gap-1" role="group" aria-label="Размер контейнера">{(['20', '40', '45'] as const).map(v => pill(`${v} ft`, draft.container_size === v, () => set('container_size', v)))}</div>
              </div>
              <div>
                <p className={labelCls}>Тип</p>
                <div className="flex flex-wrap gap-1">{CONTAINER_TYPES.map(([v, cls]) => pill(v, draft.container_type === v, () => set('container_type', v), cls))}</div>
                {/* Sinorail bought from the carrier to sell on: the carrier sees it as SOC. */}
                {draft.container_type === 'Sinorail' && <div className="mt-1.5">{pill('На продажу · SOC', draft.for_sale === 'true', () => set('for_sale', draft.for_sale === 'true' ? '' : 'true'))}</div>}
              </div>
              <div>
                <p className={labelCls}>Доставка после таможни</p>
                {/* From customs to the destination city. A second click clears the choice. */}
                <div className="flex gap-1" role="group" aria-label="Доставка после таможни">{([['rail', 'ЖД'], ['truck', 'Авто']] as const).map(([v, l]) => pill(l, draft.transport === v, () => set('transport', draft.transport === v ? '' : v)))}</div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1.1fr_1.2fr_0.8fr]">
                <label><span className={labelCls}>Дата загрузки</span><input type="date" className={inpCls} value={draft.loading_date} onChange={e => set('loading_date', e.target.value)} /></label>
                <div><span className={labelCls}>Товар</span><SearchableSelect placeholder="Выберите..." onCreate={addRef('cargo')} options={refs.cargo ?? []} value={draft.cargo} onChange={v => set('cargo', v)} /></div>
                <label><span className={labelCls}>Вес, кг</span><input type="number" min={0} step="any" placeholder="—" className={inpCls} value={draft.weight_kg} onChange={e => set('weight_kg', e.target.value)} /></label>
              </div>
            </div>
          </div>

          <div>
            <p className={sectionCls}>Маршрут</p>
            <div className={cardCls}>
              {/* Every point the container passes, in order. Only «Откуда» and «Куда» are needed; the rest fill in as the route is known. */}
              <div className="mb-3 hidden grid-cols-5 gap-3 sm:grid">
                {ROUTE.map(([key, label, icon]) => <Fragment key={key}>{step(icon, label, draft[key] ? (key === 'destination' ? 'bg-emerald-500' : 'bg-slate-800') : '')}</Fragment>)}
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
                {ROUTE.map(([key, label, , category]) => (
                  <div key={key} className="min-w-0">
                    <SearchableSelect placeholder={label} onCreate={addRef(category)} options={refs[category] ?? []} value={draft[key]} onChange={v => set(key, v)} />
                    {key === 'origin' && chips(clientTops.origin, draft.origin, v => set('origin', v))}
                    {/* Most common next point after the previous one; click fills it. */}
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {hint?.key === key && hint.hints.map(h => (
                        <button key={h.value} type="button" onClick={() => set(key, h.value)} title={h.pct === null ? 'Обычный маршрут' : `${h.pct}% перевозок`}
                          className="flex h-6 max-w-full items-center gap-1 rounded-md bg-white px-2 text-[11px] font-medium text-slate-700 ring-1 ring-slate-200 hover:ring-indigo-300">
                          <span className="truncate">{h.value}</span>{h.pct !== null && <span className="tabular-nums text-slate-400">{h.pct}%</span>}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              {draft.origin && draft.destination && (
                <p className="mt-3 flex flex-wrap items-center gap-1 text-[12px] text-slate-500">
                  {ROUTE.map(([key]) => draft[key]).filter(Boolean).map((p, i) => (
                    <span key={i} className="flex items-center gap-1">{i > 0 && <ArrowRight className="size-3 text-slate-300" aria-hidden="true" />}{p}</span>
                  ))}
                </p>
              )}
            </div>
          </div>

          {/* Internal numbers, full width under the route: they go into the shipment, never into the carrier's Telegram message. */}
          <div>
            <p className={sectionCls}>Стоимость</p>
            <div className={`${cardCls} grid grid-cols-1 gap-3 sm:grid-cols-2`}>
              <label><span className={labelCls}>Доставка до РК, $</span><input type="number" min={0} step="any" placeholder="—" className={inpCls} value={draft.delivery_cost} onChange={e => set('delivery_cost', e.target.value)} /></label>
              <label><span className={labelCls}>Цена клиенту, $</span><input type="number" min={0} step="any" placeholder="—" className={inpCls} value={draft.price} onChange={e => set('price', e.target.value)} /></label>
            </div>
          </div>

          {willPost && (
            <div>
              <p className={sectionCls}>Уйдёт в Telegram-группу перевозчика</p>
              <pre className={`${cardCls} whitespace-pre-wrap break-words font-sans text-[13px] leading-snug text-slate-700`}>{carrierRequestText({ ...draft, for_sale: draft.container_type === 'Sinorail' && draft.for_sale === 'true', via, container_size: Number(draft.container_size), yard: senderRef?.name_en || draft.sender_name, shipper_phone: draft.shipper_phone || senderRef?.phone, maps_url: senderRef?.maps_url })}</pre>
            </div>
          )}
          {!editId && <p className="px-1 text-[12px] text-slate-500">Ссылка для настоящей отправки клиенту появится на следующем этапе.</p>}
          {footer}
          {saveError && <p role="alert" className="px-1 text-[13px] text-red-600">{saveError}</p>}
        </div>

        <div className="flex items-center gap-2 border-t border-white/60 bg-white/20 px-5 pb-3 pt-3">
          <button type="button" onClick={closeCreate} className="h-10 flex-1 rounded-xl border border-white/80 bg-white/60 text-[13px] font-medium text-slate-600 transition-colors active:bg-white/90">Отмена</button>
          <button type="submit" disabled={saving} className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 text-[13px] font-semibold text-white shadow-md shadow-indigo-500/25 active:bg-indigo-700 disabled:opacity-50">
            <Save className="h-3.5 w-3.5" /> {saving ? 'Сохраняем…' : editId ? 'Сохранить' : willPost ? 'Сохранить и отправить' : 'Сохранить'}
          </button>
        </div>
      </form>
    </div>
  )
}
