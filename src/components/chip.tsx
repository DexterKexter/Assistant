import type { ElementType, ReactNode } from 'react'
import { cn } from '@/lib/utils'

// The one small label used across the app (status, container size/type, flags, tags): gray, 20px high, 11px text.
// Colour is only ever the dot; no coloured backgrounds. Counters (unread badges) are not chips.
const DOT = {
  gray: 'bg-slate-400', indigo: 'bg-indigo-500', amber: 'bg-amber-500', green: 'bg-emerald-500',
  red: 'bg-red-500', blue: 'bg-blue-500', violet: 'bg-violet-500', teal: 'bg-teal-500',
} as const
export type ChipTone = keyof typeof DOT

// `icon`: a small gray icon instead of the dot (attachments, the pipeline card's detail line).
// `dark`: black with white text — the one figure that must stand out on a card (pipeline: total days on the way).
export function Chip({ tone, icon: Icon, mono, dark, title, className, children }: { tone?: ChipTone; icon?: ElementType; mono?: boolean; dark?: boolean; title?: string; className?: string; children: ReactNode }) {
  return (
    <span title={title} className={cn('inline-flex h-5 max-w-full shrink-0 items-center gap-1.5 rounded-md bg-slate-100 px-1.5 text-[11px] font-medium leading-none text-slate-700', mono && 'font-mono', dark && 'bg-slate-900 text-white', className)}>
      {Icon && <Icon aria-hidden="true" className="size-3 shrink-0 text-slate-400" />}
      {tone && <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full', DOT[tone])} />}
      <span className="truncate">{children}</span>
    </span>
  )
}

// Container type colour, the same everywhere a type is shown.
const TYPE_TONE: Record<string, ChipTone> = { 'Выкупной': 'amber', 'Возвратный': 'green', 'Собственный': 'blue', 'Малшы': 'violet', 'Sinorail': 'teal' }
export const containerTypeTone = (type: string | null | undefined): ChipTone =>
  TYPE_TONE[type ?? ''] ?? 'gray'
// The same tone as a hex (the container picture) and as a filled picker button: one map, no per-page colours.
const TONE_HEX: Record<ChipTone, string> = {
  gray: '#94a3b8', indigo: '#6366f1', amber: '#f59e0b', green: '#10b981', red: '#ef4444', blue: '#3b82f6', violet: '#8b5cf6', teal: '#14b8a6',
}
const TONE_SOLID: Record<ChipTone, string> = {
  gray: 'bg-slate-400 text-white border-slate-400', indigo: 'bg-indigo-500 text-white border-indigo-500', amber: 'bg-amber-500 text-white border-amber-500',
  green: 'bg-emerald-500 text-white border-emerald-500', red: 'bg-red-500 text-white border-red-500', blue: 'bg-blue-500 text-white border-blue-500',
  violet: 'bg-violet-500 text-white border-violet-500', teal: 'bg-teal-500 text-white border-teal-500',
}
export const containerTypeColor = (type: string | null | undefined) => TONE_HEX[containerTypeTone(type)]
export const containerTypeActiveCls = (type: string | null | undefined) => TONE_SOLID[containerTypeTone(type)]
