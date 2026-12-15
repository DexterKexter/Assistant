'use client'

import { clearCachedState } from '@/lib/useCachedState'
import { confirmDialog } from '@/components/confirm-dialog'
import { useState, useEffect } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import {
  LayoutGrid, Ship, Users, CheckSquare, MessageSquare,
  Menu as MenuIcon, X, Truck, Wallet, FileText,
  Shield, Settings, LogOut, User, Save, ClipboardList, FileSignature, Kanban, Tag, Send, Stamp, Workflow, Container } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useProfile } from '@/lib/useProfile'
import { cn } from '@/lib/utils'
import { APP_VERSION, BUILD_DATE } from '@/lib/version'
import { ROLE_ALLOWED } from '@/components/layout/sidebar'
import type { UserRole } from '@/types/database'
import { Chip } from '@/components/chip'

const SECTIONS = [
  { href: '/dashboard', label: 'Обзор', icon: LayoutGrid },
  { href: '/dashboard/shipments', label: 'Перевозки', icon: Ship },
  { href: '/dashboard/tasks', label: 'Задачи', icon: CheckSquare },
  { href: '/dashboard/messages', label: 'Чат', icon: MessageSquare },
  { href: '/dashboard/pipeline', label: 'Воронка', icon: Kanban },
  { href: '/dashboard/packing', label: 'Списки', icon: ClipboardList },
  { href: '/dashboard/customs', label: 'Таможня', icon: Stamp },
  { href: '/dashboard/auto', label: 'Авто', icon: Truck },
  { href: '/dashboard/documents', label: 'Документы', icon: FileText },
  { href: '/dashboard/contracts', label: 'Договоры', icon: FileSignature },
  { href: '/dashboard/finance', label: 'Финансы', icon: Wallet },
  { href: '/dashboard/clients', label: 'Клиенты', icon: Users },
  { href: '/dashboard/carriers', label: 'Перевозчики', icon: Container },
  { href: '/dashboard/prices', label: 'Цены', icon: Tag },
  { href: '/dashboard/process', label: 'Процесс', icon: Workflow },
]
const ADMIN_SECTIONS = [
  { href: '/dashboard/admin', label: 'Админка', icon: Shield },
  { href: '/dashboard/admin/references', label: 'Справочники', icon: Settings },
]

// Bottom bar per role: what the person works with every day, main section first. The rest they may open is under «Ещё».
const BAR: Record<UserRole, string[]> = {
  admin: ['/dashboard', '/dashboard/shipments', '/dashboard/tasks', '/dashboard/finance'],
  manager: ['/dashboard', '/dashboard/shipments', '/dashboard/messages', '/dashboard/tasks'],
  accountant: ['/dashboard/finance', '/dashboard/contracts', '/dashboard/shipments', '/dashboard/tasks'],
  declarant: ['/dashboard/customs', '/dashboard/packing', '/dashboard/documents', '/dashboard/tasks'],
  auto: ['/dashboard/auto', '/dashboard/customs', '/dashboard/documents', '/dashboard/tasks'],
  client: ['/dashboard/documents', '/dashboard/messages'],
}

export function MobileNav({ unreadCount, taskCount }: { unreadCount: number; taskCount: number }) {
  const pathname = usePathname()
  const router = useRouter()
  const { profile, hasRole, refresh } = useProfile()
  const [menuOpen, setMenuOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const [profileDraft, setProfileDraft] = useState<{ full_name: string; phone: string }>({ full_name: '', phone: '' })
  const [profileSaving, setProfileSaving] = useState(false)
  // null while loading; the Telegram id is not part of the cached profile.
  const [tgLinked, setTgLinked] = useState<boolean | null>(null)
  // The user went to the bot; the status is re-read when they come back and tap "Проверить".
  const [tgWaiting, setTgWaiting] = useState(false)
  const loadTelegram = (id: string) => createClient().from('profiles').select('telegram_id').eq('id', id).single().then(({ data }) => setTgLinked(!!data?.telegram_id))

  // Hide mobile bottom nav while either sheet is open
  useEffect(() => {
    if (menuOpen || profileOpen) document.documentElement.setAttribute('data-chat-open', 'true')
    else document.documentElement.removeAttribute('data-chat-open')
    return () => document.documentElement.removeAttribute('data-chat-open')
  }, [menuOpen, profileOpen])

  const openProfile = () => {
    if (!profile) return
    setProfileDraft({ full_name: profile.full_name || '', phone: profile.phone || '' })
    setMenuOpen(false)
    setProfileOpen(true)
    setTgLinked(null)
    setTgWaiting(false)
    loadTelegram(profile.id)
  }
  const unlinkTelegram = async () => {
    if (!profile || !(await confirmDialog('Отвязать Telegram от аккаунта? Бот перестанет вам отвечать.'))) return
    const { error } = await createClient().from('profiles').update({ telegram_id: null }).eq('id', profile.id)
    if (!error) setTgLinked(false)
  }
  const saveProfile = async () => {
    if (!profile) return
    setProfileSaving(true)
    const supabase = createClient()
    await supabase
      .from('profiles')
      .update({ full_name: profileDraft.full_name.trim() || null, phone: profileDraft.phone.trim() || null })
      .eq('id', profile.id)
    if (refresh) await refresh()
    setProfileSaving(false)
    setProfileOpen(false)
  }

  // Same as the sidebar: staff open the WhatsApp CRM; other roles keep the team chat.
  const linkFor = (href: string) => href === '/dashboard/messages' && hasRole('admin', 'manager') ? '/dashboard/crm'
    : href === '/dashboard/finance' && hasRole('admin') ? '/dashboard/finance/summary' : href // admins start from the finance summary
  // Same rights as the sidebar; until the profile loads only «Ещё» is shown, so nobody sees a flash of another role's menu.
  const role = profile?.role
  const allowed = role && ROLE_ALLOWED[role]
  const sections = !role ? [] : [...SECTIONS.filter(i => !allowed || allowed.includes(i.href)), ...(role === 'admin' ? ADMIN_SECTIONS : [])]
    .map(i => i.href === '/dashboard/messages' && !hasRole('admin', 'manager') ? { ...i, label: 'Команда' } : i)
  const bar = role ? BAR[role].flatMap(href => sections.filter(i => i.href === href)) : []
  const more = sections.filter(i => !bar.includes(i))
  const badgeFor = (href: string) => href === '/dashboard/messages' ? unreadCount : href === '/dashboard/tasks' ? taskCount : 0
  const isActive = (href: string) => {
    if (href === '/dashboard') return pathname === '/dashboard'
    if (href === '/dashboard/admin') return pathname === href // «Справочники» live under it
    if (href === '/dashboard/messages' && pathname.startsWith('/dashboard/crm')) return true
    if (href === '/dashboard/pipeline' && pathname.startsWith('/dashboard/next')) return true
    return pathname.startsWith(href)
  }
  const moreActive = menuOpen || more.some(i => isActive(i.href))

  const handleLogout = async () => {
    setMenuOpen(false)
    const supabase = createClient()
    await supabase.auth.signOut()
    clearCachedState()
    router.push('/login')
    router.refresh()
  }

  return (
    <>
      <nav
        data-mobile-nav
        style={{
          transform: 'translate3d(0,0,0)',
          willChange: 'transform',
          WebkitBackfaceVisibility: 'hidden',
          bottom: 'max(0.75rem, env(safe-area-inset-bottom))',
        }}
        className="md:hidden fixed left-3 right-3 z-50 rounded-[28px] bg-gradient-to-br from-indigo-50/40 via-white/30 to-violet-50/40 backdrop-blur-[24px] backdrop-saturate-200 border border-white/50 shadow-[0_12px_40px_-4px_rgba(79,70,229,0.18),0_4px_12px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_0_rgba(255,255,255,0.7),inset_0_-1px_0_0_rgba(255,255,255,0.2)]"
      >
        <div className="flex items-stretch px-1.5 py-1.5">
          {bar.map((item) => {
            const active = isActive(item.href)
            return (
              <Link key={item.href} href={linkFor(item.href)} aria-current={active ? 'page' : undefined} className={tabCls(active)}>
                <span className="relative">
                  <item.icon className="h-5 w-5" strokeWidth={active ? 2.3 : 1.8} />
                  <Badge count={badgeFor(item.href)} />
                </span>
                <span className="max-w-full truncate">{item.label}</span>
              </Link>
            )
          })}
          <button type="button" onClick={() => setMenuOpen(true)} aria-label="Меню" className={tabCls(moreActive)}>
            <span className="relative">
              {more.length || !role ? <MenuIcon className="h-5 w-5" strokeWidth={moreActive ? 2.3 : 1.8} /> : <User className="h-5 w-5" strokeWidth={moreActive ? 2.3 : 1.8} />}
              <Badge count={more.reduce((n, i) => n + badgeFor(i.href), 0)} />
            </span>
            <span>{more.length || !role ? 'Ещё' : 'Профиль'}</span>
          </button>
        </div>
      </nav>

      {/* Bottom sheet: the remaining sections as tiles, profile and logout in one row */}
      {menuOpen && (
        <div data-overlay className="md:hidden fixed inset-0 z-[60]" onClick={() => setMenuOpen(false)}>
          <div className="absolute inset-0 bg-black/30 animate-in fade-in duration-150" />
          <div
            className="absolute bottom-3 left-3 right-3 max-h-[85dvh] overflow-y-auto rounded-[28px] bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-xl animate-in slide-in-from-bottom duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {more.length > 0 && (
              <div className="mb-3 grid grid-cols-4 gap-y-1">
                {more.map((item) => {
                  const active = isActive(item.href)
                  return (
                    <Link key={item.href} href={linkFor(item.href)} onClick={() => setMenuOpen(false)} aria-current={active ? 'page' : undefined}
                      className={cn('flex min-w-0 flex-col items-center gap-1.5 rounded-2xl py-2 text-[11px] font-medium active:bg-slate-50', active ? 'text-indigo-600' : 'text-slate-700')}>
                      <span className={cn('relative flex h-11 w-11 items-center justify-center rounded-2xl', active ? 'bg-indigo-50' : 'bg-slate-100')}>
                        <item.icon className="h-5 w-5" strokeWidth={1.8} />
                        <Badge count={badgeFor(item.href)} />
                      </span>
                      <span className="max-w-full truncate">{item.label}</span>
                    </Link>
                  )
                })}
              </div>
            )}
            <div className="flex gap-2">
              <button type="button" onClick={openProfile} className="flex h-11 min-w-0 flex-1 items-center gap-2.5 rounded-2xl bg-slate-100 px-3.5 text-[13px] font-medium text-slate-700 active:bg-slate-200">
                <User className="h-[18px] w-[18px] shrink-0" strokeWidth={1.8} />
                <span className="truncate">{profile?.full_name || 'Профиль'}</span>
              </button>
              <button type="button" onClick={handleLogout} className="flex h-11 shrink-0 items-center gap-2 rounded-2xl bg-slate-100 px-3.5 text-[13px] font-medium text-red-500 active:bg-red-50">
                <LogOut className="h-[18px] w-[18px]" strokeWidth={1.8} />Выйти
              </button>
            </div>
            <p className="mt-2 text-center text-[10px] text-slate-400">v{APP_VERSION} · {BUILD_DATE}</p>
          </div>
        </div>
      )}

      {/* Profile sheet */}
      {profileOpen && (
        <div data-overlay className="md:hidden fixed inset-0 z-[70] flex items-end justify-center" onClick={() => !profileSaving && setProfileOpen(false)}>
          <div className="absolute inset-0 bg-black/30 backdrop-blur-sm animate-in fade-in duration-150" />
          <div
            onClick={e => e.stopPropagation()}
            className="relative w-full mx-3 mb-3 rounded-[28px] bg-gradient-to-br from-indigo-50/70 via-white/60 to-violet-50/70 backdrop-blur-[24px] backdrop-saturate-200 border border-white/60 shadow-[0_12px_40px_-4px_rgba(79,70,229,0.25),0_4px_12px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_0_rgba(255,255,255,0.8)] animate-in slide-in-from-bottom duration-200 pb-[max(0.75rem,env(safe-area-inset-bottom))] overflow-hidden"
          >
            <div className="flex items-center justify-center pt-2.5 pb-1">
              <div className="w-10 h-1 rounded-full bg-slate-300/70" />
            </div>
            <div className="flex items-center justify-between px-5 pt-3 pb-3 border-b border-white/60">
              <h3 className="text-[15px] font-bold text-slate-900 font-heading">Профиль</h3>
              <button onClick={() => !profileSaving && setProfileOpen(false)} className="w-8 h-8 rounded-full bg-white/50 active:bg-white/80 flex items-center justify-center transition-colors">
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>

            <div className="px-5 py-4 space-y-3.5">
              {/* Avatar + role */}
              <div className="flex items-center gap-3 pb-2">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-white text-[16px] font-bold shrink-0">
                  {(profileDraft.full_name || profile?.email || '?').split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2)}
                </div>
                <div className="min-w-0">
                  <p className="text-[14px] font-bold text-slate-900 truncate">{profileDraft.full_name || profile?.email || 'Без имени'}</p>
                  <p className="text-[11px] text-slate-500 truncate">{profile?.email}</p>
                  {profile?.role && (
                    <Chip className="mt-1">
                      {profile.role === 'admin' ? 'Администратор' : profile.role === 'manager' ? 'Менеджер' : profile.role === 'accountant' ? 'Бухгалтер' : profile.role === 'declarant' ? 'Декларант' : profile.role === 'auto' ? 'Авто' : 'Клиент'}
                    </Chip>
                  )}
                </div>
              </div>

              <div>
                <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Имя</label>
                <input
                  type="text"
                  value={profileDraft.full_name}
                  onChange={e => setProfileDraft(d => ({ ...d, full_name: e.target.value }))}
                  className="mt-1 w-full h-10 rounded-xl border border-white/80 bg-white/70 backdrop-blur-sm px-3 text-[13px] text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-300 focus:bg-white"
                  placeholder="Иван Иванов"
                />
              </div>
              <div>
                <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Телефон</label>
                <input
                  type="tel"
                  value={profileDraft.phone}
                  onChange={e => setProfileDraft(d => ({ ...d, phone: e.target.value }))}
                  className="mt-1 w-full h-10 rounded-xl border border-white/80 bg-white/70 backdrop-blur-sm px-3 text-[13px] text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-300 focus:bg-white"
                  placeholder="+7 900 000 00 00"
                />
              </div>
              {/* Linking happens in the bot: the link carries a one-time token, the bot writes the Telegram id to the profile. */}
              <div>
                <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Telegram</p>
                <div className="mt-1 flex h-10 items-center gap-2 rounded-xl border border-white/80 bg-white/70 pl-3 pr-1.5 backdrop-blur-sm">
                  <Send className={cn('h-4 w-4 shrink-0', tgLinked ? 'text-emerald-600' : 'text-slate-400')} />
                  <span className="min-w-0 flex-1 truncate text-[13px] text-slate-800">{tgLinked ? 'Привязан' : tgWaiting ? 'Ждём привязки в боте' : tgLinked === null ? 'Проверяем…' : 'Не привязан'}</span>
                  {tgLinked === true && <button type="button" onClick={unlinkTelegram} className="h-7 shrink-0 rounded-lg px-2.5 text-[12px] font-medium text-slate-500 active:bg-white">Отвязать</button>}
                  {tgLinked === false && !tgWaiting && <a href="/api/telegram/link" target="_blank" rel="noopener" onClick={() => setTgWaiting(true)} className="flex h-7 shrink-0 items-center rounded-lg bg-slate-900 px-2.5 text-[12px] font-medium text-white active:bg-slate-800">Привязать</a>}
                  {tgLinked === false && tgWaiting && profile && <button type="button" onClick={() => loadTelegram(profile.id)} className="h-7 shrink-0 rounded-lg bg-slate-900 px-2.5 text-[12px] font-medium text-white active:bg-slate-800">Проверить</button>}
                </div>
                {tgLinked === false && <p className="mt-1 text-[11px] text-slate-500">Откроется бот — нажмите в нём «Старт». Ссылка действует 10 минут.</p>}
              </div>
            </div>

            <div className="px-5 pb-4 pt-2 flex items-center gap-2">
              <button
                onClick={() => !profileSaving && setProfileOpen(false)}
                disabled={profileSaving}
                className="flex-1 h-10 rounded-xl border border-white/80 bg-white/60 text-slate-600 text-[13px] font-medium active:bg-white/90 disabled:opacity-50 transition-colors"
              >
                Отмена
              </button>
              <button
                onClick={saveProfile}
                disabled={profileSaving}
                className="flex-1 h-10 rounded-xl bg-indigo-600 text-white text-[13px] font-semibold active:bg-indigo-700 disabled:opacity-50 flex items-center justify-center gap-1.5 shadow-md shadow-indigo-500/25"
              >
                <Save className="w-3.5 h-3.5" />
                {profileSaving ? 'Сохранение...' : 'Сохранить'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

const tabCls = (active: boolean) => cn('flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-2xl py-1.5 text-[10px] font-medium transition-colors active:bg-slate-100',
  active ? 'text-indigo-600' : 'text-slate-500')

function Badge({ count }: { count: number }) {
  if (count <= 0) return null
  return <span className="absolute -right-2 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white ring-2 ring-white">{count > 9 ? '9+' : count}</span>
}
