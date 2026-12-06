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
export function Chip({ tone, icon: Icon, mono, title, className, children }: { tone?: ChipTone; icon?: ElementType; mono?: boolean; title?: string; className?: string; children: ReactNode }) {
  return (
    <span title={title} className={cn('inline-flex h-5 max-w-full shrink-0 items-center gap-1.5 rounded-md bg-slate-100 px-1.5 text-[11px] font-medium leading-none text-slate-700', mono && 'font-mono', className)}>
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
