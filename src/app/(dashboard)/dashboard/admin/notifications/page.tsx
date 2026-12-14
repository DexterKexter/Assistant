'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  ChevronDown, Crown, Warehouse, Scale, FileSignature, Truck, Ship, Clock, Zap, MessageCircle, Users,
  ClipboardList, Package, FileText, Stamp, Wallet,
} from 'lucide-react'
import { useProfile } from '@/lib/useProfile'
import { PageHeader } from '@/components/page-header'
import { FilterBar, FilterTabs } from '@/components/filter-bar'
import { Chip } from '@/components/chip'
import { cn } from '@/lib/utils'

// Every Telegram message the bot sends, as a reference for the admin: which department gets it, where (private chat or
// a group), when, why, and what it looks like. Seen two ways: by department and along the shipment's route.
// ponytail: written by hand from the code (src/app/api/telegram/*, lib/telegram-carrier, lib/declarants, lib/auto-notify,
// lib/finance-notify). A new notification must be added here too; a real send log would need its own table.

// Departments as on the «Офис» page (same icons and colours), plus the director and the carriers outside the company.
const DEPTS = {
  boss: { title: 'Руководство', does: 'Директор и админы', icon: Crown, color: '#0f172a' },
  logist: { title: 'Логисты', does: 'От заявки до границы', icon: Warehouse, color: '#6366f1' },
  declarant: { title: 'Декларанты', does: 'Инвойсы, декларации, таможня', icon: Scale, color: '#f59e0b' },
  accountant: { title: 'Бухгалтерия', does: 'Договоры, деньги', icon: FileSignature, color: '#8b5cf6' },
  auto: { title: 'Автоперевозка', does: 'От границы до клиента', icon: Truck, color: '#14b8a6' },
  carrier: { title: 'Перевозчики', does: 'Своя группа у каждого, всё на английском', icon: Ship, color: '#64748b' },
} as const
type Dept = keyof typeof DEPTS

// Where the message lands: in private, or in a Telegram group.
const PRIVATE = 'В личку'
const GROUP_WHY: Record<string, string> = {
  'Растаможка': 'документы и таможня, без имён клиентов',
  'Авто перевозка': 'машины до клиента',
  'Финансы': 'только уведомления',
  'Группа перевозчика': 'заявки, документы, трекинг',
}

// Steps of the route, in order.
const STAGES = {
  request: { title: 'Заявка', icon: ClipboardList },
  loading: { title: 'Загрузка', icon: Package },
  papers: { title: 'Документы', icon: FileText },
  road: { title: 'В пути', icon: Ship },
  customs: { title: 'Таможня', icon: Stamp },
  auto: { title: 'Авто до клиента', icon: Truck },
  money: { title: 'Деньги', icon: Wallet },
} as const
type Stage = keyof typeof STAGES

type Note = { stage: Stage; at?: string; on?: string; title: string; why: string; to: [Dept, string][]; sample: string }

const NOTES: Note[] = [
  { stage: 'request', on: 'Создана заявка', title: 'Заявка перевозчику', to: [['carrier', 'Группа перевозчика']],
    why: 'Бот публикует заявку; перевозчик нажимает «Accepted» и присылает номер контейнера.',
    sample: 'Request #0042\n📦 Pls provide 1x40HQ · SOC\n⚖️ 24000 KG\n📍 … yard' },
  { stage: 'request', at: '9:00', title: 'Перевозчик не подтвердил заявку', to: [['boss', PRIVATE], ['logist', PRIVATE]],
    why: 'Заявки, на которые перевозчик ещё не ответил. Чтобы позвонить и дожать.',
    sample: '⏳ Перевозчик не подтвердил заявку — 2\n\n📄 №0042 · Дмитрий Омск\n📍 Япония → Омск\n🚢 Qindao Sinorails, ждём 3 дня\n\n🔗 crm.sti-cargo.com/dashboard/pipeline' },
  { stage: 'loading', on: 'Контейнер взвешен', title: 'Контейнер взвешен', to: [['logist', PRIVATE], ['declarant', PRIVATE], ['declarant', 'Растаможка']],
    why: 'Перевозчик прислал весовой талон. Логисту — ссылка для клиента за загрузочным листом и инвойсом.',
    sample: '⚖️ Контейнер взвешен — TCNU8146065 (40\') · Выкупной\nКлиент: Виталий Караганды\nМаршрут: Дубай → Караганды\nВес груза: 24 000 кг\n\nПерешлите клиенту ссылку — загрузочный лист и инвойс:\ncrm.sti-cargo.com/load/…' },
  { stage: 'papers', on: 'Пришёл загрузочный лист или инвойс', title: 'Пришёл загрузочный лист', to: [['logist', PRIVATE], ['declarant', PRIVATE], ['declarant', 'Растаможка']],
    why: 'Клиент заполнил ссылку или логист загрузил файл. Декларанту — что делать дальше: инвойс или декларацию.',
    sample: '📋 Пришёл загрузочный лист\n\n📦 TCNU8146065 · 40\' · Выкупной\n👤 Виталий Караганды\n📍 Дубай → Актау Порт → Караганды\n⚖️ Позиций: 12 · мест: 340 · 24 000 кг\n\n📝 Подготовьте инвойс: на сайте, раздел «Таможня»' },
  { stage: 'papers', on: 'Файл прикреплён к перевозке', title: 'Packing list перевозчику', to: [['carrier', 'Группа перевозчика']],
    why: 'Загрузочный лист или инвойс уходит перевозчику, переведённый на английский.',
    sample: '📦 Packing list TCNU8146065  [файл]' },
  { stage: 'papers', at: '10:00 и 18:00', title: 'Нет документов', to: [['declarant', 'Растаможка'], ['boss', PRIVATE], ['logist', PRIVATE], ['declarant', PRIVATE]],
    why: 'Взвешенные контейнеры без загрузочного листа или инвойса. Группа — весь список дважды в день. Утром в личку: руководству всё, логисту — свои без загрузочного листа, декларантам — без инвойса.',
    sample: '📋 Нет документов — 2\n\n📦 TCNU8146065 · Выкупной · Виталий Караганды\n❌ Загрузочный лист\n❌ Инвойс\n🔗 Для клиента: crm.sti-cargo.com/load/…' },
  { stage: 'papers', at: '10:00', title: 'Нужен договор (РФ)', to: [['accountant', 'Финансы'], ['accountant', PRIVATE]],
    why: 'Клиенты РФ: загрузочный лист и инвойс есть, договора ещё нет.',
    sample: '📝 Нужен договор — 1\nУпаковочный лист и инвойс есть\n\n📦 REGU5072110 · Выкупной · Максим Москва\n🔗 ссылка на договор' },
  { stage: 'road', at: '9:00', title: 'Tracking update, please', to: [['carrier', 'Группа перевозчика']],
    why: 'Контейнеры в пути до границы КЗ без трекинга 3+ дня.',
    sample: '📍 Tracking update, please — 14 containers\nNo status for 3+ days. Please send where each one is now (a table or text is fine):\n\n1. CAIU8807921 · 40\' · last 09.12.2026\n2. TCNU6005387 · 40\' · no tracking yet\n\nThank you!' },
  { stage: 'road', on: 'Перевозчик прислал трекинг', title: 'Ответ на трекинг', to: [['carrier', 'Группа перевозчика']],
    why: 'Бот читает таблицу или текст, записывает статусы и даты в перевозки и отвечает, что сохранил.',
    sample: 'TCNU8146065 · Amirabad → Aktau · in port · 12.12.2026' },
  { stage: 'road', on: 'Пришёл коносамент', title: 'Коносамент', to: [['declarant', PRIVATE], ['declarant', 'Растаможка'], ['auto', PRIVATE], ['auto', 'Авто перевозка']],
    why: 'Контейнер на судне: когда примерно будет в КЗ. Декларантам — готовить декларацию, авто — планировать машину.',
    sample: '🚢 Коносамент — 1 конт. · судно …\n📅 Погрузка на судно: 10.12.2026\n🇰🇿 ≈ через 12 дн. в Актау Порт (26.12)\n\n📦 TCNU8146065 · 40HC · Выкупной\n🏢 Получатель: …\n⚖️ 24 000 кг\n\n📝 Нужно подготовить декларацию · карточки на сайте → Таможня' },
  { stage: 'customs', at: '9:00', title: 'Не выпущены с таможни', to: [['declarant', 'Растаможка']],
    why: 'Все контейнеры на таможне и сколько дней каждый.',
    sample: '🛃 Не выпущены — 3\n📅 14.12.2026\n\n📦 GLDU7670324 · Возвратный\n🛂 Алтынколь → Алматы\n🏢 ТОО Получатель\n⏳ 4 дн. на таможне' },
  { stage: 'customs', on: 'Этап таможни отмечен на сайте', title: 'Таможня: заехал / выпущен', to: [['declarant', 'Растаможка'], ['auto', 'Авто перевозка']],
    why: '«На таможне», «выпущен», «машина», «доставлен». При выпуске — ещё и в «Авто перевозку», если машины нет.',
    sample: '🛃 Сегодня, 14.12.2026, контейнер GLDU7670324 (40\' · Возвратный) заехал на таможню\n🟢 зелёный коридор' },
  { stage: 'auto', at: '9:00', title: 'Ждут машину', to: [['auto', 'Авто перевозка']],
    why: 'Выпущены с таможни, а машина ещё не назначена.',
    sample: '🚚 Ждут машину — 2\n📅 14.12.2026\n\n📦 WHSU2002354 40\' · Малшы · 👤 Набиев\n📍 Актау Порт → Алматы\n⏳ Ждёт 2 дн.' },
  { stage: 'auto', on: 'Отметка на странице «Авто»', title: 'Машина назначена / выехала / доставлен', to: [['auto', 'Авто перевозка']],
    why: 'Одно сообщение на контейнер: новое заменяет старое, группа не засоряется.',
    sample: '🚚 Машина назначена\n📦 WHSU2002354 40\' · 👤 Набиев\n📍 Актау Порт → Алматы\n🚛 Голова … · Прицеп …\n☎️ водитель\nОтметил: Димаш' },
  { stage: 'money', on: 'Операция изменена или удалена', title: 'Операция изменена', to: [['accountant', 'Финансы']],
    why: 'Кто и что поменял в финансовой операции на сайте.',
    sample: '✏️ Операция изменена — Димаш\nПриход 14.12.2026 · Клиент · 1 000 USD\n\nСумма: 900 USD → 1 000 USD' },
]

function DeptIcon({ d, size = 'md' }: { d: Dept; size?: 'sm' | 'md' }) {
  const { icon: Icon, color } = DEPTS[d]
  return (
    <span className={cn('flex shrink-0 items-center justify-center rounded-lg', size === 'md' ? 'size-9' : 'size-6')} style={{ background: `${color}1a`, color }}>
      <Icon className={size === 'md' ? 'size-[18px]' : 'size-3.5'} aria-hidden="true" />
    </span>
  )
}

// When: a clock for the schedule, a lightning bolt for an event.
const When = ({ n }: { n: Note }) => <Chip icon={n.at ? Clock : Zap}>{n.at ?? n.on}</Chip>
const Where = ({ where }: { where: string }) => <Chip icon={where === PRIVATE ? MessageCircle : Users} title={GROUP_WHY[where]}>{where}</Chip>

function Row({ n, dept }: { n: Note; dept?: Dept }) {
  const [open, setOpen] = useState(false)
  const to = dept ? n.to.filter(([d]) => d === dept) : n.to
  return (
    <div className="rounded-lg bg-white">
      <button onClick={() => setOpen(!open)} className="flex w-full items-start gap-3 px-4 py-3 text-left">
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="text-[13px] font-medium text-slate-900">{n.title}</span>
            <When n={n} />
          </span>
          <span className="mt-0.5 block text-[12px] text-slate-500">{n.why}</span>
          <span className="mt-1.5 flex flex-wrap items-center gap-1">
            {dept
              ? to.map(([, w]) => <Where key={w} where={w} />)
              : [...new Set(n.to.map(([d]) => d))].map(d => (
                  <span key={d} className="flex items-center gap-1">
                    <DeptIcon d={d} size="sm" />
                    {n.to.filter(([x]) => x === d).map(([, w]) => <Where key={w} where={w} />)}
                  </span>
                ))}
          </span>
        </span>
        <ChevronDown className={cn('mt-0.5 size-4 shrink-0 text-slate-400 transition-transform', open && 'rotate-180')} />
      </button>
      {open && <pre className="mx-4 mb-3 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 font-sans text-[12px] text-slate-700">{n.sample}</pre>}
    </div>
  )
}

function Section({ icon, title, sub, count, children }: { icon: React.ReactNode; title: string; sub: string; count: number; children: React.ReactNode }) {
  return (
    <section className="rounded-xl bg-slate-100 p-1.5">
      <div className="flex items-center gap-2.5 px-2 pb-2 pt-1">
        {icon}
        <div className="min-w-0 flex-1">
          <h2 className="text-[14px] font-semibold leading-5 text-slate-900">{title}</h2>
          <p className="truncate text-[12px] leading-4 text-slate-500">{sub}</p>
        </div>
        <span className="text-[12px] font-medium text-slate-500">{count}</span>
      </div>
      <div className="space-y-1.5">{children}</div>
    </section>
  )
}

const TABS = [{ key: 'depts', label: 'По отделам' }, { key: 'process', label: 'По процессу' }] as const

export default function NotificationsPage() {
  const { loading, hasRole } = useProfile()
  const router = useRouter()
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>('depts')
  useEffect(() => { if (!loading && !hasRole('admin')) router.replace('/dashboard') }, [loading, hasRole, router])
  const sorted = (list: Note[]) => [...list].sort((a, b) => Number(!a.at) - Number(!b.at)) // schedule first

  return (
    <div className="space-y-4">
      <PageHeader title="Уведомления" subtitle="Что бот пишет в Telegram, кому и когда · время Алматы" />
      <FilterBar>
        <FilterTabs value={tab} onChange={setTab} options={[...TABS]} />
        <span className="flex items-center gap-1">
          <Chip icon={Clock}>по расписанию</Chip><Chip icon={Zap}>по событию</Chip>
          <Chip icon={MessageCircle}>в личку</Chip><Chip icon={Users}>в группу</Chip>
        </span>
      </FilterBar>
      <div className="grid items-start gap-3 lg:grid-cols-2">
        {tab === 'depts'
          ? (Object.keys(DEPTS) as Dept[]).map(d => {
              const list = sorted(NOTES.filter(n => n.to.some(([x]) => x === d)))
              return (
                <Section key={d} icon={<DeptIcon d={d} />} title={DEPTS[d].title} sub={DEPTS[d].does} count={list.length}>
                  {list.map(n => <Row key={n.title} n={n} dept={d} />)}
                </Section>
              )
            })
          : (Object.keys(STAGES) as Stage[]).map((s, i) => {
              const { title, icon: Icon } = STAGES[s]
              const list = sorted(NOTES.filter(n => n.stage === s))
              return (
                <Section key={s} title={`${i + 1}. ${title}`} sub={[...new Set(list.flatMap(n => n.to.map(([d]) => DEPTS[d].title)))].join(' · ')} count={list.length}
                  icon={<span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-white text-slate-500"><Icon className="size-[18px]" aria-hidden="true" /></span>}>
                  {list.map(n => <Row key={n.title} n={n} />)}
                </Section>
              )
            })}
      </div>
    </div>
  )
}
