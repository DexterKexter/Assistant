'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Plus, Pencil, Trash2, X, Phone, MapPin, Flag, Package, Building2, Anchor, Signpost } from 'lucide-react'
import { FilterTabs, SearchInput } from '@/components/filter-bar'
import { confirmDialog } from '@/components/confirm-dialog'

interface RefItem {
  id: string
  category: string
  name: string
  name_en: string | null
  phone: string | null
  maps_url: string | null
  created_at: string
}

// Senders carry extra details; the other lists are just names.
const emptyForm = { name: '', name_en: '', phone: '', maps_url: '' }
const EXTRA = [['name_en', 'Название на английском', 160], ['phone', 'Телефон', 40], ['maps_url', 'Ссылка на Google Карты', 500]] as const
const fieldClass = 'h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-[14px] text-slate-800 placeholder:text-slate-400 focus:border-indigo-300 focus:outline-none focus:ring-1 focus:ring-indigo-500/30'

const CATEGORIES = [
  { key: 'city', label: 'Города', icon: MapPin },
  { key: 'port', label: 'Порты перевалки', icon: Anchor },
  { key: 'via', label: 'Промежуточные пункты', icon: Signpost },
  { key: 'container_type', label: 'Собственность контейнера', icon: Package },
  { key: 'station', label: 'Погранпереходы', icon: Flag },
  { key: 'cargo', label: 'Грузы', icon: Package },
  { key: 'sender', label: 'Отправители', icon: Building2 },
]

export function ReferencesModal({ onClose }: { onClose: () => void }) {
  const [items, setItems] = useState<RefItem[]>([])
  const [loading, setLoading] = useState(true)
  const [activeCategory, setActiveCategory] = useState('city')
  const [search, setSearch] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  // One form for both adding and editing: only one of them is open at a time.
  const [form, setForm] = useState(emptyForm)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const supabase = createClient()

  useEffect(() => {
    supabase.from('reference_items').select('id, category, name, name_en, phone, maps_url').order('name')
      .then(({ data }) => { setItems((data as RefItem[]) || []); setLoading(false) })
  }, [])

  const filtered = items
    .filter(i => i.category === activeCategory)
    .filter(i => !search || i.name.toLowerCase().includes(search.toLowerCase()))

  const isSender = activeCategory === 'sender'
  // Null on a bad link, so nothing is saved until it is fixed.
  const row = () => {
    const maps_url = form.maps_url.trim()
    if (!form.name.trim()) return null
    if (isSender && maps_url && !/^https?:\/\//.test(maps_url)) { setError('Ссылка на карту должна начинаться с https://'); return null }
    return { name: form.name.trim(), ...(isSender && { name_en: form.name_en.trim() || null, phone: form.phone.trim() || null, maps_url: maps_url || null }) }
  }

  const handleAdd = async () => {
    const values = row()
    if (!values) return
    setSaving(true)
    const { data, error } = await supabase.from('reference_items').insert({ category: activeCategory, ...values }).select().single()
    setSaving(false)
    if (error || !data) { setError('Не удалось сохранить.'); return }
    setItems(prev => [...prev, data as RefItem])
    setAdding(false)
  }

  const handleEdit = async (id: string) => {
    const values = row()
    if (!values) return
    setSaving(true)
    const { error } = await supabase.from('reference_items').update(values).eq('id', id)
    setSaving(false)
    if (error) { setError('Не удалось сохранить.'); return }
    setItems(prev => prev.map(i => i.id === id ? { ...i, ...values } : i))
    setEditingId(null)
  }

  // Add / edit form: a card with full-size inputs (senders get English name, phone, map link) and Save / Cancel.
  const form_ = (submit: () => void, cancel: () => void) => (
    <div className="space-y-2 rounded-2xl bg-white p-3 ring-1 ring-indigo-200">
      <input type="text" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} onKeyDown={e => { if (e.key === 'Enter') submit(); if (e.key === 'Escape') cancel() }}
        placeholder="Название" aria-label="Название" autoFocus className={fieldClass} />
      {isSender && EXTRA.map(([key, label, max]) => (
        <input key={key} type={key === 'phone' ? 'tel' : key === 'maps_url' ? 'url' : 'text'} value={form[key]} maxLength={max}
          onChange={e => { setForm({ ...form, [key]: e.target.value }); setError('') }} onKeyDown={e => e.key === 'Enter' && submit()}
          placeholder={label} aria-label={label} className={fieldClass} />
      ))}
      {error && <p className="text-[12px] text-red-600">{error}</p>}
      <div className="flex gap-2 pt-1">
        <button type="button" onClick={submit} disabled={saving || !form.name.trim()} className="inline-flex h-9 items-center rounded-lg bg-slate-900 px-4 text-[13px] font-medium text-white hover:bg-slate-800 disabled:opacity-50">{saving ? 'Сохраняю…' : 'Сохранить'}</button>
        <button type="button" onClick={cancel} className="inline-flex h-9 items-center rounded-lg border border-slate-200 bg-white px-4 text-[13px] font-medium text-slate-700 hover:bg-slate-50">Отмена</button>
      </div>
    </div>
  )

  const handleDelete = async (item: RefItem) => {
    if (!(await confirmDialog(`Удалить «${item.name}» из справочника?`))) return
    const id = item.id
    await supabase.from('reference_items').delete().eq('id', id)
    setItems(prev => prev.filter(i => i.id !== id))
  }

  const catCounts = CATEGORIES.map(c => ({ ...c, count: items.filter(i => i.category === c.key).length }))

  const Icon = CATEGORIES.find(c => c.key === activeCategory)?.icon ?? MapPin
  const pick = (key: string) => { setActiveCategory(key); setSearch(''); setAdding(false); setEditingId(null); setError('') }

  // Same glass sheet as the other windows; bottom sheet on phones. Categories are tabs on top, so the list gets the full width.
  return (
    <div data-overlay className="fixed inset-0 z-[1000] flex items-end justify-center md:items-center md:p-4" onClick={onClose}
      onKeyDown={e => { if (e.key === 'Escape') onClose() }}>
      <div className="absolute inset-0 bg-black/30 backdrop-blur-sm animate-in fade-in duration-150" />
      <div role="dialog" aria-modal="true" aria-label="Справочники" onClick={e => e.stopPropagation()}
        className="relative mx-3 mb-3 flex h-[85vh] w-full flex-col overflow-hidden rounded-[28px] border border-white/60 bg-gradient-to-br from-indigo-50/70 via-white/60 to-violet-50/70 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_12px_40px_-4px_rgba(79,70,229,0.25),0_4px_12px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_0_rgba(255,255,255,0.8)] backdrop-blur-[24px] backdrop-saturate-200 animate-in slide-in-from-bottom duration-200 md:mx-0 md:mb-0 md:max-w-[640px] md:zoom-in-95">
        <div className="flex items-start justify-between gap-3 px-5 pb-3 pt-4">
          <div>
            <p className="font-heading text-[17px] font-bold text-slate-900">Справочники</p>
            <p className="text-[12px] text-slate-500">{items.length} записей</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Закрыть" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/50 active:bg-white/80"><X className="h-4 w-4 text-slate-500" /></button>
        </div>

        <div className="space-y-2 px-5 pb-3">
          <FilterTabs label="Категория" value={activeCategory} onChange={pick} options={catCounts.map(c => ({ key: c.key, label: c.label, count: c.count }))} />
          <div className="flex gap-2">
            <SearchInput value={search} onChange={setSearch} placeholder="Поиск" className="min-w-0 flex-1" />
            <button type="button" onClick={() => { setAdding(true); setEditingId(null); setForm(emptyForm); setError('') }} aria-label="Добавить"
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-[13px] font-medium text-white hover:bg-slate-800">
              <Plus className="h-4 w-4" /><span className="hidden sm:inline">Добавить</span>
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto px-5 pb-2">
          {adding && form_(handleAdd, () => setAdding(false))}
          {loading ? (
            <div className="space-y-2">{[...Array(5)].map((_, i) => <div key={i} className="skeleton h-12 w-full rounded-xl" />)}</div>
          ) : filtered.length === 0 && !adding ? (
            <p className="py-10 text-center text-[13px] text-slate-500">{search ? 'Ничего не найдено' : 'Пока пусто'}</p>
          ) : (
            <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white ring-1 ring-slate-900/[0.04]">
              {filtered.map(item => editingId === item.id ? (
                <li key={item.id} className="p-2">{form_(() => handleEdit(item.id), () => setEditingId(null))}</li>
              ) : (
                <li key={item.id} className="group flex items-center gap-3 px-4 py-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100"><Icon className="h-4 w-4 text-slate-600" /></div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px] font-medium text-slate-900">{item.name}</p>
                    {(item.name_en || item.phone || item.maps_url) && (
                      <p className="mt-0.5 flex items-center gap-3 truncate text-[12px] text-slate-500">
                        {item.name_en && <span className="truncate">{item.name_en}</span>}
                        {item.phone && <span className="flex shrink-0 items-center gap-1"><Phone className="size-3 text-slate-400" aria-hidden="true" />{item.phone}</span>}
                        {item.maps_url && <a href={item.maps_url} target="_blank" rel="noopener noreferrer" className="flex shrink-0 items-center gap-1 text-indigo-600 hover:underline"><MapPin className="size-3" aria-hidden="true" />На карте</a>}
                      </p>
                    )}
                  </div>
                  {/* Always visible on touch screens; on desktop they appear on hover. */}
                  <div className="flex shrink-0 gap-0.5 sm:opacity-0 sm:transition-opacity sm:group-hover:opacity-100">
                    <button type="button" onClick={() => { setEditingId(item.id); setAdding(false); setError(''); setForm({ name: item.name, name_en: item.name_en || '', phone: item.phone || '', maps_url: item.maps_url || '' }) }}
                      aria-label={`Изменить ${item.name}`} className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"><Pencil className="h-3.5 w-3.5" /></button>
                    <button type="button" onClick={() => handleDelete(item)} aria-label={`Удалить ${item.name}`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}
