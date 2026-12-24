'use client'

import { confirmDialog } from '@/components/confirm-dialog'
import { NotifyButton } from '@/components/notify-button'
import { LoadingSheetButton } from '@/components/loading-sheet-button'
import { itemsTotal } from '@/lib/loading-sheet'
import { fmtDate } from '@/lib/utils'
import { ShipmentChecklist } from '@/components/shipment-checklist'
import { PhotoViewer } from '@/components/photo-viewer'
import { docFileName, docKind, docLabel, docLabels } from '@/lib/doc-label'
import { ShipmentTimeline, type PlaceField, type TimelineField } from '@/components/shipment-timeline'
import { useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import { createClient } from '@/lib/supabase/client'
import { Ship, X, Filter, Package, FileText, Wallet, User, Building2, Truck, Pencil, Check, Save, Trash2, Upload, Image, Plus, Send, MessageSquare, Lock, Weight, ClipboardList, MoreHorizontal, Anchor, MapPin, Stamp, TrendingUp, Container } from 'lucide-react'
import { getShipmentStatus, type Shipment } from '@/types/database'
import { DetailIcon } from '@/components/detail-icon'
import { useProfile } from '@/lib/useProfile'

function safeName(name: string) {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_')
}
const photoPath = (shipmentId: string, name: string) => `${shipmentId}/photos/${Date.now()}_${safeName(name)}`
import { SearchableSelect } from '@/components/searchable-select'
import { hidesCosts } from '@/lib/hidden-costs'
import { shipmentMargin } from '@/lib/shipment-margin'
import { Chip } from '@/components/chip'
import { isOurUnsigned, UNSIGNED_ERROR } from '@/lib/contract'

const ShipmentMap = dynamic(() => import('@/components/shipment-map').then(m => ({ default: m.ShipmentMap })), { ssr: false })

interface Lookups {
  clients: { id: string; name: string }[]
  carriers: { id: string; name: string }[]
  recipients: { id: string; name: string }[]
  senders: { id: string; name: string }[]
  refs: Record<string, string[]>
}

const CONTAINER_TYPES = ['Выкупной', 'Возвратный', 'Малшы', 'Sinorail'] // «Собственный» is not offered any more; old shipments keep it

export default function ShipmentDetailInline({ id, mode = 'view', onClose, initialTab }: { id: string; mode?: 'view' | 'create'; onClose: () => void; initialTab?: 'shipment' | 'auto' | 'documents' | 'finance' }) {
  const isCreateMode = mode === 'create'
  const [shipment, setShipment] = useState<Shipment | null>(isCreateMode ? ({} as Shipment) : null)
  const [tab, setTab] = useState<'shipment' | 'auto' | 'documents' | 'finance'>(initialTab ?? 'shipment')
  const [photoIdx, setPhotoIdx] = useState(0)
  const [lightbox, setLightbox] = useState(false)
  const [uploading, setUploading] = useState(false)

  // Inline date picker refs for timeline icons

  // Notify all admin/manager users about shipment changes
  const notifyShipmentChange = async (type: 'document_added' | 'photo_added' | 'shipment_comment', containerNumber: string, extraMsg?: string) => {
    if (!shipment) return
    const supabase = createClient()
    const { data: staff } = await supabase.from('profiles').select('id').in('role', type === 'document_added' ? ['admin', 'manager', 'declarant'] : ['admin', 'manager'])
    if (!staff?.length) return
    const message = type === 'photo_added'
      ? `Добавлено фото к ${containerNumber}`
      : type === 'shipment_comment'
      ? `Комментарий к ${containerNumber}: ${extraMsg?.slice(0, 60) || ''}`
      : `${extraMsg || 'Документ'} к ${containerNumber}`
    await Promise.all(
      staff
        .filter(u => u.id !== currentProfile?.id) // don't notify yourself
        .map(u =>
          supabase.from('notifications').insert({
            user_id: u.id,
            type,
            message,
            shipment_id: shipment.id,
            actor_id: currentProfile?.id,
          })
        )
    )
  }

  // Files and photos are also written by the bot, the client's link and other windows: the list is changed as it is
  // in the database now, not as this window loaded it. null = nothing was saved (the reason is shown).
  const editList = async (col: 'excel_files' | 'photos', change: (now: string[]) => string[], marks: (next: string[]) => Record<string, unknown> = () => ({})) => {
    if (!shipment) return null
    const supabase = createClient()
    const { data, error: readError } = await supabase.from('shipments').select(col).eq('id', shipment.id).single()
    const next = change((data as Record<string, string[] | null> | null)?.[col] ?? [])
    const patch = { [col]: next.length ? next : null, ...marks(next) }
    const { error } = readError ? { error: readError } : await supabase.from('shipments').update(patch).eq('id', shipment.id)
    if (error) { alert(`Не удалось сохранить: ${error.message}`); return null }
    setShipment(s => s && { ...s, ...patch })
    return next
  }
  const addPhotos = async (picked: FileList | null) => {
    const files = Array.from(picked ?? [])
    if (!files.length || !shipment) return
    setUploading(true)
    const supabase = createClient()
    const urls: string[] = []
    for (const file of files) {
      const path = photoPath(shipment.id, file.name)
      const { error } = await supabase.storage.from('shipment-docs').upload(path, file)
      if (!error) urls.push(supabase.storage.from('shipment-docs').getPublicUrl(path).data.publicUrl)
    }
    const now = urls.length ? await editList('photos', l => [...l, ...urls]) : null
    setUploading(false)
    if (urls.length < files.length) alert(`Не загрузилось фото: ${files.length - urls.length} из ${files.length}`)
    if (!now) return
    setPhotoIdx(now.length - 1)
    notifyShipmentChange('photo_added', shipment.container_number || shipment.id)
  }
  // What happened to the paper just attached or sent: went to the carrier or not and why, who Telegram did not reach.
  const [docNotes, setDocNotes] = useState<string[]>([])

  const handleInlineDate = async (field: TimelineField, value: string) => {
    if (!shipment || !value || isCreateMode) return
    const supabase = createClient()
    const update: Record<string, unknown> = { [field]: value }
    if (field === 'delivery_date' && value) update.is_completed = true
    const { error } = await supabase.from('shipments').update(update).eq('id', shipment.id)
    if (error) { alert(`Дата не сохранилась: ${error.message}`); return }
    setShipment({ ...shipment, ...update } as Shipment)
  }

  const handlePlace = async (field: PlaceField, value: string | null) => {
    if (!shipment || isCreateMode) return
    const { error } = await createClient().from('shipments').update({ [field]: value }).eq('id', shipment.id)
    if (error) { alert(`Не сохранилось: ${error.message}`); return }
    setShipment({ ...shipment, [field]: value } as Shipment)
  }

  const loadLookups = async () => {
    if (lookups) return lookups
    const supabase = createClient()
    const [{ data: cl }, { data: ca }, { data: re }, { data: se }, { data: refData }] = await Promise.all([
      supabase.from('clients').select('id, name').order('name'),
      supabase.from('carriers').select('id, name').order('name'),
      supabase.from('recipients').select('id, name').order('name'),
      supabase.from('senders').select('id, name').order('name'),
      supabase.from('reference_items').select('category, name').order('name'),
    ])
    const refs: Record<string, string[]> = {}
    ;(refData || []).forEach((r: { category: string; name: string }) => {
      if (!refs[r.category]) refs[r.category] = []
      refs[r.category].push(r.name)
    })
    const loaded: Lookups = { clients: cl || [], carriers: ca || [], recipients: re || [], senders: se || [], refs }
    setLookups(loaded)
    return loaded
  }

  const startInlineEdit = async (field: string) => {
    if (!shipment || editing || isCreateMode) return
    await loadLookups()
    const current = (shipment as unknown as Record<string, unknown>)[field]
    // Net is stored in tonnes but typed in kg.
    setInlineValue(current == null ? '' : String(field === 'weight_tons' ? Math.round(Number(current) * 1000) : current))
    setInlineField(field)
  }

  const cancelInline = () => {
    setInlineField(null)
    setInlineValue('')
  }

  const saveInline = async (overrideValue?: string) => {
    if (!shipment || !inlineField) return
    const value = overrideValue !== undefined ? overrideValue : inlineValue
    const field = inlineField

    const numFields = ['container_size', 'delivery_cost', 'price', 'invoice_amount', 'client_payment', 'customs_cost', 'weight_tons', 'additional_cost', 'truck_cost', 'gross_kg', 'tare_kg']
    const dateFields = ['departure_date', 'export_date', 'via_date', 'arrival_date', 'delivery_date', 'truck_date', 'release_date']
    const fkFields = ['client_id', 'carrier_id', 'recipient_id', 'sender_id', 'truck_carrier_id']

    let parsed: unknown = value
    if (numFields.includes(field)) parsed = value === '' ? null : Number(value)
    else if (dateFields.includes(field)) parsed = value === '' ? null : value
    else if (fkFields.includes(field)) parsed = value === '' ? null : value
    else if (value === '') parsed = null
    if (field === 'weight_tons' && parsed != null) parsed = (parsed as number) / 1000

    const update: Record<string, unknown> = { [field]: parsed }
    if (field === 'delivery_date' && parsed) update.is_completed = true

    const supabase = createClient()
    const { error } = await supabase.from('shipments').update(update).eq('id', shipment.id)
    if (error) {
      alert(`Не удалось сохранить: ${error.message}`)
      return
    }

    const { data } = await supabase
      .from('shipments')
      .select('*, recipient:recipients(name), client:clients(name, is_russia), sender:senders(name), carrier:carriers(name), manager:profiles!manager_id(full_name)')
      .eq('id', shipment.id)
      .single()
    if (data) setShipment(data as unknown as Shipment)

    setInlineField(null)
    setInlineValue('')
  }
  const [fileDocName, setFileDocName] = useState('')
  const [showFileUpload, setShowFileUpload] = useState(false)
  const [previewPdf, setPreviewPdf] = useState<{ url: string; name: string } | null>(null)

  // Comments
  const [comments, setComments] = useState<any[]>([])
  const [commentText, setCommentText] = useState('')

  // Edit mode
  const { hasRole, profile: currentProfile } = useProfile()
  const canEdit = hasRole('admin', 'manager')
  const seesFinance = !!currentProfile && !hasRole('declarant', 'auto')
  const seesCosts = !!currentProfile && !hidesCosts(currentProfile.role) // customs and truck costs
  const priceOnly = currentProfile?.role === 'accountant' // the accountant takes payments: of the money only what the client is charged
  const canUploadDocs = hasRole('admin', 'manager', 'accountant', 'declarant', 'auto')
  const [editing, setEditing] = useState(isCreateMode)
  const [draft, setDraft] = useState<Record<string, unknown>>(isCreateMode ? { container_size: '40', container_type: 'Выкупной', is_completed: false } : {})
  const [saving, setSaving] = useState(false)
  const [lookups, setLookups] = useState<Lookups | null>(null)
  // truck_carrier_id has no foreign key (see the migration), so its name is fetched on its own.
  const [truckCarrierRow, setTruckCarrierRow] = useState<{ id: string; name: string } | null>(null)
  const truckCarrierId = shipment?.truck_carrier_id
  useEffect(() => {
    if (truckCarrierId) createClient().from('carriers').select('id, name').eq('id', truckCarrierId).single().then(({ data }) => setTruckCarrierRow(data))
  }, [truckCarrierId])
  const truckCarrier = truckCarrierRow?.id === truckCarrierId ? truckCarrierRow?.name : ''
  const [showDelete, setShowDelete] = useState(false)
  const [deleteConfirm, setDeleteConfirm] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [inlineField, setInlineField] = useState<string | null>(null)
  const [showPacking, setShowPacking] = useState(false)
  const [actionsOpen, setActionsOpen] = useState(false)
  const [inlineValue, setInlineValue] = useState('')

  const supabase = createClient()

  // Admins and managers who can be responsible for a shipment
  const [staff, setStaff] = useState<{ id: string; full_name: string | null }[]>([])
  useEffect(() => {
    if (!canEdit || isCreateMode) return
    supabase.from('profiles').select('id, full_name').in('role', ['admin', 'manager']).order('full_name')
      .then(({ data }) => setStaff(data || []))
  }, [canEdit, isCreateMode])

  const setManager = async (managerId: string) => {
    if (!shipment) return
    const manager_id = managerId || null
    const { error } = await supabase.from('shipments').update({ manager_id }).eq('id', shipment.id)
    if (error) { alert(`Не удалось сохранить: ${error.message}`); return }
    setShipment({ ...shipment, manager_id, manager: { full_name: staff.find(p => p.id === managerId)?.full_name ?? null } })
  }

  // Date of the cargo request this shipment was made from (if any): first step of the timeline.
  const [requestDate, setRequestDate] = useState<string | null>(null)
  const [requestNo, setRequestNo] = useState<number | null>(null)
  useEffect(() => {
    if (isCreateMode) return
    supabase.from('cargo_requests').select('created_at, request_number').eq('shipment_id', id).order('created_at').limit(1).maybeSingle()
      .then(({ data }) => { setRequestDate(data ? new Date(data.created_at).toLocaleDateString('sv-SE') : null); setRequestNo(data?.request_number ?? null) })
  }, [id, isCreateMode])

  // Customs not typed in: the «Растаможка» grid price for this card and net weight (computed in the database).
  const [customsEst, setCustomsEst] = useState<number | null>(null)
  const estKey = shipment ? `${shipment.customs_cost}|${shipment.weight_tons}|${shipment.container_size}|${shipment.container_type}|${shipment.client_id}` : ''
  useEffect(() => {
    if (isCreateMode || !estKey) return
    supabase.rpc('customs_estimates', { ids: [id] })
      .then(({ data }) => setCustomsEst((data as { amount: number }[] | null)?.[0]?.amount ?? null))
  }, [id, isCreateMode, estKey])

  // Fetch existing shipment (edit mode)
  useEffect(() => {
    if (isCreateMode) return
    supabase
      .from('shipments')
      .select('*, recipient:recipients(name), client:clients(name, is_russia), sender:senders(name), carrier:carriers(name), manager:profiles!manager_id(full_name)')
      .eq('id', id)
      .single()
      .then(({ data }) => setShipment(data as unknown as Shipment))

    // Fetch comments
    supabase.from('shipment_comments').select('*, author:profiles(id, full_name)')
      .eq('shipment_id', id).order('created_at', { ascending: true })
      .then(({ data }) => setComments(data || []))
  }, [id])

  // Fetch lookups on create mode mount
  useEffect(() => {
    if (isCreateMode && !lookups) {
      Promise.all([
        supabase.from('clients').select('id, name').order('name'),
        supabase.from('carriers').select('id, name').order('name'),
        supabase.from('recipients').select('id, name').order('name'),
        supabase.from('senders').select('id, name').order('name'),
        supabase.from('reference_items').select('category, name').order('name'),
      ]).then(([{ data: cl }, { data: ca }, { data: re }, { data: se }, { data: refData }]) => {
        const refs: Record<string, string[]> = {}
        ;(refData || []).forEach((r: { category: string; name: string }) => {
          if (!refs[r.category]) refs[r.category] = []
          refs[r.category].push(r.name)
        })
        setLookups({ clients: cl || [], carriers: ca || [], recipients: re || [], senders: se || [], refs })
      })
    }
  }, [isCreateMode])

  const setField = (field: string, value: unknown) => setDraft(prev => ({ ...prev, [field]: value }))

  const enterEditMode = async () => {
    if (!shipment) return
    // Copy editable fields to draft
    setDraft({
      container_number: shipment.container_number || '',
      container_size: shipment.container_size || '',
      container_type: shipment.container_type || '',
      for_sale: shipment.for_sale ? 'true' : '',
      cargo_description: shipment.cargo_description || '',
      client_id: shipment.client_id || '',
      recipient_id: shipment.recipient_id || '',
      sender_name: shipment.sender_name || '',
      carrier_id: shipment.carrier_id || '',
      origin: shipment.origin || '',
      port: shipment.port || '',
      via: shipment.via || '',
      destination_station: shipment.destination_station || '',
      destination_city: shipment.destination_city || '',
      departure_date: shipment.departure_date || '',
      export_date: shipment.export_date || '',
      via_date: shipment.via_date || '',
      arrival_date: shipment.arrival_date || '',
      delivery_date: shipment.delivery_date || '',
      delivery_cost: shipment.delivery_cost ?? '',
      price: shipment.price ?? '',
      invoice_amount: shipment.invoice_amount ?? '',
      client_payment: shipment.client_payment ?? '',
      customs_cost: shipment.customs_cost ?? '',
      weight_tons: shipment.weight_tons != null ? Math.round(Number(shipment.weight_tons) * 1000) : '',
      seal_number: shipment.seal_number || '',
      weighbridge_ticket: shipment.weighbridge_ticket || '',
      gross_kg: shipment.gross_kg ?? '',
      additional_cost: shipment.additional_cost ?? '',
      truck_cost: shipment.truck_cost ?? '',
      truck_date: shipment.truck_date || '',
      release_date: shipment.release_date || '',
      truck_number: shipment.truck_number || '',
      truck_driver: shipment.truck_driver || '',
      truck_carrier_id: shipment.truck_carrier_id || '',
      notes: shipment.notes || '',
      is_completed: shipment.is_completed || false,
    })
    setEditing(true)

    // Fetch lookups if not loaded
    if (!lookups) {
      const [{ data: cl }, { data: ca }, { data: re }, { data: se }, { data: refData }] = await Promise.all([
        supabase.from('clients').select('id, name').order('name'),
        supabase.from('carriers').select('id, name').order('name'),
        supabase.from('recipients').select('id, name').order('name'),
        supabase.from('senders').select('id, name').order('name'),
        supabase.from('reference_items').select('category, name').order('name'),
      ])
      const refs: Record<string, string[]> = {}
      ;(refData || []).forEach((r: { category: string; name: string }) => {
        if (!refs[r.category]) refs[r.category] = []
        refs[r.category].push(r.name)
      })
      setLookups({
        clients: cl || [],
        carriers: ca || [],
        recipients: re || [],
        senders: se || [],
        refs,
      })
    }
  }

  const cancelEdit = () => {
    if (isCreateMode) { onClose(); return }
    setEditing(false)
    setDraft({})
  }

  const handleSave = async () => {
    setSaving(true)

    const numFields = ['container_size', 'delivery_cost', 'price', 'invoice_amount', 'client_payment', 'customs_cost', 'weight_tons', 'additional_cost', 'truck_cost', 'gross_kg', 'tare_kg']
    const dateFields = ['departure_date', 'export_date', 'via_date', 'arrival_date', 'delivery_date', 'truck_date', 'release_date']

    // Build clean payload
    const payload: Record<string, unknown> = {}
    for (const [key, val] of Object.entries(draft)) {
      let newVal: unknown = val
      if (numFields.includes(key)) {
        newVal = val === '' || val === null ? null : Number(val)
        if (key === 'weight_tons' && newVal != null) newVal = (newVal as number) / 1000
      }
      if (dateFields.includes(key)) {
        newVal = val === '' ? null : val
      }
      if (key === 'is_completed') {
        newVal = !!val
      }
      if (key === 'for_sale') newVal = val === 'true'
      if (key === 'client_id' || key === 'carrier_id' || key === 'truck_carrier_id' || key === 'recipient_id' || key === 'sender_id') {
        newVal = val === '' ? null : val
      }

      if (isCreateMode) {
        // Include all non-empty fields for insert
        if (newVal !== '' && newVal !== null) payload[key] = newVal
      } else {
        // Only changed fields for update
        const orig = (shipment as unknown as Record<string, unknown>)[key]
        const origNorm = orig === null || orig === undefined ? (numFields.includes(key) || dateFields.includes(key) ? null : '') : orig
        if (newVal !== origNorm) payload[key] = newVal
      }
    }

    if (isCreateMode) {
      const { data, error } = await supabase.from('shipments').insert(payload).select('id').single()
      if (error) {
        console.error('Create error:', error)
        setSaving(false)
        return
      }
      // Close and reload page
      setSaving(false)
      onClose()
      window.location.reload()
      return
    }

    if (Object.keys(payload).length > 0 && shipment) {
      const { error } = await supabase.from('shipments').update(payload).eq('id', shipment.id)
      if (error) {
        console.error('Save error:', error)
        setSaving(false)
        return
      }
    }

    // Re-fetch with joins
    const { data } = await supabase
      .from('shipments')
      .select('*, recipient:recipients(name), client:clients(name, is_russia), sender:senders(name), carrier:carriers(name), manager:profiles!manager_id(full_name)')
      .eq('id', id)
      .single()
    if (data) setShipment(data as unknown as Shipment)

    setEditing(false)
    setDraft({})
    setSaving(false)
  }

  const handleDelete = async () => {
    if (!shipment || deleteConfirm !== shipment.container_number) return
    setDeleting(true)
    const { error } = await supabase.from('shipments').delete().eq('id', shipment.id)
    if (error) {
      console.error('Delete error:', error)
      alert(`Не удалось удалить: ${error.message}`)
      setDeleting(false)
      return
    }
    setDeleting(false)
    onClose()
    window.location.reload()
  }

  if (!shipment) return (
    <div className="flex items-center justify-center h-full">
      <div className="w-8 h-8 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
    </div>
  )

  const client = shipment.client as unknown as { name: string; is_russia: boolean } | null
  const isRussia = client?.is_russia || false
  const status = getShipmentStatus(shipment, isRussia)
  const recipient = shipment.recipient as unknown as { name: string } | null
  const carrier = shipment.carrier as unknown as { name: string } | null

  // Shared input styles
  const inputCls = 'w-full text-[13px] border border-slate-200 rounded-md px-2 py-1.5 text-slate-800 bg-white focus:outline-none focus:ring-1 focus:ring-indigo-400 focus:border-indigo-400 transition-all'

  // EditField: renders DetailIcon in view, input in edit (or inline edit on empty click)
  function EditField({ icon, label, field, type = 'text', options, refCategory, displayValue, bold }: {
    icon: React.ReactNode; label: string; field: string;
    type?: 'text' | 'number' | 'date' | 'select' | 'ref';
    options?: { value: string; label: string }[];
    refCategory?: string;
    displayValue?: string; bold?: boolean
  }) {
    const isInline = inlineField === field
    const showInput = editing || isInline

    if (!showInput) {
      const val = displayValue ?? String((shipment as unknown as Record<string, unknown>)[field] || '—')
      const isEmpty = val === '—' || val === ''
      if (canEdit && isEmpty && !isCreateMode) {
        return (
          <button
            type="button"
            onClick={() => startInlineEdit(field)}
            className="flex items-center gap-2 w-full text-left rounded-lg p-1 -m-1 hover:bg-indigo-50/50 transition-colors group"
          >
            <div className="w-6 h-6 rounded-md bg-slate-50 group-hover:bg-indigo-100 text-slate-400 group-hover:text-indigo-500 flex items-center justify-center shrink-0 transition-colors">{icon}</div>
            <div className="min-w-0">
              <p className="text-[10px] text-slate-400 leading-tight">{label}</p>
              <p className="text-[12.5px] text-indigo-500 group-hover:text-indigo-600 mt-0.5 leading-tight font-medium">+ добавить</p>
            </div>
          </button>
        )
      }
      return <DetailIcon icon={icon} label={label} value={val} bold={bold} />
    }

    const raw = isInline ? inlineValue : (draft[field] ?? '')
    const refOptions = refCategory && lookups?.refs[refCategory]
      ? lookups.refs[refCategory].map(n => ({ value: n, label: n }))
      : []
    const handleChange = (v: string) => {
      if (isInline) setInlineValue(v)
      else setField(field, v)
    }
    return (
      <div className="flex items-center gap-2">
        <div className="w-6 h-6 rounded-md bg-slate-50 flex items-center justify-center text-slate-400 shrink-0">{icon}</div>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] text-slate-400 font-medium mb-0.5 leading-tight">{label}</p>
          {type === 'select' && options ? (
            <SearchableSelect
              options={options}
              value={String(raw)}
              onChange={v => { handleChange(v); if (isInline) saveInline(v) }}
              placeholder="— Не выбрано —"
              autoFocus={isInline}
            />
          ) : type === 'ref' && refCategory ? (
            <SearchableSelect
              // Not in Справочники yet: added there right away, then selected.
              onCreate={async (name: string) => {
                const { error } = await createClient().from('reference_items').insert({ category: refCategory, name })
                if (error) { alert(`Не удалось добавить в справочник: ${error.message}`); return }
                setLookups(l => l && { ...l, refs: { ...l.refs, [refCategory]: [...(l.refs[refCategory] || []), name].sort((x, y) => x.localeCompare(y, 'ru')) } })
              }}
              options={refOptions}
              value={String(raw)}
              onChange={v => { handleChange(v); if (isInline) saveInline(v) }}
              placeholder="— Выберите —"
              autoFocus={isInline}
            />
          ) : (
            <input
              type={type === 'number' ? 'number' : type === 'date' ? 'date' : 'text'}
              className={inputCls}
              value={String(raw)}
              autoFocus={isInline}
              onChange={e => handleChange(e.target.value)}
              onBlur={() => { if (isInline) saveInline() }}
              onKeyDown={e => {
                if (!isInline) return
                if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLInputElement).blur() }
                if (e.key === 'Escape') { cancelInline() }
              }}
            />
          )}
        </div>
      </div>
    )
  }

  // menu=false: compact header buttons (desktop). menu=true: full-width rows with labels (phone «⋯» menu).
  const headerActions = (menu: boolean) => {
    const cls = menu
      ? 'flex h-11 w-full items-center gap-2.5 rounded-xl px-3 text-left text-[14px] font-medium text-slate-700 hover:bg-slate-50 active:bg-slate-100 disabled:opacity-60'
      : 'size-8 bg-white/50 hover:bg-white/80 text-slate-700 rounded-xl transition-colors flex items-center justify-center shrink-0 disabled:opacity-60'
    const label = menu ? '' : 'sr-only'
    const icon = menu ? 'w-4 h-4 text-slate-500' : 'w-4 h-4'
    return (
      <>
        <LoadingSheetButton shipmentId={id} className={cls} showLabel={menu} />
        {shipment?.client_id && <NotifyButton shipmentId={id} shipment={shipment} className={cls} showLabel={menu} />}
        <label title="Ответственный" className={`relative cursor-pointer ${cls}`}>
          <User className={icon} />
          <span className={label}>{shipment?.manager?.full_name || 'Ответственный'}</span>
          <select aria-label="Ответственный" value={shipment?.manager_id || ''} onChange={e => { setManager(e.target.value); setActionsOpen(false) }}
            className="absolute inset-0 opacity-0 cursor-pointer">
            <option value="">— Не назначен —</option>
            {staff.map(p => <option key={p.id} value={p.id}>{p.full_name || '—'}</option>)}
          </select>
        </label>
        <button onClick={() => { setActionsOpen(false); enterEditMode() }} title="Редактировать" className={cls}>
          <Pencil className={icon} />
          <span className={label}>Редактировать</span>
        </button>
      </>
    )
  }

  return (
    <div className="space-y-3 md:flex md:h-full md:flex-col md:space-y-0 md:gap-3 md:[&>*]:shrink-0">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
          <button onClick={onClose} className="w-8 h-8 rounded-xl bg-white/50 active:bg-white/80 flex items-center justify-center transition-colors shrink-0">
            <X className="w-4 h-4 text-slate-500" />
          </button>
          <h1 className="text-[16px] sm:text-[18px] font-bold text-slate-900 font-mono whitespace-nowrap">{isCreateMode ? 'Новая перевозка' : shipment.container_number}</h1>
          {!isCreateMode && (
            // White on the glass header, where a gray chip would fade.
            <Chip tone={status.tone} className="bg-white">{status.label}</Chip>
          )}
          {!isCreateMode && requestNo != null && <Chip className="bg-white" title="Перевозка создана из заявки">Заявка №{requestNo.toString().padStart(4, '0')}</Chip>}
        </div>
        {/* Header actions: buttons on desktop; on phones they go into one «⋯» menu with full labels. */}
        {canEdit && !editing && !isCreateMode && (
          <>
            <div className="hidden sm:flex items-center gap-2">{headerActions(false)}</div>
            <div className="relative sm:hidden">
              <button type="button" onClick={() => setActionsOpen(o => !o)} aria-label="Действия" aria-expanded={actionsOpen}
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/60 text-slate-700 active:bg-white/90"><MoreHorizontal className="h-5 w-5" /></button>
              {actionsOpen && (
                <>
                  <div className="fixed inset-0 z-[1290]" onClick={() => setActionsOpen(false)} />
                  <div className="absolute right-0 top-full z-[1291] mt-2 w-60 rounded-2xl bg-white p-1.5 shadow-[0_12px_40px_-4px_rgba(15,23,42,0.25)] ring-1 ring-slate-900/[0.06]">
                    {headerActions(true)}
                  </div>
                </>
              )}
            </div>
          </>
        )}
        {canEdit && !editing && isCreateMode && (
          <button onClick={enterEditMode} className="px-3 py-1.5 bg-white/50 active:bg-white/80 text-slate-700 rounded-xl text-[12px] font-medium transition-colors flex items-center gap-1.5 shrink-0 disabled:opacity-60"><Pencil className="w-3 h-3" /><span>Редактировать</span></button>
        )}
        {editing && (
          <div className="flex items-center gap-2">
            {!isCreateMode && (
              <button onClick={() => setShowDelete(true)} className="px-3 py-1.5 bg-white border border-red-200 text-red-500 rounded-lg text-[12px] font-medium hover:bg-red-50 transition-colors flex items-center gap-1.5">
                <Trash2 className="w-3 h-3" />
                Удалить
              </button>
            )}
            <button onClick={cancelEdit} className="px-3 py-1.5 bg-white border border-slate-200 text-slate-500 rounded-lg text-[12px] font-medium hover:bg-slate-50 transition-colors">
              Отмена
            </button>
            <button onClick={handleSave} disabled={saving} className="px-3 py-1.5 bg-slate-900 text-white rounded-lg text-[12px] font-medium hover:bg-slate-800 transition-colors flex items-center gap-1.5 disabled:opacity-50">
              <Save className="w-3 h-3" />
              {saving ? 'Сохранение...' : 'Сохранить'}
            </button>
          </div>
        )}
      </div>

      {/* Tabs */}
      <div className="flex gap-6 border-b border-slate-200/60">
        {([
          { key: 'shipment' as const, label: 'Перевозка', Icon: Package },
          ...(isCreateMode || hasRole('declarant') ? [] : [{ key: 'auto' as const, label: 'Авто', Icon: Truck }]),
          { key: 'documents' as const, label: 'Документы', Icon: FileText },
          ...(seesFinance ? [{ key: 'finance' as const, label: 'Финансы', Icon: Wallet }] : []),
        ]).map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`flex items-center gap-1.5 pb-2 text-[13px] font-medium border-b-2 -mb-px transition-all ${tab === t.key ? 'border-slate-900 text-slate-900' : 'border-transparent text-slate-400 hover:text-slate-600'}`}>
            <t.Icon className="w-3.5 h-3.5" strokeWidth={tab === t.key ? 2.2 : 1.6} />
            {t.label}
          </button>
        ))}
      </div>

      {/* === SHIPMENT TAB === */}
      {tab === 'shipment' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="bg-white rounded-2xl ring-1 ring-slate-900/[0.04] shadow-[0_1px_3px_0_rgba(15,23,42,0.03),0_4px_16px_-4px_rgba(15,23,42,0.06)] px-4 py-3">
            <p className="text-[12px] text-slate-500 uppercase tracking-wider mb-2">Контейнер</p>
            <div className="grid grid-cols-2 gap-x-4 gap-y-2">
              <EditField icon={<Ship className="w-3.5 h-3.5" />} label="Номер" field="container_number" bold />
              <EditField icon={<Package className="w-3.5 h-3.5" />} label="Размер" field="container_size" type="select"
                options={[{ value: '20', label: '20ft' }, { value: '40', label: '40ft' }]}
                displayValue={shipment.container_size ? `${shipment.container_size}ft` : '—'} />
              <EditField icon={<FileText className="w-3.5 h-3.5" />} label="Тип" field="container_type" type="select"
                options={[...new Set([...CONTAINER_TYPES, ...(shipment.container_type ? [shipment.container_type] : [])])].map(t => ({ value: t, label: t }))} />
              {/* Bought to sell on later, whatever the type: the carrier sees it as SOC. */}
              <EditField icon={<FileText className="w-3.5 h-3.5" />} label="На продажу" field="for_sale" type="select"
                options={[{ value: '', label: 'Нет' }, { value: 'true', label: 'Да · SOC' }]} displayValue={shipment.for_sale ? 'Да · SOC' : 'Нет'} />
              <EditField icon={<Package className="w-3.5 h-3.5" />} label="Груз" field="cargo_description" type="ref" refCategory="cargo" />
              {/* Latest status from the carrier's Telegram group (set by the bot), read-only. */}
              {!editing && shipment.tracking_status && (
                <div className="col-span-2">
                  <DetailIcon icon={<MapPin className="w-3.5 h-3.5" />} label="Слежение" value={`${shipment.tracking_status}${shipment.tracking_at ? ` (обновлено ${fmtDate(shipment.tracking_at.slice(0, 10))})` : ''}`} />
                </div>
              )}
            </div>
          </div>
          <div className="bg-white rounded-2xl ring-1 ring-slate-900/[0.04] shadow-[0_1px_3px_0_rgba(15,23,42,0.03),0_4px_16px_-4px_rgba(15,23,42,0.06)] px-4 py-3">
            <p className="text-[12px] text-slate-500 uppercase tracking-wider mb-2">Участники</p>
            <div className="grid grid-cols-2 gap-x-4 gap-y-2">
              {!editing && shipment.client_id ? (
                <a href={`/dashboard/clients/${shipment.client_id}`} onClick={e => { e.stopPropagation(); onClose() }} className="hover:bg-indigo-50/50 rounded-lg transition-colors -m-1 p-1">
                  <DetailIcon icon={<User className="w-3.5 h-3.5" />} label="Клиент" value={`${client?.name || '—'}${client?.is_russia ? ' 🇷🇺' : ''}`} />
                </a>
              ) : (
                <EditField icon={<User className="w-3.5 h-3.5" />} label="Клиент" field="client_id" type="select"
                  options={lookups?.clients.map(c => ({ value: c.id, label: c.name })) || []}
                  displayValue={`${client?.name || '—'}${client?.is_russia ? ' 🇷🇺' : ''}`} />
              )}
              <EditField icon={<Building2 className="w-3.5 h-3.5" />} label="Получатель" field="recipient_id" type="select"
                options={lookups?.recipients.map(r => ({ value: r.id, label: r.name })) || []}
                displayValue={recipient?.name || '—'} />
              <EditField icon={<User className="w-3.5 h-3.5" />} label="Отправитель" field="sender_name" type="ref" refCategory="sender" />
              {!editing && shipment.carrier_id ? (
                <a href={`/dashboard/carriers/${shipment.carrier_id}`} onClick={e => { e.stopPropagation(); onClose() }} className="hover:bg-amber-50/50 rounded-lg transition-colors -m-1 p-1">
                  <DetailIcon icon={<Truck className="w-3.5 h-3.5" />} label="Перевозчик" value={carrier?.name || '—'} />
                </a>
              ) : (
                <EditField icon={<Truck className="w-3.5 h-3.5" />} label="Перевозчик" field="carrier_id" type="select"
                  options={lookups?.carriers.map(c => ({ value: c.id, label: c.name })) || []}
                  displayValue={carrier?.name || '—'} />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Route — view mode: timeline, edit mode: simple grid */}
      {tab === 'shipment' && !editing && (
        <ShipmentTimeline shipment={shipment} requestDate={requestDate} canEdit={!!canEdit} onDate={handleInlineDate} onPlace={handlePlace} />
      )}
      {tab === 'shipment' && !editing && !isCreateMode && (
        <ShipmentChecklist shipment={shipment} toRussia={!!client?.is_russia} canEdit={!!canEdit} onChange={patch => setShipment({ ...shipment, ...patch } as Shipment)} />
      )}

      {tab === 'shipment' && editing && (
        <div className="bg-white rounded-2xl ring-1 ring-slate-900/[0.04] shadow-[0_1px_3px_0_rgba(15,23,42,0.03),0_4px_16px_-4px_rgba(15,23,42,0.06)] px-5 py-4">
          <p className="text-[12px] text-slate-500 uppercase tracking-wider mb-3">Маршрут</p>
          {/* Route points in order, each with its arrival date underneath. */}
          <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-5">
            <EditField icon={<Ship className="w-3.5 h-3.5" />} label="Откуда" field="origin" type="ref" refCategory="city" />
            <EditField icon={<Anchor className="w-3.5 h-3.5" />} label="Порт перевалки" field="port" type="ref" refCategory="port" />
            <EditField icon={<MapPin className="w-3.5 h-3.5" />} label="Промежуточный пункт" field="via" type="ref" refCategory="via" />
            <EditField icon={<Filter className="w-3.5 h-3.5" />} label="Погранпереход КЗ" field="destination_station" type="ref" refCategory="station" />
            <EditField icon={<Ship className="w-3.5 h-3.5" />} label="Город назначения" field="destination_city" type="ref" refCategory="city" />
            <EditField icon={<Ship className="w-3.5 h-3.5" />} label="Дата отправки" field="departure_date" type="date" />
            <EditField icon={<Anchor className="w-3.5 h-3.5" />} label="Дата в порту" field="export_date" type="date" />
            <EditField icon={<MapPin className="w-3.5 h-3.5" />} label="Дата в пункте" field="via_date" type="date" />
            <EditField icon={<Filter className="w-3.5 h-3.5" />} label="Дата на границе" field="arrival_date" type="date" />
            <EditField icon={<Check className="w-3.5 h-3.5" />} label="Дата доставки" field="delivery_date" type="date" />
          </div>
        </div>
      )}

      {/* === AUTO TAB === the truck leg from the KZ border / customs to the client. */}
      {tab === 'auto' && !isCreateMode && (
        <div className="bg-white rounded-2xl ring-1 ring-slate-900/[0.04] shadow-[0_1px_3px_0_rgba(15,23,42,0.03),0_4px_16px_-4px_rgba(15,23,42,0.06)] md:!shrink md:flex-1 px-5 py-4">
          <p className="text-[12px] text-slate-500 uppercase tracking-wider mb-3">Авто до клиента</p>
          <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
            <EditField icon={<Truck className="w-3.5 h-3.5" />} label="Номер машины" field="truck_number" />
            <EditField icon={<User className="w-3.5 h-3.5" />} label="Водитель, телефон" field="truck_driver" />
            <EditField icon={<Building2 className="w-3.5 h-3.5" />} label="Авто-перевозчик" field="truck_carrier_id" type="select"
              options={lookups?.carriers.map(c => ({ value: c.id, label: c.name })) || []}
              displayValue={truckCarrier || '—'} />
            {hasRole('admin', 'declarant') ? <EditField icon={<Check className="w-3.5 h-3.5" />} label="Выпуск с таможни" field="release_date" type="date" displayValue={fmtDate(shipment.release_date)} /> : <DetailIcon icon={<Check className="w-3.5 h-3.5" />} label="Выпуск с таможни" value={fmtDate(shipment.release_date) || '—'} />}
            <EditField icon={<Truck className="w-3.5 h-3.5" />} label="Авто отправлено" field="truck_date" type="date" displayValue={fmtDate(shipment.truck_date)} />
            <EditField icon={<Check className="w-3.5 h-3.5" />} label="Доставлен клиенту" field="delivery_date" type="date" displayValue={fmtDate(shipment.delivery_date)} />
            {seesCosts && <EditField icon={<Wallet className="w-3.5 h-3.5" />} label="Стоимость авто, $" field="truck_cost" type="number" displayValue={shipment.truck_cost == null ? '—' : `$${shipment.truck_cost.toLocaleString('ru-RU')}`} />}
          </div>
        </div>
      )}

      {/* Map — hide in edit mode */}
      {tab === 'shipment' && !editing && (
        // The map draws its own white rounded frame; the wrapper only sizes it (desktop: down to the bottom of the modal).
        <div className="h-[220px] md:h-auto md:min-h-[220px] md:!shrink md:flex-1 rounded-2xl overflow-hidden shadow-[0_1px_3px_0_rgba(15,23,42,0.03),0_4px_16px_-4px_rgba(15,23,42,0.06)]">
          <ShipmentMap
            origin={shipment.origin}
            port={shipment.port}
            via={shipment.via}
            border={shipment.destination_station}
            destination={shipment.destination_city}
            departureDate={shipment.departure_date}
            arrivalDate={shipment.arrival_date}
            deliveryDate={shipment.delivery_date}
          />
        </div>
      )}

      {/* Notes + completed — edit mode only */}
      {tab === 'shipment' && editing && (
        <div className="bg-white rounded-2xl ring-1 ring-slate-900/[0.04] shadow-[0_1px_3px_0_rgba(15,23,42,0.03),0_4px_16px_-4px_rgba(15,23,42,0.06)] px-5 py-4">
          <p className="text-[12px] text-slate-500 uppercase tracking-wider mb-3">Дополнительно</p>
          <div className="space-y-3">
            <div>
              <p className="text-[12px] text-slate-500 mb-1">Заметки</p>
              <textarea className={inputCls + ' min-h-[60px] resize-y'} value={String(draft.notes || '')} onChange={e => setField('notes', e.target.value)} placeholder="Заметки..." />
            </div>
          </div>
        </div>
      )}

      {/* === FINANCE TAB === */}
      {tab === 'finance' && !editing && (() => {
        // Same tiles as «Документы»: always all of them, empty ones invite to fill; customs falls back to the grid.
        const customs = shipment.customs_cost ?? customsEst
        const m = shipmentMargin({ ...shipment, truck_cost: shipment.truck_cost ?? null, customs_cost: customs })
        const usd = (n: number | null | undefined) => n == null ? null : `${n < 0 ? '−' : ''}$${Math.abs(Math.round(n)).toLocaleString('ru-RU')}`
        const tiles: { field?: string; label: string; Icon: typeof Ship; value: string | null; hint?: string }[] = [
          { field: 'delivery_cost', label: 'Перевозка', Icon: Ship, value: usd(shipment.delivery_cost) },
          ...(seesCosts ? [{ field: 'customs_cost', label: 'Растаможка', Icon: Stamp, value: usd(customs), hint: shipment.customs_cost != null ? undefined : customsEst != null ? 'по сетке' : 'нет строки в сетке' },
          { field: 'truck_cost', label: 'Авто', Icon: Truck, value: usd(shipment.truck_cost) }] : []),
          { field: 'additional_cost', label: 'Доп. расходы', Icon: Plus, value: usd(shipment.additional_cost) },
          { field: 'price', label: 'Цена клиенту', Icon: Wallet, value: usd(shipment.price) },
          ...(seesCosts ? [{ label: 'Остаётся', Icon: TrendingUp, value: usd(m.revenue) }] : []), // it would give the closed costs away
        ].filter(t => !priceOnly || t.field === 'price')
        return (
          <div className="bg-white rounded-2xl ring-1 ring-slate-900/[0.04] shadow-[0_1px_3px_0_rgba(15,23,42,0.03),0_4px_16px_-4px_rgba(15,23,42,0.06)] md:!shrink md:flex-1 px-5 py-4">
          <p className="text-[12px] text-slate-500 uppercase tracking-wider mb-3">Финансы</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {tiles.map(({ field, label, Icon, value, hint }) => field && inlineField === field ? (
              <div key={label} className="rounded-2xl bg-slate-50 p-2.5"><EditField icon={<Icon className="w-3.5 h-3.5" />} label={label} field={field} type="number" /></div>
            ) : (
              <button key={label} type="button" disabled={!canEdit || !field} onClick={() => field && startInlineEdit(field)}
                className="flex min-w-0 items-center gap-3 rounded-2xl bg-slate-50 px-3 py-2.5 text-left transition-colors enabled:hover:bg-slate-100">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-slate-600"><Icon className="h-4 w-4" /></div>
                <div className="min-w-0">
                  {value
                    ? <p className="truncate text-[15px] font-bold leading-tight tabular-nums text-slate-900">{value}</p>
                    : <p className="text-[13px] font-medium leading-tight text-indigo-500">{canEdit && field ? '+ добавить' : '—'}</p>}
                  <p className="truncate text-[11px] text-slate-500">{label}{hint ? ` · ${hint}` : ''}</p>
                </div>
              </button>
            ))}
          </div>
          </div>
        )
      })()}

      {tab === 'finance' && editing && (
        <div className="bg-white rounded-2xl ring-1 ring-slate-900/[0.04] shadow-[0_1px_3px_0_rgba(15,23,42,0.03),0_4px_16px_-4px_rgba(15,23,42,0.06)] md:!shrink md:flex-1 p-5">
          <p className="text-[12px] text-slate-500 uppercase tracking-wider mb-3">Финансы</p>
          <div className="grid grid-cols-3 gap-3">
            {[
              { field: 'delivery_cost', label: 'Доставка' },
              { field: 'price', label: 'Цена' },
              { field: 'invoice_amount', label: 'Счёт' },
              { field: 'client_payment', label: 'Оплата клиента' },
              ...(seesCosts ? [{ field: 'customs_cost', label: 'Таможня' }, { field: 'truck_cost', label: 'Авто доставка' }] : []),
              { field: 'weight_tons', label: 'Вес нетто, кг' },
              { field: 'additional_cost', label: 'Доп. расходы' },
            ].filter(f => !priceOnly || !f.field.endsWith('_cost')).map(f => (
              <div key={f.field}>
                <p className="text-[12px] text-slate-500 mb-1">{f.label}</p>
                <input type="number" className={inputCls} value={String(draft[f.field] ?? '')} onChange={e => setField(f.field, e.target.value)} placeholder="0" />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* === DOCUMENTS TAB === */}
      {/* Loading paperwork: seal, gross weight (container + cargo) and net cargo weight — what the documents are checked against. */}
      {tab === 'documents' && !isCreateMode && (
        <div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {([
              { field: 'seal_number', label: 'Пломба', Icon: Lock, value: shipment.seal_number, type: 'text' as const },
              { field: 'gross_kg', label: 'Брутто', Icon: Weight, value: shipment.gross_kg ? `${Number(shipment.gross_kg).toLocaleString('ru-RU')} кг` : null, type: 'number' as const },
              // Tare = empty container, from the door photo the carrier sends when the container is provided.
              { field: 'tare_kg', label: 'Тара', Icon: Container, value: shipment.tare_kg ? `${Number(shipment.tare_kg).toLocaleString('ru-RU')} кг` : null, type: 'number' as const },
              // Net = cargo only (weight_tons, filled by the bot from the waybill); shown and edited in kg, stored in tonnes.
              { field: 'weight_tons', label: (editing || inlineField === 'weight_tons') ? 'Нетто, кг' : 'Нетто', Icon: Package, value: shipment.weight_tons ? `${Math.round(Number(shipment.weight_tons) * 1000).toLocaleString('ru-RU')} кг` : null, type: 'number' as const },
            ]).map(({ field, label, Icon, value, type }) => (editing || inlineField === field) ? (
              // Editing: the usual field input inside the same tile.
              <div key={field} className="rounded-2xl bg-white p-2.5 ring-1 ring-slate-900/[0.04]"><EditField icon={<Icon className="w-3.5 h-3.5" />} label={label} field={field} type={type} /></div>
            ) : (
              // StatCard look: white icon square, value over label; empty tiles invite to fill.
              <button key={field} type="button" disabled={!canEdit} onClick={() => startInlineEdit(field)}
                className="flex min-w-0 items-center gap-3 rounded-2xl bg-white px-3 py-2.5 text-left ring-1 ring-slate-900/[0.04] transition-colors enabled:hover:bg-slate-50">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600"><Icon className="h-4 w-4" /></div>
                <div className="min-w-0">
                  {value
                    ? <p className="truncate font-mono text-[15px] font-bold leading-tight text-slate-900">{value}</p>
                    : <p className="text-[13px] font-medium leading-tight text-indigo-500">{canEdit ? '+ добавить' : '—'}</p>}
                  <p className="truncate text-[11px] text-slate-500">{label}</p>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {tab === 'documents' && (() => {
        const photos = shipment.photos || []
        const excelFiles = shipment.excel_files || []
        const labels = docLabels(excelFiles)
        const carrierDocs = (shipment as { carrier_docs?: { url: string; at: string }[] | null }).carrier_docs ?? []
        const hasFiles = shipment.contract_pdf || (shipment as { contract?: { draft_pdf?: string | null } }).contract?.draft_pdf || excelFiles.length || shipment.packing_list?.length
        const curPhoto = photos[photoIdx] || null
        // Height: the tab fits one screen with the seal tiles above and the comment box below (300px = header, tabs, tiles, comments).
        return (
          <div className="flex flex-col md:flex-row gap-3 md:h-[calc(90vh-300px)] md:min-h-[260px]">
            {photos.length > 0 ? (
              <div className="flex-[3] min-w-0 flex flex-col bg-white rounded-2xl ring-1 ring-slate-900/[0.04] shadow-[0_1px_3px_0_rgba(15,23,42,0.03),0_4px_16px_-4px_rgba(15,23,42,0.06)] overflow-hidden h-[340px] md:h-auto">
                <div className="flex-1 relative overflow-hidden cursor-zoom-in bg-slate-50" onClick={() => setLightbox(true)}>
                  <img src={curPhoto!} alt="" className="w-full h-full object-contain" />
                </div>
                <div className="flex gap-1.5 p-2 border-t border-slate-100 bg-white overflow-x-auto shrink-0">
                  {photos.map((url, i) => (
                    <div key={i} className="relative shrink-0">
                      <button onClick={() => setPhotoIdx(i)}
                        className={`w-14 h-14 rounded-md overflow-hidden border-2 transition-all ${i === photoIdx ? 'border-slate-700' : 'border-transparent opacity-50 hover:opacity-100'}`}>
                        <img src={url} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" />
                      </button>
                      {canEdit && editing && (
                        <button onClick={async () => {
                          const newPhotos = await editList('photos', l => l.filter(u => u !== url))
                          if (newPhotos && photoIdx >= newPhotos.length) setPhotoIdx(Math.max(0, newPhotos.length - 1))
                        }} className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-500 text-white flex items-center justify-center hover:bg-red-600 shadow-sm">
                          <X className="w-2.5 h-2.5" strokeWidth={3} />
                        </button>
                      )}
                    </div>
                  ))}
                  {canUploadDocs && (
                    <label className="w-14 h-14 rounded-md border-2 border-dashed border-slate-200 flex items-center justify-center shrink-0 cursor-pointer hover:border-indigo-300 hover:bg-indigo-50/50 transition-all">
                      <Plus className="w-4 h-4 text-slate-300" />
                      <input type="file" accept="image/*" multiple className="hidden" onChange={e => addPhotos(e.target.files)} />
                    </label>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex-[3] min-w-0 flex flex-col items-center justify-center bg-white rounded-2xl ring-1 ring-slate-900/[0.04] shadow-[0_1px_3px_0_rgba(15,23,42,0.03),0_4px_16px_-4px_rgba(15,23,42,0.06)] gap-3 py-10 md:py-0">
                <Image className="w-8 h-8 text-slate-200" strokeWidth={1.5} />
                <p className="text-[13px] text-slate-400">Нет фотографий</p>
                {canUploadDocs && (
                  <label className={`flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 rounded-lg text-[12px] font-medium text-indigo-600 hover:bg-indigo-100 transition-colors cursor-pointer ${uploading ? 'opacity-50 pointer-events-none' : ''}`}>
                    <Upload className="w-3.5 h-3.5" /> {uploading ? 'Загрузка...' : 'Загрузить фото'}
                    <input type="file" accept="image/*" multiple className="hidden" onChange={e => addPhotos(e.target.files)} />
                  </label>
                )}
              </div>
            )}
            <div className="flex-[2] min-w-0 flex flex-col bg-white rounded-2xl ring-1 ring-slate-900/[0.04] shadow-[0_1px_3px_0_rgba(15,23,42,0.03),0_4px_16px_-4px_rgba(15,23,42,0.06)] p-3 overflow-y-auto">
              {/* Packing list sent by the client through the loading link; opens as a table. */}
              {!!shipment.packing_list?.length && (() => {
                const t = itemsTotal(shipment.packing_list)
                return (
                  <button type="button" onClick={() => setShowPacking(true)} className="flex w-full items-center gap-2.5 p-2 rounded-lg hover:bg-slate-50 border border-slate-100 mb-2 text-left">
                    <div className="w-7 h-6 rounded-md bg-gradient-to-b from-indigo-50 to-indigo-100 flex items-center justify-center shrink-0"><ClipboardList className="w-3 h-3 text-indigo-600" /></div>
                    <div className="min-w-0">
                      <p className="text-[12px] font-medium text-slate-800 truncate">Упаковочный лист</p>
                      <p className="text-[10px] text-slate-400">{t.rows} поз. · {t.qty.toLocaleString('ru-RU')} мест{t.weight ? ` · ${t.weight.toLocaleString('ru-RU')} кг` : ''}</p>
                    </div>
                  </button>
                )
              })()}
              {shipment.contract_pdf && (
                <div className="flex items-center gap-2.5 p-2 rounded-lg hover:bg-slate-50 border border-slate-100 mb-2">
                  <button onClick={() => setPreviewPdf({ url: shipment.contract_pdf!, name: 'Договор' })} className="flex items-center gap-2.5 flex-1 min-w-0 text-left">
                    <div className="w-7 h-6 rounded-md bg-gradient-to-b from-slate-100 to-slate-200 flex items-center justify-center shrink-0">
                      <FileText className="w-3 h-3 text-slate-500" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[12px] font-medium text-slate-800 truncate">Договор</p>
                      <p className="text-[10px] text-slate-400">PDF</p>
                    </div>
                    <Chip tone="green" className="ml-auto">Подписан</Chip>
                  </button>
                  {canUploadDocs && (
                    <button onClick={async () => {
                      if (!(await confirmDialog('Удалить договор?'))) return
                      const supabase = createClient()
                      await supabase.from('shipments').update({ contract_pdf: null }).eq('id', shipment.id)
                      setShipment({ ...shipment, contract_pdf: null })
                    }} className="w-6 h-6 rounded-md flex items-center justify-center text-slate-300 hover:text-red-500 hover:bg-red-50 shrink-0 transition-colors">
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              )}
              {/* Our contract saved on the contract page, until the client's signed copy (contract_pdf) takes its place. */}
              {!shipment.contract_pdf && (shipment as { contract?: { draft_pdf?: string | null } }).contract?.draft_pdf && (() => {
                const url = (shipment as { contract?: { draft_pdf?: string | null } }).contract!.draft_pdf!
                return (
                  <button type="button" onClick={() => setPreviewPdf({ url, name: 'Договор (не подписан)' })} className="flex w-full items-center gap-2.5 p-2 rounded-lg bg-amber-50 hover:bg-amber-100/70 border border-amber-200 mb-2 text-left">
                    <div className="w-7 h-6 rounded-md bg-amber-100 flex items-center justify-center shrink-0"><FileText className="w-3 h-3 text-amber-700" /></div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[12px] font-semibold text-amber-900 truncate">Договор не подписан</p>
                      <p className="text-[10px] text-amber-700">PDF · ждём подпись клиента</p>
                    </div>
                  </button>
                )
              })()}
              {excelFiles.map((url, i) => {
                const isPdf = /\.pdf($|\?)/i.test(url)
                // An invoice or packing list goes to the carrier's Telegram group: when it went, and a button to send it (again).
                const kind = docKind(url), forCarrier = kind === 'invoice' || kind === 'excel' || kind === 'list'
                const sentAt = carrierDocs.filter(d => d.url === url).at(-1)?.at
                const sent = sentAt ? ` · перевозчику ${fmtDate(new Date(sentAt).toLocaleDateString('sv-SE'))}` : ''
                return (
                <div key={i} className="flex items-center gap-2.5 p-2 rounded-lg hover:bg-slate-50 border border-slate-100 mb-2">
                  {isPdf ? (
                    <button onClick={() => setPreviewPdf({ url, name: labels[i] })} className="flex items-center gap-2.5 flex-1 min-w-0 text-left">
                      <div className="w-7 h-6 rounded-md bg-gradient-to-b from-slate-100 to-slate-200 flex items-center justify-center shrink-0">
                        <FileText className="w-3 h-3 text-slate-500" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[12px] font-medium text-slate-800 truncate">{labels[i]}</p>
                        <p className="text-[10px] text-slate-400 truncate">PDF · {docFileName(url)}{sent}</p>
                      </div>
                    </button>
                  ) : (
                  <a href={url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2.5 flex-1 min-w-0">
                    <div className="w-7 h-6 rounded-md bg-gradient-to-b from-slate-100 to-slate-200 flex items-center justify-center shrink-0">
                      <FileText className="w-3 h-3 text-slate-500" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[12px] font-medium text-slate-800 truncate">{labels[i]}</p>
                      <p className="text-[10px] text-slate-400 truncate">{docFileName(url)}{sent}</p>
                    </div>
                  </a>
                  )}
                  {canUploadDocs && forCarrier && (
                    <button type="button" title={sentAt ? 'Отправить перевозчику ещё раз' : 'Отправить перевозчику'} aria-label={sentAt ? 'Отправить перевозчику ещё раз' : 'Отправить перевозчику'} onClick={async () => {
                      if (!(await confirmDialog(`Отправить «${labels[i]}» в группу перевозчика${sentAt ? ' ещё раз' : ''}?`, 'Отправить'))) return
                      const r = await fetch(`/api/shipments/${shipment.id}/carrier-doc`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url, resend: true }) })
                        .then(r => r.json() as Promise<{ sent?: boolean; note?: string; at?: string }>).catch(() => null)
                      setDocNotes([r?.note ?? 'Перевозчику не отправлено: сервер не ответил'])
                      if (r?.sent && r.at) setShipment(s => s && ({ ...s, carrier_docs: [...carrierDocs, { url, at: r.at }] } as Shipment))
                    }} className="w-6 h-6 rounded-md flex items-center justify-center text-slate-300 hover:text-indigo-500 hover:bg-indigo-50 shrink-0 transition-colors">
                      <Send className="w-3 h-3" />
                    </button>
                  )}
                  {canUploadDocs && (
                    <button onClick={async () => {
                      // The last invoice (or packing list file with no rows typed in) takes its tick with it: no file — no «есть».
                      const isList = (k?: string) => k === 'excel' || k === 'list'
                      const unmark = (left: string[]) => kind === 'invoice' && !left.some(u => docKind(u) === 'invoice') ? { invoice_at: null }
                        : isList(kind) && !left.some(u => isList(docKind(u))) && !shipment.packing_list?.length ? { packing_at: null } : {}
                      const lastOne = Object.keys(unmark(excelFiles.filter(u => u !== url))).length > 0
                      if (!(await confirmDialog(`Удалить «${labels[i]}»?${lastOne ? `\nОтметка «${kind === 'invoice' ? 'Инвойс' : 'Упаковочный лист'}» снимется.` : ''}${sentAt ? '\nПеревозчик этот файл уже получил — сообщите ему, если файл недействителен.' : ''}`))) return
                      await editList('excel_files', l => l.filter(u => u !== url), unmark)
                    }} className="w-6 h-6 rounded-md flex items-center justify-center text-slate-300 hover:text-red-500 hover:bg-red-50 shrink-0 transition-colors">
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
                )
              })}
              {/* Empty state: same as the photos one — icon, text, upload button that opens the document-type picker below. */}
              {!hasFiles && !showFileUpload && (
                <div className="flex flex-1 flex-col items-center justify-center gap-3 py-10 md:py-0">
                  <FileText className="w-8 h-8 text-slate-200" strokeWidth={1.5} />
                  <p className="text-[13px] text-slate-400">Нет документов</p>
                  {canUploadDocs && (
                    <button type="button" onClick={() => setShowFileUpload(true)}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 rounded-lg text-[12px] font-medium text-indigo-600 hover:bg-indigo-100 transition-colors">
                      <Upload className="w-3.5 h-3.5" /> Загрузить документ
                    </button>
                  )}
                </div>
              )}

              {docNotes.length > 0 && (
                <div className="mb-2 rounded-lg bg-slate-100 px-2.5 py-2 text-[11px] leading-snug">
                  {docNotes.map(n => <p key={n} className={n.startsWith('Отправлено') ? 'text-slate-600' : 'font-medium text-red-600'}>{n}</p>)}
                </div>
              )}

              {/* Upload file */}
              {canUploadDocs && (hasFiles || showFileUpload) && (
                <div className="mt-auto pt-2 border-t border-slate-100">
                  {showFileUpload ? (
                    <div className="space-y-2">
                      <select value={fileDocName} onChange={e => setFileDocName(e.target.value)}
                        className="w-full h-8 rounded-lg border border-slate-200 bg-white px-2 text-[11px] text-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500/30">
                        <option value="">Тип документа...</option>
                        <option value="contract_pdf">Подписанный договор</option>
                        <option value="excel">Упаковочный лист</option>
                        <option value="invoice">Инвойс</option>
                        <option value="bl">Коносамент / ЖД накладная</option>
                        <option value="requisites">Реквизиты клиента</option>
                        <option value="customs">Таможенная декларация</option>
                        <option value="esf">ЭСФ</option>
                        <option value="snt">СНТ</option>
                        <option value="tax_letter">Сопроводительное письмо с Налоговой</option>
                        <option value="nakladnaya">Накладная</option>
                        <option value="other">Другой документ</option>
                      </select>
                      {fileDocName && (
                        <label className={`flex items-center justify-center gap-1.5 w-full h-8 bg-indigo-50 rounded-lg text-[11px] font-medium text-indigo-600 hover:bg-indigo-100 transition-colors cursor-pointer ${uploading ? 'opacity-50 pointer-events-none' : ''}`}>
                          <Upload className="w-3 h-3" /> {uploading ? 'Загрузка...' : fileDocName === 'contract_pdf' ? 'Выбрать файл' : 'Выбрать файлы'}
                          <input type="file" multiple={fileDocName !== 'contract_pdf'} className="hidden" onChange={async (e) => {
                            const files = Array.from(e.target.files ?? [])
                            e.target.value = ''
                            if (!files.length || !shipment) return
                            const supabase = createClient()
                            const upload = async (file: File, n: number) => {
                              // «<digit>_» right after the tag is how the client's link once named its files: our own file never starts that way.
                              const path = `${shipment.id}/files/${Date.now() + n}_${fileDocName}_${safeName(file.name).replace(/^(\d)_/, '$1-')}`
                              const { error } = await supabase.storage.from('shipment-docs').upload(path, file)
                              return error ? null : supabase.storage.from('shipment-docs').getPublicUrl(path).data.publicUrl
                            }
                            if (fileDocName === 'contract_pdf') {
                              // Our own unsigned contract is not «the signed one»: it stays a draft until the client signs.
                              if (await isOurUnsigned(files[0], (shipment as { contract?: { draft_pdf?: string | null } }).contract?.draft_pdf)) { alert(UNSIGNED_ERROR); return }
                              setUploading(true)
                              const publicUrl = await upload(files[0], 0)
                              if (publicUrl) {
                                await supabase.from('shipments').update({ contract_pdf: publicUrl }).eq('id', shipment.id)
                                setShipment({ ...shipment, contract_pdf: publicUrl })
                                notifyShipmentChange('document_added', shipment.container_number || shipment.id, 'Подписанный договор')
                              } else alert('Файл не загрузился — попробуйте ещё раз')
                            } else {
                              setUploading(true)
                              setDocNotes([])
                              // Several papers of one type at once (e.g. a few customs declarations): one row each, numbered in the list.
                              const urls = (await Promise.all(files.map(upload))).filter((u): u is string => !!u)
                              let saved = false
                              if (!urls.length) { /* nothing reached the storage: nothing to save or announce */ }
                              else if (fileDocName === 'invoice' || fileDocName === 'excel') {
                                // A packing list or an invoice is saved by the server — the same way as from «Списки»: it ticks the paper,
                                // tells the declarants and sends the file to the carrier's group, then says how that went.
                                const body = new FormData()
                                body.set('mode', 'attached'); body.set('kind', fileDocName === 'invoice' ? 'invoice' : 'list'); body.set('urls', JSON.stringify(urls))
                                const r = await fetch(`/api/shipments/${shipment.id}/packing`, { method: 'POST', body })
                                  .then(async r => ({ ok: r.ok, data: await r.json().catch(() => ({})) as { error?: string; patch?: Partial<Shipment>; notes?: string[] } })).catch(() => ({ ok: false, data: {} as { error?: string; patch?: Partial<Shipment>; notes?: string[] } }))
                                if (r.ok) { setShipment(s => s && { ...s, ...r.data.patch }); setDocNotes(r.data.notes ?? []) }
                                else alert(r.data.error ?? 'Документ не сохранился — попробуйте ещё раз')
                              } else {
                                // The file's type ticks its item in the checklist (date = today); a declaration closes the card on «Таможня».
                                const mark = ({ bl: 'bl_at', requisites: 'requisites_at', customs: 'declaration_at' } as Record<string, string>)[fileDocName]
                                saved = !!(await editList('excel_files', l => [...l, ...urls], () => mark ? { [mark]: new Date().toLocaleDateString('sv-SE') } : {}))
                              }
                              if (urls.length < files.length) alert(`Не загрузилось файлов: ${files.length - urls.length} из ${files.length}`)
                              // The bell for a packing list or invoice is rung by the server; for the rest — here, and only for a saved file.
                              if (saved) notifyShipmentChange('document_added', shipment.container_number || shipment.id, docKind(urls[0]) && docLabel(urls[0], 0))
                            }
                            setUploading(false)
                            setShowFileUpload(false)
                            setFileDocName('')
                          }} />
                        </label>
                      )}
                      <button onClick={() => { setShowFileUpload(false); setFileDocName('') }} className="w-full text-[10px] text-slate-400 hover:text-slate-600">Отмена</button>
                    </div>
                  ) : (
                    <button onClick={() => setShowFileUpload(true)} className="flex items-center gap-1.5 w-full justify-center py-1.5 text-[11px] text-slate-400 hover:text-indigo-500 transition-colors">
                      <Plus className="w-3 h-3" /> Добавить файл
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        )
      })()}

      {showPacking && shipment.packing_list && (
        <div data-overlay className="fixed inset-0 z-[1300] flex items-end justify-center md:items-center md:p-4" onClick={() => setShowPacking(false)}>
          <div className="absolute inset-0 bg-black/30 backdrop-blur-sm" />
          <div role="dialog" aria-modal="true" aria-label="Упаковочный лист" onClick={e => e.stopPropagation()}
            className="relative mx-3 mb-3 flex max-h-[85vh] w-full flex-col overflow-hidden rounded-[24px] bg-white shadow-[0_12px_40px_-4px_rgba(15,23,42,0.25)] md:mx-0 md:mb-0 md:max-w-[560px]">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
              <p className="font-heading text-[15px] font-bold text-slate-900">Упаковочный лист</p>
              <button type="button" onClick={() => setShowPacking(false)} aria-label="Закрыть" className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-slate-100"><X className="h-4 w-4 text-slate-500" /></button>
            </div>
            <div className="overflow-y-auto">
              <table className="w-full text-[13px]">
                <thead className="sticky top-0 bg-white"><tr className="border-b border-slate-100 text-left text-[11px] uppercase tracking-wide text-slate-400">
                  <th className="px-5 py-2 font-semibold">#</th><th className="py-2 font-semibold">Наименование</th><th className="py-2 text-right font-semibold">Кол-во</th><th className="px-5 py-2 text-right font-semibold">Вес, кг</th>
                </tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {shipment.packing_list.map((r, i) => (
                    <tr key={i}><td className="px-5 py-2 text-slate-400 tabular-nums">{i + 1}</td><td className="py-2 text-slate-900">{r.name}</td>
                      <td className="py-2 text-right tabular-nums text-slate-900">{r.qty.toLocaleString('ru-RU')}</td><td className="px-5 py-2 text-right tabular-nums text-slate-600">{r.weight_kg == null ? '—' : r.weight_kg.toLocaleString('ru-RU')}</td></tr>
                  ))}
                </tbody>
                <tfoot>{(() => { const t = itemsTotal(shipment.packing_list); return (
                  <tr className="border-t border-slate-200 font-semibold"><td className="px-5 py-2.5" /><td className="py-2.5 text-slate-500">Итого · {t.rows} поз.</td>
                    <td className="py-2.5 text-right tabular-nums text-slate-900">{t.qty.toLocaleString('ru-RU')}</td><td className="px-5 py-2.5 text-right tabular-nums text-slate-900">{t.weight ? t.weight.toLocaleString('ru-RU') : '—'}</td></tr>
                ) })()}</tfoot>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Comments section — visible on documents tab */}
      {tab === 'documents' && !isCreateMode && (
        <div className="bg-white rounded-2xl ring-1 ring-slate-900/[0.04] shadow-[0_1px_3px_0_rgba(15,23,42,0.03),0_4px_16px_-4px_rgba(15,23,42,0.06)] p-4">
          <div className="flex items-center gap-2 mb-3">
            <MessageSquare className="w-4 h-4 text-slate-400" strokeWidth={1.8} />
            <h3 className="text-[13px] font-semibold text-slate-700">Комментарии ({comments.length})</h3>
          </div>

          {/* Comment list */}
          {comments.length > 0 && (
            <div className="space-y-3 mb-3 max-h-[250px] overflow-y-auto">
              {comments.map((c: any) => {
                const initials = c.author?.full_name
                  ? c.author.full_name.split(' ').map((n: string) => n[0]).join('').toUpperCase().slice(0, 2)
                  : '??'
                const timeAgo = (() => {
                  const diff = Math.floor((Date.now() - new Date(c.created_at).getTime()) / 1000)
                  if (diff < 60) return 'только что'
                  if (diff < 3600) return `${Math.floor(diff / 60)} мин`
                  if (diff < 86400) return `${Math.floor(diff / 3600)} ч`
                  return `${Math.floor(diff / 86400)} д`
                })()
                return (
                  <div key={c.id} className="flex gap-2.5 group/comment">
                    <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-slate-400 to-slate-500 flex items-center justify-center text-white text-[8px] font-bold shrink-0">{initials}</div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-0.5">
                        <span className="text-[11px] font-semibold text-slate-700">{c.author?.full_name || '...'}</span>
                        <span className="text-[10px] text-slate-300">{timeAgo}</span>
                        {(currentProfile?.id === c.author_id || canEdit) && (
                          <button onClick={async () => {
                            await supabase.from('shipment_comments').delete().eq('id', c.id)
                            const { data } = await supabase.from('shipment_comments').select('*, author:profiles(id, full_name)').eq('shipment_id', id).order('created_at')
                            setComments(data || [])
                          }} className="opacity-0 group-hover/comment:opacity-100 w-5 h-5 rounded flex items-center justify-center text-slate-300 hover:text-red-500 hover:bg-red-50 transition-all">
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                      <p className="text-[12px] text-slate-600 leading-relaxed">{c.content}</p>
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {/* Comment input */}
          <div className="flex gap-2">
            <input
              value={commentText}
              onChange={e => setCommentText(e.target.value)}
              onKeyDown={async e => {
                if (e.key === 'Enter' && !e.shiftKey && commentText.trim() && currentProfile) {
                  e.preventDefault()
                  const text = commentText.trim()
                  setCommentText('')
                  await supabase.from('shipment_comments').insert({
                    shipment_id: id, author_id: currentProfile.id, content: text
                  })
                  const { data } = await supabase.from('shipment_comments').select('*, author:profiles(id, full_name)')
                    .eq('shipment_id', id).order('created_at', { ascending: true })
                  setComments(data || [])
                  if (shipment) notifyShipmentChange('shipment_comment', shipment.container_number || id, text)
                }
              }}
              placeholder="Написать комментарий..."
              className="flex-1 h-9 rounded-lg border border-slate-200 bg-white px-3 text-[12px] text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500/30"
            />
            <button
              onClick={async () => {
                if (!commentText.trim() || !currentProfile) return
                const text = commentText.trim()
                setCommentText('')
                await supabase.from('shipment_comments').insert({
                  shipment_id: id, author_id: currentProfile.id, content: text
                })
                const { data } = await supabase.from('shipment_comments').select('*, author:profiles(id, full_name)')
                  .eq('shipment_id', id).order('created_at', { ascending: true })
                setComments(data || [])
                if (shipment) notifyShipmentChange('shipment_comment', shipment.container_number || id, text)
              }}
              disabled={!commentText.trim()}
              className="w-9 h-9 rounded-lg bg-indigo-500 text-white flex items-center justify-center hover:bg-indigo-600 disabled:opacity-40 transition-colors shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* PDF preview */}
      {previewPdf && (
        <div data-overlay className="fixed inset-0 z-[1200] bg-black/80 backdrop-blur-sm flex flex-col" onClick={() => setPreviewPdf(null)}>
          <div className="flex items-center justify-between px-4 h-12 bg-slate-900/60 text-white shrink-0">
            <p className="text-[13px] font-medium truncate">{previewPdf.name}</p>
            <div className="flex items-center gap-2">
              <a href={previewPdf.url} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()}
                className="text-[12px] px-3 py-1 rounded-md bg-white/10 hover:bg-white/20 transition-colors">Открыть</a>
              <button onClick={() => setPreviewPdf(null)} className="w-8 h-8 rounded-md bg-white/10 hover:bg-white/20 flex items-center justify-center">
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <iframe src={previewPdf.url} title={previewPdf.name} className="flex-1 w-full bg-white" onClick={e => e.stopPropagation()} />
        </div>
      )}

      {/* Lightbox */}
      {lightbox && shipment.photos?.length && <PhotoViewer urls={shipment.photos} index={photoIdx} onClose={() => setLightbox(false)} />}

      {/* Delete confirmation modal */}
      {showDelete && shipment && (
        <div data-overlay className="fixed inset-0 z-[1100] bg-black/40 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setShowDelete(false)}>
          <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-[400px]" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-full bg-red-50 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5 text-red-500" />
              </div>
              <div>
                <h3 className="text-[15px] font-bold text-slate-900">Удалить перевозку?</h3>
                <p className="text-[12px] text-slate-400">Это действие нельзя отменить</p>
              </div>
            </div>
            <p className="text-[13px] text-slate-600 mb-3">
              Для подтверждения введите номер контейнера: <span className="font-mono font-bold text-slate-900">{shipment.container_number}</span>
            </p>
            <input
              type="text"
              value={deleteConfirm}
              onChange={e => setDeleteConfirm(e.target.value)}
              placeholder={shipment.container_number || ''}
              className="w-full text-[13px] border border-slate-200 rounded-lg px-3 py-2 text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-red-400/30 focus:border-red-300 font-mono mb-4"
            />
            <div className="flex gap-2 justify-end">
              <button onClick={() => { setShowDelete(false); setDeleteConfirm('') }} className="px-4 py-2 bg-white border border-slate-200 text-slate-600 rounded-lg text-[13px] font-medium hover:bg-slate-50 transition-colors">
                Отмена
              </button>
              <button onClick={handleDelete} disabled={deleting || deleteConfirm !== shipment.container_number}
                className="px-4 py-2 bg-red-500 text-white rounded-lg text-[13px] font-medium hover:bg-red-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
                {deleting ? 'Удаление...' : 'Удалить'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
