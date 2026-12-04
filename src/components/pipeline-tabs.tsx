'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'

// «Воронка» and «Что дальше» are one menu item: two views of the same work, switched here.
const TABS = [{ href: '/dashboard/pipeline', label: 'Воронка' }, { href: '/dashboard/next', label: 'Что дальше' }]

export function PipelineTabs() {
  const pathname = usePathname()
  return (
    <div className="flex gap-5 border-b border-slate-200/70">
      {TABS.map(t => (
        <Link key={t.href} href={t.href}
          className={cn('-mb-px border-b-2 pb-2.5 text-[13px]', pathname === t.href ? 'border-slate-900 font-semibold text-slate-900' : 'border-transparent font-medium text-slate-400 hover:text-slate-700')}>
          {t.label}
        </Link>
      ))}
    </div>
  )
}
