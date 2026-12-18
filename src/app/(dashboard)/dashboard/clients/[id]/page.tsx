'use client'

import { ClientChat } from '@/components/client-chat'
import { useEffect, useState, useMemo } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { useShipmentModal } from '@/lib/shipment-modal'
import { type Client, type Shipment, getShipmentStatus } from '@/types/database'
import { fmtDate } from '@/lib/utils'
import {
  ArrowLeft, Phone, MapPin, Globe, Ship, Package, TrendingUp, Calendar, ArrowDownLeft,
  DollarSign, Container, Truck, CheckCircle2,
  Pencil, X as XIcon, Save, MessageSquare, User, Bell, BellOff,
  HandCoins,
} from 'lucide-react'
import { useProfile } from '@/lib/useProfile'
import { StatCard } from '@/components/stat-card'
import { Chip } from '@/components/chip'
import { AddPriceButton, PriceDialog } from '@/components/price-dialog'
import { FilterBar, FilterTabs, SearchInput } from '@/components/filter-bar'
import { OperationPopup } from '@/components/operation-popup'
import { money as inCurrency } from '@/lib/accounts'
import { flowUsd, isFlow } from '@/lib/profit'

// A payment of the client: an income tied to the client or to one of its shipments.
type Pay = { id: string; date: string; type: string; amount: number; currency: string; account_amount: number | null; shipment_usd: number | null; category: string | null; description: string | null; shipment_id: string | null; account: { currency: string } | null; shipment: { container_number: string | null } | null }
const PAY_COLS = 'id, date, type, amount, currency, account_amount, shipment_usd, category, description, shipment_id, account:accounts(currency), shipment:shipments(container_number)'

export default function ClientDetailPage() {
  const { id } = useParams()
  const router = useRouter()
  const { openShipment } = useShipmentModal()
  const [client, setClient] = useState<Client | null>(null)
  const [shipments, setShipments] = useState<Shipment[]>([])
  const [pricing, setPricing] = useState<Shipment | null>(null) // «+ Цена» opened for this shipment
  const [pays, setPays] = useState<Pay[]>([])
  const [tab, setTab] = useState<'shipments' | 'pays'>('shipments')
  const [opId, setOpId] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const [loading, setLoading] = useState(true)
  const [activityYear, setActivityYear] = useState<string>('all')
  const [shipmentSearch, setShipmentSearch] = useState('')

  // Edit modal
  const { hasRole } = useProfile()
  const canEdit = hasRole('admin', 'manager')
  const [chatOpen, setChatOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [draft, setDraft] = useState<{ name: string; phone: string; address: string; is_russia: boolean }>({
    name: '', phone: '', address: '', is_russia: false,
  })
  const [saving, setSaving] = useState(false)

  // Responsible person: new shipments of this client get it automatically
  const [staff, setStaff] = useState<{ id: string; full_name: string | null }[]>([])
  useEffect(() => {
    if (!canEdit) return
    createClient().from('profiles').select('id, full_name').in('role', ['admin', 'manager']).order('full_name')
      .then(({ data }) => setStaff(data || []))
  }, [canEdit])
  const setManager = async (managerId: string) => {
    if (!client) return
    const manager_id = managerId || null
    const { error } = await createClient().from('clients').update({ manager_id }).eq('id', client.id)
    if (error) { alert(`Не удалось сохранить: ${error.message}`); return }
    setClient({ ...client, manager_id })
  }
  // Automatic WhatsApp status messages (request created, container provided, weighed, departed, border, delivered).
  const toggleNotify = async () => {
    if (!client) return
    const wa_notify = !client.wa_notify
    const { error } = await createClient().from('clients').update({ wa_notify }).eq('id', client.id)
    if (error) { alert(`Не удалось сохранить: ${error.message}`); return }
    setClient({ ...client, wa_notify })
  }

  const openEdit = () => {
    if (!client) return
    setDraft({
      name: client.name || '',
      phone: client.phone || '',
      address: client.address || '',
      is_russia: !!client.is_russia,
    })
    setEditOpen(true)
  }

  // Hide the mobile bottom nav while the edit modal is open
  useEffect(() => {
    if (editOpen) document.documentElement.setAttribute('data-chat-open', 'true')
    else document.documentElement.removeAttribute('data-chat-open')
    return () => document.documentElement.removeAttribute('data-chat-open')
  }, [editOpen])
  const saveEdit = async () => {
    if (!client) return
    setSaving(true)
    const supabase = createClient()
    const { data } = await supabase
      .from('clients')
      .update({
        name: draft.name.trim() || client.name,
        phone: draft.phone.trim() || null,
        address: draft.address.trim() || null,
        is_russia: draft.is_russia,
      })
      .eq('id', client.id)
      .select()
      .single()
    if (data) setClient(data as Client)
    setSaving(false)
    setEditOpen(false)
  }

  useEffect(() => {
    const supabase = createClient()
    const load = async () => {
      const [{ data: c }, { data: sh }, { data: own }, { data: tied }] = await Promise.all([
        supabase.from('clients').select('*').eq('id', id).single(),
        supabase.from('shipments').select('id, container_number, container_size, origin, destination_station, destination_city, loading_date, departure_date, export_date, via_date, port, via, arrival_date, customs_date, release_date, truck_date, delivery_date, is_completed, client_id, price, carrier:carriers(name)').eq('client_id', id).order('departure_date', { ascending: false }),
        // The client's payments: written on the client, or on one of its shipments.
        supabase.from('transactions').select(PAY_COLS).eq('type', 'income').eq('client_id', id),
        supabase.from('transactions').select(`${PAY_COLS}, owner:shipments!inner(client_id)`).eq('type', 'income').eq('owner.client_id', id),
      ])
      const all = new Map<string, Pay>()
      for (const t of [...(own ?? []), ...(tied ?? [])] as unknown as Pay[]) if (isFlow(t)) all.set(t.id, t)
      setPays([...all.values()].sort((a, b) => b.date.localeCompare(a.date)))
      setClient(c)
      setShipments((sh || []) as any)
      setLoading(false)
    }
    load()
  }, [id, reload])

  // ── Analytics ──
  const analytics = useMemo(() => {
    if (!shipments.length) return null

    const total = shipments.length
    const delivered = shipments.filter(s => s.delivery_date || s.is_completed).length
    const inTransit = shipments.filter(s => s.departure_date && !s.arrival_date && !s.delivery_date && !s.is_completed).length
    const atBorder = shipments.filter(s => s.arrival_date && !s.delivery_date && !s.is_completed).length

    // Avg delivery time
    const withBoth = shipments.filter(s => s.departure_date && s.delivery_date)
    const avgDays = withBoth.length > 0
      ? Math.round(withBoth.reduce((sum, s) => sum + (new Date(s.delivery_date!).getTime() - new Date(s.departure_date!).getTime()) / 86400000, 0) / withBoth.length)
      : 0

    // Top origin
    const origins: Record<string, number> = {}
    shipments.forEach(s => { if (s.origin) origins[s.origin] = (origins[s.origin] || 0) + 1 })
    const topOrigin = Object.entries(origins).sort(([, a], [, b]) => b - a)[0]

    // Top carrier
    const carriers: Record<string, number> = {}
    shipments.forEach(s => { const name = (s as any).carrier?.name; if (name) carriers[name] = (carriers[name] || 0) + 1 })
    const topCarrier = Object.entries(carriers).sort(([, a], [, b]) => b - a)[0]

    // Container sizes
    const size20 = shipments.filter(s => s.container_size === 20).length
    const size40 = shipments.filter(s => s.container_size === 40).length

    // Available years
    const yearsSet = new Set<string>()
    shipments.forEach(s => { if (s.departure_date) yearsSet.add(s.departure_date.slice(0, 4)) })
    const availableYears = Array.from(yearsSet).sort()

    // Monthly activity by selected year
    const MONTH_LABELS = ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек']
    const monthlyActivity: { month: string; count: number }[] = []

    if (activityYear === 'all') {
      // By year totals
      availableYears.forEach(y => {
        const count = shipments.filter(s => s.departure_date?.startsWith(y)).length
        monthlyActivity.push({ month: y, count })
      })
    } else {
      // Specific year — all 12 months
      for (let m = 0; m < 12; m++) {
        const key = `${activityYear}-${String(m + 1).padStart(2, '0')}`
        const count = shipments.filter(s => s.departure_date?.startsWith(key)).length
        monthlyActivity.push({ month: MONTH_LABELS[m], count })
      }
    }
    const maxMonthly = Math.max(...monthlyActivity.map(m => m.count), 1)

    // First & last shipment
    const dates = shipments.filter(s => s.departure_date).map(s => new Date(s.departure_date!).getTime())
    const firstShipment = dates.length ? new Date(Math.min(...dates)) : null
    const lastShipment = dates.length ? new Date(Math.max(...dates)) : null

    return {
      total, delivered, inTransit, atBorder, avgDays,
      topOrigin, topCarrier, size20, size40,
      monthlyActivity, maxMonthly, availableYears,
      firstShipment, lastShipment,
    }
  }, [shipments, activityYear])

  // Money in dollars. A payment tied to a container pays that container; a common payment covers the oldest unpaid
  // containers first. Debt = what is still unpaid on the priced containers; credit = paid above all prices.
  const money = useMemo(() => {
    const paid: Record<string, number> = {}
    const price = (s: Shipment) => (s as { price?: number | null }).price ?? null
    let pool = 0, total = 0
    for (const t of pays) {
      const v = flowUsd(t) ?? 0
      total += v
      if (t.shipment_id && shipments.some(s => s.id === t.shipment_id)) paid[t.shipment_id] = (paid[t.shipment_id] ?? 0) + v
      else pool += v
    }
    for (const s of shipments.filter(s => price(s) != null).sort((a, b) => (a.departure_date ?? '9').localeCompare(b.departure_date ?? '9'))) {
      const take = Math.min(Math.max(price(s)! - (paid[s.id] ?? 0), 0), pool)
      if (take > 0) { paid[s.id] = (paid[s.id] ?? 0) + take; pool -= take }
    }
    const debt = shipments.reduce((sum, s) => sum + (price(s) == null ? 0 : Math.max(price(s)! - (paid[s.id] ?? 0), 0)), 0)
    return { paid, total, debt, credit: pool, noPrice: shipments.filter(s => price(s) == null).length, skipped: pays.filter(t => flowUsd(t) == null).length }
  }, [shipments, pays])

  if (loading) {
    return (
      <div className="space-y-5">
        <div className="flex items-center gap-3">
          <div className="skeleton w-8 h-8 rounded-lg" />
          <div className="skeleton h-7 w-48 rounded-lg" />
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[...Array(4)].map((_, i) => <div key={i} className="skeleton h-24 rounded-xl" />)}
        </div>
        <div className="skeleton h-64 rounded-xl" />
      </div>
    )
  }

  if (!client) return <p className="text-[13px] text-slate-400 py-10 text-center">Клиент не найден</p>

  const q = shipmentSearch.trim().toLowerCase()
  const visibleShipments = shipments.filter(s => !q || [s.container_number, s.origin, s.destination_city, s.destination_station].some(v => v?.toLowerCase().includes(q)))
  const usd = (n: number) => `$${Math.round(n).toLocaleString('ru-RU')}`
  const paidBy = money.paid
  const month = (d?: Date | null) => d ? d.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' }).replace(' г.', '') : '—'
  const initials = client.name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2)

  return (
    <div>
    <div className="space-y-5">
      {/* Breadcrumbs */}
      <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
        <a href="/dashboard/clients" className="hover:text-slate-600 transition-colors">Клиенты</a>
        <span>/</span>
        <span className="text-slate-700 font-medium">{client.name}</span>
      </div>

      {/* ── Header ── */}
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-indigo-600 flex items-center justify-center text-white text-[12px] font-bold shrink-0">
          {initials}
        </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-[20px] font-bold text-slate-900 tracking-tight font-heading truncate">{client.name}</h1>
            <div className="flex items-center gap-3 mt-0.5 flex-wrap">
              <Chip>{client.is_russia ? 'Россия' : 'Казахстан'}</Chip>
              {client.phone && (
                <span className="flex items-center gap-1 text-[11px] text-slate-400">
                  <Phone className="w-3 h-3" strokeWidth={1.8} />
                  {client.phone}
                </span>
              )}
              {client.address && (
                <span className="flex items-center gap-1 text-[11px] text-slate-400 hidden md:flex">
                  <MapPin className="w-3 h-3" strokeWidth={1.8} />
                  {client.address}
                </span>
              )}
            </div>
          </div>
          {canEdit && (
            <button
              onClick={() => setChatOpen(o => !o)}
              aria-pressed={chatOpen}
              className={`shrink-0 h-9 px-3 rounded-xl border flex items-center gap-2 text-[13px] font-medium active:scale-95 transition-all ${chatOpen ? 'bg-slate-900 border-slate-900 text-white' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}
            >
              <MessageSquare className="w-4 h-4" strokeWidth={1.8} />
              Чат
            </button>
          )}
          {canEdit && (
            <button
              onClick={toggleNotify}
              aria-pressed={!!client.wa_notify}
              title={client.wa_notify ? 'WhatsApp-уведомления о перевозках включены — нажмите, чтобы выключить' : 'WhatsApp-уведомления о перевозках выключены — нажмите, чтобы включить'}
              aria-label="WhatsApp-уведомления"
              className={`shrink-0 h-9 px-3 rounded-xl border flex items-center gap-2 text-[13px] font-medium active:scale-95 transition-all ${client.wa_notify ? 'bg-slate-900 border-slate-900 text-white' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}
            >
              {client.wa_notify ? <Bell className="w-4 h-4" strokeWidth={1.8} /> : <BellOff className="w-4 h-4" strokeWidth={1.8} />}
              <span className="hidden sm:inline">{client.wa_notify ? 'Уведомления вкл.' : 'Уведомления выкл.'}</span>
            </button>
          )}
          {canEdit && (
            <label title="Ответственный за новые перевозки клиента" className="relative shrink-0 h-9 px-3 rounded-xl border bg-white border-slate-200 text-slate-600 hover:bg-slate-50 flex items-center gap-2 text-[13px] font-medium cursor-pointer transition-all">
              <User className="w-4 h-4" strokeWidth={1.8} />
              <span className="hidden sm:inline">{staff.find(p => p.id === client.manager_id)?.full_name || 'Ответственный'}</span>
              <select aria-label="Ответственный" value={client.manager_id || ''} onChange={e => setManager(e.target.value)}
                className="absolute inset-0 opacity-0 cursor-pointer">
                <option value="">— Не назначен —</option>
                {staff.map(p => <option key={p.id} value={p.id}>{p.full_name || '—'}</option>)}
              </select>
            </label>
          )}
          {canEdit && (
            <button
              onClick={openEdit}
              aria-label="Редактировать клиента"
              className="shrink-0 w-9 h-9 rounded-xl bg-white border border-slate-200 flex items-center justify-center hover:bg-slate-50 active:scale-95 transition-all text-slate-500"
            >
              <Pencil className="w-4 h-4" strokeWidth={1.8} />
            </button>
          )}
      </div>

      {/* ── Edit modal ── */}
      {editOpen && (
        <div data-overlay className="fixed inset-0 z-[70] flex items-end md:items-center justify-center md:p-4" onClick={() => !saving && setEditOpen(false)}>
          <div className="absolute inset-0 bg-black/30 backdrop-blur-sm animate-in fade-in duration-150" />
          <div
            onClick={e => e.stopPropagation()}
            className="relative w-full md:w-[440px] mb-3 mx-3 md:mb-0 md:mx-0 rounded-[28px] bg-gradient-to-br from-indigo-50/70 via-white/60 to-violet-50/70 backdrop-blur-[24px] backdrop-saturate-200 border border-white/60 shadow-[0_12px_40px_-4px_rgba(79,70,229,0.25),0_4px_12px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_0_rgba(255,255,255,0.8)] animate-in slide-in-from-bottom md:zoom-in-95 duration-200 pb-[max(0.75rem,env(safe-area-inset-bottom))] overflow-hidden"
          >
            <div className="flex items-center justify-center pt-2.5 pb-1 md:hidden">
              <div className="w-10 h-1 rounded-full bg-slate-300/70" />
            </div>
            <div className="flex items-center justify-between px-5 pt-3 pb-3 border-b border-white/60">
              <h3 className="text-[15px] font-bold text-slate-900 font-heading">Редактировать клиента</h3>
              <button onClick={() => !saving && setEditOpen(false)} className="w-8 h-8 rounded-full bg-white/50 active:bg-white/80 flex items-center justify-center transition-colors">
                <XIcon className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <div className="px-5 py-4 space-y-3.5">
              <div>
                <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Имя / контактное лицо</label>
                <input
                  type="text"
                  value={draft.name}
                  onChange={e => setDraft(d => ({ ...d, name: e.target.value }))}
                  className="mt-1 w-full h-10 rounded-xl border border-white/80 bg-white/70 backdrop-blur-sm px-3 text-[13px] text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-300 focus:bg-white"
                  placeholder="Иван Иванов"
                />
              </div>
              <div>
                <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Телефон</label>
                <input
                  type="tel"
                  value={draft.phone}
                  onChange={e => setDraft(d => ({ ...d, phone: e.target.value }))}
                  className="mt-1 w-full h-10 rounded-xl border border-white/80 bg-white/70 backdrop-blur-sm px-3 text-[13px] text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-300 focus:bg-white"
                  placeholder="+7 900 000 00 00"
                />
              </div>
              <div>
                <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Адрес</label>
                <input
                  type="text"
                  value={draft.address}
                  onChange={e => setDraft(d => ({ ...d, address: e.target.value }))}
                  className="mt-1 w-full h-10 rounded-xl border border-white/80 bg-white/70 backdrop-blur-sm px-3 text-[13px] text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-300 focus:bg-white"
                  placeholder="Город, улица, дом"
                />
              </div>
              <div>
                <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5 block">Направление</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setDraft(d => ({ ...d, is_russia: false }))}
                    className={`h-10 rounded-xl border text-[13px] font-medium transition-colors ${!draft.is_russia ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-700 font-semibold' : 'bg-white/50 border-white/80 text-slate-500 active:bg-white/80'}`}
                  >
                    🇰🇿 Казахстан
                  </button>
                  <button
                    type="button"
                    onClick={() => setDraft(d => ({ ...d, is_russia: true }))}
                    className={`h-10 rounded-xl border text-[13px] font-medium transition-colors ${draft.is_russia ? 'bg-blue-500/15 border-blue-400/50 text-blue-700 font-semibold' : 'bg-white/50 border-white/80 text-slate-500 active:bg-white/80'}`}
                  >
                    🇷🇺 Россия
                  </button>
                </div>
              </div>
            </div>
            <div className="px-5 pb-4 pt-2 flex items-center gap-2">
              <button
                onClick={() => !saving && setEditOpen(false)}
                disabled={saving}
                className="flex-1 h-10 rounded-xl border border-white/80 bg-white/60 text-slate-600 text-[13px] font-medium active:bg-white/90 disabled:opacity-50 transition-colors"
              >
                Отмена
              </button>
              <button
                onClick={saveEdit}
                disabled={saving || !draft.name.trim()}
                className="flex-1 h-10 rounded-xl bg-indigo-600 text-white text-[13px] font-semibold active:bg-indigo-700 disabled:opacity-50 flex items-center justify-center gap-1.5 shadow-md shadow-indigo-500/25"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Сохранение...' : 'Сохранить'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* ── Stats Cards ── */}
      {analytics && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 md:gap-3">
          <StatCard icon={Ship} label="Всего перевозок" value={analytics.total} />
          <StatCard icon={CheckCircle2} label="Доставлено" value={analytics.delivered} />
          <StatCard icon={Truck} label="В пути" value={analytics.inTransit} />
          <StatCard icon={HandCoins} label="Текущий долг" value={usd(money.debt)} hint={money.credit > 0 ? `аванс ${usd(money.credit)}` : `оплатил ${usd(money.total)}`} />
        </div>
      )}

      {/* ── Activity and «О клиенте»: two gray panels of equal height ── */}
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        {analytics && (
          <div className="flex flex-col rounded-2xl bg-slate-100 p-5">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h3 className="text-[14px] font-semibold text-slate-900">Активность</h3>
              <div className="flex items-center gap-0.5 overflow-x-auto [scrollbar-width:none]">
                {['all', ...analytics.availableYears].map(y => (
                  <button key={y} type="button" onClick={() => setActivityYear(y)} aria-pressed={activityYear === y}
                    className={`h-7 shrink-0 rounded-md px-2.5 text-[12px] font-medium transition-colors ${activityYear === y ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
                    {y === 'all' ? 'Все' : y}
                  </button>
                ))}
              </div>
            </div>
            {/* White plate with thin bars on a baseline; the count above each bar, the period under the line. Empty periods have no bar. */}
            <div className="flex min-h-[200px] flex-1 flex-col rounded-xl bg-white px-4 pb-3 pt-4">
              <div className="flex flex-1 items-stretch gap-1 border-b border-slate-200">
                {analytics.monthlyActivity.map((m, i) => (
                  <div key={i} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1">
                    {m.count > 0 && <>
                      <span className="text-[12px] font-semibold tabular-nums text-slate-700">{m.count}</span>
                      <div className="w-full max-w-[28px] rounded-t-md bg-indigo-500" style={{ height: `${(m.count / analytics.maxMonthly) * 80}%` }} />
                    </>}
                  </div>
                ))}
              </div>
              <div className="flex gap-1 pt-2">
                {analytics.monthlyActivity.map((m, i) => (
                  <span key={i} className="min-w-0 flex-1 text-center text-[12px] tabular-nums text-slate-500 max-sm:text-[10px]">{m.month}</span>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Facts about the client as a white grid of label / value cells. */}
        <div className="flex flex-col rounded-2xl bg-slate-100 p-5">
          <h3 className="mb-4 flex h-7 items-center text-[14px] font-semibold text-slate-900">О клиенте</h3>
          {/* Plain label / value list: one font, one size, label left, value right. */}
          <div className="flex-1 divide-y divide-slate-100 rounded-xl bg-white px-4 text-[13px]">
            {([
              [Globe, 'Направление', client.is_russia ? 'Россия' : 'Казахстан', ''],
              [Phone, 'Телефон', client.phone || '—', ''],
              [MapPin, 'Адрес', client.address || '—', ''],
              [Ship, 'Откуда чаще', analytics?.topOrigin?.[0] ?? '—', analytics?.topOrigin ? `${analytics.topOrigin[1]} перевозок` : ''],
              [Truck, 'Перевозчик', analytics?.topCarrier?.[0] ?? '—', analytics?.topCarrier ? `${analytics.topCarrier[1]} перевозок` : ''],
              [Container, 'Контейнеры', analytics ? `20ft — ${analytics.size20}, 40ft — ${analytics.size40}` : '—', ''],
              [Calendar, 'Первая перевозка', month(analytics?.firstShipment), ''],
              [Calendar, 'Последняя перевозка', month(analytics?.lastShipment), ''],
              [ArrowDownLeft, 'Оплатил всего', usd(money.total), `${pays.length} ${pays.length % 10 === 1 && pays.length % 100 !== 11 ? 'оплата' : pays.length % 10 >= 2 && pays.length % 10 <= 4 && (pays.length % 100 < 12 || pays.length % 100 > 14) ? 'оплаты' : 'оплат'}`],
              [HandCoins, 'Без цены', money.noPrice ? `${money.noPrice} перевозок` : '—', ''],
            ] as const).map(([Icon, label, value, note]) => (
              <div key={label} className="flex h-[34px] items-center gap-2.5">
                <Icon className="size-4 shrink-0 text-slate-400" strokeWidth={1.8} />
                <span className="shrink-0 text-slate-500">{label}</span>
                <span className="ml-auto min-w-0 truncate text-right font-medium tabular-nums text-slate-900">{value}{note && <span className="font-normal text-slate-400 max-sm:hidden"> · {note}</span>}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ── Shipments and payments: a gray panel, the table is the white block inside ── */}
      <div className="rounded-2xl bg-slate-100 pb-3">
        <FilterBar className="px-4 py-3">
          <FilterTabs label="Раздел" value={tab} onChange={setTab} options={[{ key: 'shipments', label: 'Перевозки', count: shipments.length }, { key: 'pays', label: 'Оплаты', count: pays.length }]} />
          {tab === 'shipments' && <SearchInput value={shipmentSearch} onChange={setShipmentSearch} placeholder="Контейнер, маршрут" />}
        </FilterBar>
        <div className="mx-3 overflow-hidden rounded-xl bg-white">
        {tab === 'pays' ? (
          pays.length === 0 ? <p className="px-6 py-10 text-center text-[14px] font-medium text-slate-500">Оплат пока нет</p> : (
            <table className="w-full table-fixed text-[13px]">
              <colgroup><col className="w-[104px]" /><col className="hidden w-[150px] md:table-column" /><col /><col className="hidden w-[140px] lg:table-column" /><col className="w-[110px]" /></colgroup>
              <thead className="max-md:hidden">
                <tr className="border-b border-slate-100 text-[12px] text-slate-500 [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-medium">
                  <th className="!pl-4 text-left">Дата</th><th className="text-left">Контейнер</th><th className="text-left">Описание</th>
                  <th className="hidden text-right lg:table-cell" title="Сумма в валюте оплаты">Сумма</th><th className="!pr-4 text-right">В долларах</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pays.map(t => {
                  const v = flowUsd(t)
                  return (
                    <tr key={t.id} onClick={() => setOpId(t.id)} className="h-11 cursor-pointer hover:bg-slate-50/70">
                      <td className="whitespace-nowrap py-2.5 pl-4 pr-3 tabular-nums text-slate-700">{fmtDate(t.date)}</td>
                      <td className="hidden whitespace-nowrap px-3 font-semibold tabular-nums text-slate-900 md:table-cell">{t.shipment?.container_number || <span className="font-normal text-slate-400">общая</span>}</td>
                      <td className="px-3"><p className="truncate text-slate-700">{t.description || '—'}</p></td>
                      <td className="hidden whitespace-nowrap px-3 text-right tabular-nums text-slate-700 lg:table-cell">{inCurrency(t.amount, t.currency)}</td>
                      <td className="whitespace-nowrap pl-3 pr-4 text-right font-semibold tabular-nums text-slate-900">{v == null ? <span className="font-normal text-slate-300" title="Валюта не переводится в доллары">—</span> : usd(v)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )
        ) : visibleShipments.length === 0 ? (
          <p className="px-6 py-10 text-center text-[14px] font-medium text-slate-500">{shipmentSearch ? 'Ничего не найдено' : 'Нет перевозок'}</p>
        ) : (
          // Phones: number over route, status on the right; size, route and date from laptops up.
          <table className="w-full table-fixed text-[13px]">
            <colgroup>
              <col className="md:w-[150px]" /><col className="hidden w-[72px] lg:table-column" /><col className="hidden lg:table-column" /><col className="hidden w-[104px] lg:table-column" />
              <col className="w-[130px]" /><col className="hidden w-[110px] md:table-column" /><col className="hidden w-[110px] lg:table-column" /><col className="hidden w-[110px] md:table-column" />
            </colgroup>
            <thead className="max-md:hidden">
              <tr className="border-b border-slate-100 text-[12px] text-slate-500 [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-medium">
                <th className="!pl-4 text-left">Контейнер</th>
                <th className="text-left max-lg:hidden">Размер</th>
                <th className="text-left max-lg:hidden">Маршрут</th>
                <th className="text-left max-lg:hidden">Загрузка</th>
                <th className="text-left">Статус</th>
                <th className="text-right">Цена</th>
                <th className="text-right max-lg:hidden">Оплачено</th>
                <th className="!pr-4 text-right">Долг</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleShipments.map(s => {
                const status = getShipmentStatus(s, client.is_russia)
                // Same colours as Finance → Перевозки: paid green, part paid amber, nothing paid red; no price — no figure.
                const price = (s as { price?: number | null }).price ?? null
                const paid = paidBy[s.id] ?? 0
                const owe = price == null ? null : price - paid
                const oweCls = owe == null ? '' : owe <= 0 ? 'text-emerald-700' : paid > 0 ? 'text-amber-700' : 'text-red-600'
                const route = `${s.origin || '?'} → ${s.destination_city || s.destination_station || '?'}`
                return (
                  <tr key={s.id} onClick={() => openShipment(s.id)} className="h-11 cursor-pointer hover:bg-slate-50/70">
                    <td className="py-2.5 pl-4 pr-3">
                      <p className="whitespace-nowrap font-semibold tabular-nums text-slate-900">{s.container_number || 'Без номера'}</p>
                      <p className="mt-0.5 truncate text-[12px] text-slate-500 lg:hidden">{route}</p>
                    </td>
                    <td className="hidden px-3 lg:table-cell">{s.container_size ? <Chip>{s.container_size}ft</Chip> : <span className="text-slate-300">—</span>}</td>
                    <td className="hidden truncate px-3 text-slate-700 lg:table-cell">{route}</td>
                    <td className="hidden whitespace-nowrap px-3 tabular-nums text-slate-700 lg:table-cell">{fmtDate(s.departure_date)}</td>
                    <td className="whitespace-nowrap px-3 max-md:pr-4 max-md:text-right">
                      <Chip tone={status.tone}>{status.label}</Chip>
                      {owe != null && <p className={`mt-0.5 text-[12px] font-medium tabular-nums md:hidden ${oweCls}`}>{owe > 0 ? `долг ${usd(owe)}` : 'оплачено'}</p>}
                    </td>
                    <td className="hidden whitespace-nowrap px-3 text-right tabular-nums text-slate-700 md:table-cell" onClick={price == null ? e => e.stopPropagation() : undefined}>{price == null ? <AddPriceButton onClick={() => setPricing(s)} /> : usd(price)}</td>
                    <td className="hidden whitespace-nowrap px-3 text-right tabular-nums text-slate-700 lg:table-cell">{paid ? usd(paid) : <span className="text-slate-300">—</span>}</td>
                    <td className={`hidden whitespace-nowrap pl-3 pr-4 text-right font-semibold tabular-nums md:table-cell ${oweCls}`}>{owe == null ? <span className="font-normal text-slate-300">—</span> : owe <= 0 ? 'оплачено' : usd(owe)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
        </div>
      </div>
    </div>
    {canEdit && chatOpen && <ClientChat client={client} onClose={() => setChatOpen(false)} />}
    {pricing && <PriceDialog title="Цена клиенту" description="Сколько клиент платит за эту перевозку." field="price" row={pricing}
      detail={[client.name, `загрузка ${fmtDate(pricing.departure_date)}`].join(' · ')} loadHints={async () => []} onClose={() => setPricing(null)}
      onSaved={price => {
        setShipments(r => r.map(x => (x.id === pricing.id ? { ...x, price } : x)))
        setPricing(null)
      }} />}
    {opId && <OperationPopup id={opId} onClose={() => setOpId(null)} onChanged={() => setReload(r => r + 1)} />}
    </div>
  )
}
