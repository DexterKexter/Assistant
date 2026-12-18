'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { useProfile } from '@/lib/useProfile'
import { cn } from '@/lib/utils'

// Sub-pages of "Финансы". «Растаможка» only for the people in customs_access (checked in the database).
// «Счета» and «Контрагенты» open from the «Операции» page (account tiles and header buttons), so they light its tab.
const TABS = [{ href: '/dashboard/finance', label: 'Операции' }, { href: '/dashboard/finance/shipments', label: 'Перевозки' }, { href: '/dashboard/finance/suppliers', label: 'Поставщики' }]
// «Сводка» — the whole picture, for admins only.
const SUMMARY = { href: '/dashboard/finance/summary', label: 'Сводка' }
const PROFIT = { href: '/dashboard/finance/profit', label: 'Прибыль' }
const CUSTOMS = { href: '/dashboard/finance/customs', label: 'Растаможка' }

export function FinanceTabs() {
  const pathname = usePathname()
  const { profile } = useProfile()
  const [customs, setCustoms] = useState(false)
  useEffect(() => { createClient().rpc('can_see_customs').then(({ data }) => setCustoms(!!data)) }, [])
  return (
    <div className="flex gap-5 overflow-x-auto border-b border-slate-200/70 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {[...(profile?.role === 'admin' ? [SUMMARY, PROFIT] : []), ...TABS, ...(customs ? [CUSTOMS] : [])].map(t => (
        <Link key={t.href} href={t.href}
          className={cn('shrink-0 border-b-2 pb-2.5 text-[13px]', pathname === t.href || (t.href === '/dashboard/finance' ? /^\/dashboard\/finance\/(accounts|counterparties)(\/|$)/.test(pathname) : pathname.startsWith(`${t.href}/`)) ?'border-slate-900 font-semibold text-slate-900' : 'border-transparent font-medium text-slate-400 hover:text-slate-700')}>
          {t.label}
        </Link>
      ))}
    </div>
  )
}
