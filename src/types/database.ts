import type { ChipTone } from '@/components/chip'
export type UserRole = 'admin' | 'manager' | 'accountant' | 'declarant' | 'auto' | 'client'
export type TransactionType = 'income' | 'expense'
export type DocumentType = 'invoice' | 'bill_of_lading' | 'customs_declaration' | 'contract' | 'other'

export interface Profile {
  id: string
  role: UserRole
  full_name: string | null
  phone: string | null
  email: string | null
  onboarding_completed: boolean
  created_at: string
  updated_at: string
}

export interface Carrier {
  id: string
  glide_row_id: string | null
  name: string
  created_at: string
}

export interface Sender {
  id: string
  glide_row_id: string | null
  name: string
  created_at: string
}

export interface Recipient {
  id: string
  glide_row_id: string | null
  name: string
  created_at: string
}

export interface Client {
  id: string
  glide_row_id: string | null
  name: string
  is_russia: boolean
  address: string | null
  phone: string | null
  manager_id?: string | null
  wa_notify?: boolean
  created_at: string
  updated_at: string
}

export interface Shipment {
  id: string
  glide_row_id: string | null
  recipient_id: string | null
  client_id: string | null
  sender_id: string | null
  carrier_id: string | null
  container_number: string | null
  container_size: number | null
  container_type: string | null
  for_sale?: boolean // bought to sell on: the carrier sees SOC
  cargo_description: string | null
  origin: string | null
  destination_station: string | null
  destination_city: string | null
  loading_date: string | null
  export_date: string | null // arrival at the transshipment port
  port?: string | null // transshipment port: Бандар-Аббас / Циндао / Поти
  via?: string | null // intermediate point: Амирабад / Сарахс / Хоргос
  via_date?: string | null
  departure_date: string | null
  arrival_date: string | null
  delivery_date: string | null
  customs_date: string | null
  release_date: string | null
  delivery_cost: number | null
  price: number | null
  invoice_amount: number | null
  client_payment: number | null
  customs_cost: number | null
  weight_tons: number | null
  seal_number: string | null
  tracking_status?: string | null
  tracking_at?: string | null
  pre_border_at?: string | null
  requisites_at?: string | null
  contract_at?: string | null
  invoice_at?: string | null
  bl_at?: string | null
  bl?: { number: string | null; shipper: string | null; consignee: string | null; vessel: string | null; from: string | null; destination: string | null; type: string | null; tare_kg: number | null; cargo_kg?: number | null; date: string | null; file: string; by: string; at: string } | null // read by the bot from /BL
  packing_at?: string | null
  declarant_request_at?: string | null // client's packing list came in → card for the declarants
  declaration_at?: string | null
  paid_at?: string | null
  returned_at?: string | null
  weighbridge_ticket: string | null
  gross_kg: number | null
  tare_kg: number | null
  packing_list: { name: string; qty: number; weight_kg: number | null }[] | null
  days_count: number | null
  additional_cost: number | null
  truck_cost?: number | null // «Авто доставка», USD
  kind?: 'shipment' | 'customs'
  truck_date?: string | null // truck sent from the border / customs
  truck_number?: string | null
  truck_driver?: string | null // name + phone
  truck_carrier_id?: string | null // carriers.id, no FK (see the migration)
  is_completed: boolean
  excel_files: string[] | null
  photos: string[] | null
  contract_pdf: string | null
  email: string | null
  sender_name: string | null
  notes: string | null
  manager_id: string | null
  created_at: string
  updated_at: string
  // Joined
  manager?: { full_name: string | null } | null
  recipient?: Recipient
  client?: Client
  sender?: Sender
  carrier?: Carrier
}

export interface Transaction {
  id: string
  type: TransactionType
  amount: number
  currency: string
  description: string | null
  category: string | null
  client_id: string | null
  shipment_id: string | null
  date: string
  created_at: string
  client?: Client
  shipment?: Shipment
}

export interface Document {
  id: string
  title: string
  type: string
  file_url: string | null
  file_name: string | null
  client_id: string | null
  shipment_id: string | null
  created_by: string | null
  created_at: string
  updated_at: string
  client?: Client
  shipment?: Shipment
}

export function getShipmentStatus(s: Shipment, isRussia?: boolean): { key: string; label: string; color: string; tone: ChipTone } {
  // Same stages as the pipeline and the timeline, plus the truck; latest filled date wins.
  if (s.delivery_date || s.is_completed) return { key: 'delivered', label: 'Доставлен', color: '#22c55e', tone: 'green' }
  if (s.truck_date) return { key: 'truck', label: 'Авто в пути', color: '#6366f1', tone: 'indigo' }
  if (s.customs_date) return { key: 'customs', label: 'На таможне', color: '#f59e0b', tone: 'amber' }
  if (s.arrival_date) {
    if (isRussia) return { key: 'transit_kz', label: 'Транзит КЗ', color: '#f59e0b', tone: 'amber' }
    return { key: 'border', label: 'На границе', color: '#f59e0b', tone: 'amber' }
  }
  // Route points: the place name is the status («Амирабад», «Бандар-Аббас»).
  if (s.via_date) return { key: 'via', label: s.via || 'Транзит', color: '#6366f1', tone: 'indigo' }
  if (s.export_date) return { key: 'export', label: s.port || 'Порт', color: '#6366f1', tone: 'indigo' }
  if (s.departure_date) return { key: 'in_transit', label: 'Экспорт', color: '#6366f1', tone: 'indigo' }
  return { key: 'loading', label: 'Загрузка', color: '#94a3b8', tone: 'gray' }
}

export function getShipmentProgress(s: Shipment): number {
  if (s.is_completed || s.delivery_date) return 100
  if (s.release_date || s.truck_date) return 90
  if (s.customs_date) return 70
  if (s.arrival_date) return 50
  if (s.departure_date) return 25
  return 5
}

export const DOC_TYPE_LABELS: Record<DocumentType, string> = {
  invoice: 'Счёт',
  bill_of_lading: 'Коносамент',
  customs_declaration: 'Таможенная декларация',
  contract: 'Договор',
  other: 'Прочее',
}

export const TRANSACTION_CATEGORIES = [
  'Доставка', 'Растаможка', 'Хранение', 'Страхование',
  'Погрузка/разгрузка', 'Оплата от клиента', 'Прочее',
]

/* ── Messaging ── */
export type ConversationType = 'dm' | 'group'

export interface MessageAttachment {
  name: string
  url: string
  type: string
  size: number
}

export interface MessageMention {
  type: 'shipment' | 'client'
  id: string
  label: string
}

export interface Message {
  id: string
  conversation_id: string
  sender_id: string
  content: string
  attachments: MessageAttachment[]
  mentions: MessageMention[]
  created_at: string
  sender?: Profile
}

export interface ConversationMember {
  id: string
  conversation_id: string
  profile_id: string
  last_read_at: string
  joined_at: string
  profile?: Profile
}

export interface Conversation {
  id: string
  type: ConversationType
  name: string | null
  created_by: string
  created_at: string
  updated_at: string
  members?: ConversationMember[]
  last_message?: Message
  unread_count?: number
}

/* ── Tasks ── */
export type TaskStatus = 'todo' | 'in_progress' | 'review' | 'done'
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent'

export interface TaskAssignee {
  id: string
  task_id: string
  user_id: string
  created_at: string
  profile?: Profile
}

export interface Task {
  id: string
  title: string
  description: string | null
  status: TaskStatus
  priority: TaskPriority
  assigned_to: string | null
  created_by: string
  shipment_id: string | null
  due_date: string | null
  created_at: string
  updated_at: string
  assignee?: Profile
  assignees?: TaskAssignee[]
  creator?: Profile
  shipment?: Shipment
  comment_count?: number
}

export interface TaskComment {
  id: string
  task_id: string
  author_id: string
  content: string
  created_at: string
  author?: Profile
}

export const TASK_STATUS_CONFIG: Record<TaskStatus, { label: string; color: string; bg: string; tone: ChipTone }> = {
  todo: { label: 'К выполнению', color: '#64748b', bg: '#f1f5f9', tone: 'gray' },
  in_progress: { label: 'В работе', color: '#6366f1', bg: '#eef2ff', tone: 'indigo' },
  review: { label: 'На проверке', color: '#f59e0b', bg: '#fffbeb', tone: 'amber' },
  done: { label: 'Готово', color: '#22c55e', bg: '#f0fdf4', tone: 'green' },
}

export const TASK_PRIORITY_CONFIG: Record<TaskPriority, { label: string; color: string; tone: ChipTone }> = {
  low: { label: 'Низкий', color: '#94a3b8', tone: 'gray' },
  medium: { label: 'Средний', color: '#6366f1', tone: 'indigo' },
  high: { label: 'Высокий', color: '#f59e0b', tone: 'amber' },
  urgent: { label: 'Срочный', color: '#ef4444', tone: 'red' },
}

/* ── Notifications ── */
export type NotificationType = 'task_assigned' | 'task_comment' | 'document_added' | 'photo_added' | 'shipment_comment' | 'shipment_status' | 'shipment_assigned'

export interface Notification {
  id: string
  user_id: string
  type: NotificationType
  task_id: string | null
  shipment_id: string | null
  actor_id: string | null
  message: string
  is_read: boolean
  created_at: string
  actor?: Profile
  task?: Task
}
