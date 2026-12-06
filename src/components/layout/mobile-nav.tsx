'use client'

import { clearCachedState } from '@/lib/useCachedState'
import { confirmDialog } from '@/components/confirm-dialog'
import { useState, useEffect } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import {
  LayoutGrid, Ship, Users, CheckSquare, MessageSquare,
  Menu as MenuIcon, X, BarChart3, Truck, Wallet, FileText,
  Shield, Settings, LogOut, User, Save, ClipboardList, Kanban, Tag, Send, Stamp, Workflow } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useProfile } from '@/lib/useProfile'
import { cn } from '@/lib/utils'
import { APP_VERSION, BUILD_DATE } from '@/lib/version'
import { ROLE_ALLOWED } from '@/components/layout/sidebar'

const items = [
  { href: '/dashboard', label: 'Обзор', icon: LayoutGrid },
  { href: '/dashboard/shipments', label: 'Перевозки', icon: Ship },
  { href: '/dashboard/tasks', label: 'Задачи', icon: CheckSquare },
  { href: '/dashboard/documents', label: 'Документы', icon: FileText },
  { href: '/dashboard/messages', label: 'Чат', icon: MessageSquare },
]

const menuSections = [
  {
    label: 'Разделы',
    items: [
      { href: '/dashboard/process', label: 'Процесс', icon: Workflow },
      { href: '/dashboard/pipeline', label: 'Воронка', icon: Kanban },
      { href: '/dashboard/customs', label: 'Таможня', icon: Stamp },
      { href: '/dashboard/auto', label: 'Авто', icon: Truck },
      { href: '/dashboard/packing', label: 'Списки', icon: ClipboardList },
      { href: '/dashboard/clients', label: 'Клиенты', icon: Users },
      { href: '/dashboard/carriers', label: 'Перевозчики', icon: Truck },
      { href: '/dashboard/prices', label: 'Цены', icon: Tag },
      { href: '/dashboard/finance', label: 'Финансы', icon: Wallet },
      { href: '/dashboard/reports', label: 'Отчёты', icon: BarChart3 },
    ],
  },
]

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
  const linkFor = (href: string) => href === '/dashboard/messages' && hasRole('admin', 'manager') ? '/dashboard/crm' : href
  // Brokers (declarant), «Авто» and the accountant see only their sections, as in the sidebar. ponytail: other roles keep the full phone menu.
  const narrow = profile?.role === 'declarant' || profile?.role === 'auto' || profile?.role === 'accountant' ? ROLE_ALLOWED[profile.role] : null
  const canSee = (href: string) => !narrow || narrow.includes(href)
  const isActive = (href: string) => {
    if (href === '/dashboard') return pathname === '/dashboard'
    if (href === '/dashboard/messages' && pathname.startsWith('/dashboard/crm')) return true
    if (href === '/dashboard/pipeline' && pathname.startsWith('/dashboard/next')) return true
    return pathname.startsWith(href)
  }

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
        <div className="flex items-center justify-around px-1.5 py-2">
          {items.filter(i => canSee(i.href)).map((item) => {
            const active = isActive(item.href)
            return (
              <Link
                key={item.href}
                href={linkFor(item.href)}
                aria-label={item.href === '/dashboard/messages' && !hasRole('admin', 'manager') ? 'Команда' : item.label}
                className="group flex items-center justify-center px-1.5 py-0.5 transition-all min-w-[44px]"
              >
                <div className={cn(
                  'w-10 h-10 rounded-xl flex items-center justify-center transition-all duration-200 relative',
                  active
                    ? 'bg-indigo-600 shadow-md shadow-indigo-500/25'
                    : 'group-active:bg-slate-100 group-active:scale-95'
                )}>
                  <item.icon
                    className={cn('w-[19px] h-[19px] transition-colors', active ? 'text-white' : 'text-slate-500')}
                    strokeWidth={active ? 2.4 : 1.8}
                  />
                  {item.href === '/dashboard/messages' && unreadCount > 0 && (
                    <span className={cn(
                      'absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full text-white text-[9px] font-bold flex items-center justify-center ring-2 ring-white',
                      active ? 'bg-rose-500' : 'bg-indigo-500'
                    )}>{unreadCount > 9 ? '9+' : unreadCount}</span>
                  )}
                  {item.href === '/dashboard/tasks' && taskCount > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-white text-[9px] font-bold flex items-center justify-center ring-2 ring-white">{taskCount > 9 ? '9+' : taskCount}</span>
                  )}
                </div>
              </Link>
            )
          })}

          {/* Menu button */}
          <button
            onClick={() => setMenuOpen(true)}
            aria-label="Меню"
            className="group flex items-center justify-center px-1.5 py-0.5 transition-all min-w-[44px]"
          >
            <div className={cn(
              'w-10 h-10 rounded-xl flex items-center justify-center transition-all duration-200',
              menuOpen
                ? 'bg-indigo-600 shadow-md shadow-indigo-500/25'
                : 'group-active:bg-slate-100 group-active:scale-95'
            )}>
              <MenuIcon
                className={cn('w-[19px] h-[19px] transition-colors', menuOpen ? 'text-white' : 'text-slate-500')}
                strokeWidth={menuOpen ? 2.4 : 1.8}
              />
            </div>
          </button>
        </div>
      </nav>

      {/* Bottom sheet menu */}
      {menuOpen && (
        <div data-overlay className="md:hidden fixed inset-0 z-[60]" onClick={() => setMenuOpen(false)}>
          <div className="absolute inset-0 bg-black/30 backdrop-blur-sm animate-in fade-in duration-150" />
          <div
            className="absolute bottom-3 left-3 right-3 rounded-[28px] bg-gradient-to-br from-indigo-50/70 via-white/60 to-violet-50/70 backdrop-blur-[24px] backdrop-saturate-200 border border-white/60 shadow-[0_12px_40px_-4px_rgba(79,70,229,0.25),0_4px_12px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_0_rgba(255,255,255,0.8),inset_0_-1px_0_0_rgba(255,255,255,0.2)] animate-in slide-in-from-bottom duration-200 pb-[max(0.75rem,env(safe-area-inset-bottom))] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-center pt-2.5 pb-1">
              <div className="w-10 h-1 rounded-full bg-slate-300/70" />
            </div>
            <div className="flex items-center justify-between px-5 pb-3 pt-1">
              <h3 className="text-[15px] font-bold text-slate-900 font-heading">Меню</h3>
              <button onClick={() => setMenuOpen(false)} className="w-8 h-8 rounded-full bg-white/50 active:bg-white/80 flex items-center justify-center transition-colors">
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>

            <div className="px-3 pb-2">
              {menuSections.map((section) => (
                <div key={section.label} className="mb-2">
                  <p className="px-3 py-1.5 text-[11px] uppercase tracking-[0.1em] text-slate-400 font-semibold">{section.label}</p>
                  <div className="space-y-0.5">
                    {section.items.filter(item => canSee(item.href) && (item.href !== '/dashboard/packing' || hasRole('admin', 'manager', 'declarant'))).map((item) => {
                      const active = isActive(item.href)
                      return (
                        <Link
                          key={item.href}
                          href={linkFor(item.href)}
                          onClick={() => setMenuOpen(false)}
                          className={cn(
                            'flex items-center gap-3 px-3 py-2.5 rounded-2xl text-[14px] transition-colors',
                            active
                              ? 'bg-indigo-500/15 text-indigo-600 font-semibold shadow-sm shadow-indigo-500/10'
                              : 'text-slate-700 active:bg-white/60 font-medium'
                          )}
                        >
                          <item.icon className="w-[18px] h-[18px] shrink-0" strokeWidth={active ? 2.2 : 1.8} />
                          <span>{item.label}</span>
                        </Link>
                      )
                    })}
                  </div>
                </div>
              ))}

              {hasRole('admin') && (
                <div className="mb-2">
                  <p className="px-3 py-1.5 text-[11px] uppercase tracking-[0.1em] text-slate-400 font-semibold">Управление</p>
                  <div className="space-y-0.5">
                    <Link
                      href="/dashboard/admin"
                      onClick={() => setMenuOpen(false)}
                      className={cn(
                        'flex items-center gap-3 px-3 py-2.5 rounded-xl text-[14px] transition-colors',
                        isActive('/dashboard/admin')
                          ? 'bg-indigo-50 text-indigo-600 font-semibold'
                          : 'text-slate-700 active:bg-slate-100 font-medium'
                      )}
                    >
                      <Shield className="w-[18px] h-[18px] shrink-0" strokeWidth={isActive('/dashboard/admin') ? 2.2 : 1.8} />
                      <span>Админка</span>
                    </Link>
                    <Link
                      href="/dashboard/admin/references"
                      onClick={() => setMenuOpen(false)}
                      className="flex items-center gap-3 px-3 py-2.5 rounded-2xl text-[14px] text-slate-700 active:bg-white/60 font-medium"
                    >
                      <Settings className="w-[18px] h-[18px] shrink-0" strokeWidth={1.8} />
                      <span>Справочники</span>
                    </Link>
                  </div>
                </div>
              )}

              <div className="border-t border-white/60 pt-2 mt-2 space-y-0.5">
                <button
                  onClick={openProfile}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl text-[14px] text-slate-700 active:bg-white/60 font-medium"
                >
                  <User className="w-[18px] h-[18px] shrink-0" strokeWidth={1.8} />
                  <span>Профиль</span>
                  {profile?.full_name && (
                    <span className="ml-auto text-[11px] text-slate-400 truncate max-w-[140px]">{profile.full_name}</span>
                  )}
                </button>
                <button
                  onClick={handleLogout}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl text-[14px] text-red-500 active:bg-red-500/10 font-medium"
                >
                  <LogOut className="w-[18px] h-[18px] shrink-0" strokeWidth={1.8} />
                  <span>Выйти</span>
                </button>
              </div>

              <p className="text-center text-[10px] text-slate-400 mt-3 mb-1">
                v{APP_VERSION} · {BUILD_DATE}
              </p>
            </div>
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
                    <span className="inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-500/15 text-indigo-700">
                      {profile.role === 'admin' ? 'Администратор' : profile.role === 'manager' ? 'Менеджер' : profile.role === 'accountant' ? 'Бухгалтер' : profile.role === 'declarant' ? 'Декларант' : profile.role === 'auto' ? 'Авто' : 'Клиент'}
                    </span>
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
