'use client'

import { createElement, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { ArrowLeft, Coins, TrendingUp, TrendingDown, ReceiptText } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { PageHeader } from '@/components/page-header'
import { StatCard } from '@/components/stat-card'
import { FilterBar, FilterTabs, SearchInput } from '@/components/filter-bar'
import { OperationPopup } from '@/components/operation-popup'
import { MonthlyChart, OperationRows, OP_COLS, booked, type OpRow } from '@/components/operation-list'
import { maskNumber, money, type Account } from '@/lib/accounts'
import { accountIcon } from '@/lib/account-icons'

// One account: balance, money in and out, monthly chart and its operations.
export default function AccountPage() {
  const { id } = useParams<{ id: string }>()
  const [account, setAccount] = useState<Account | null | undefined>(undefined)
  const [icon, setIcon] = useState<string>()
  const [rows, setRows] = useState<OpRow[]>([])
  const [filter, setFilter] = useState<'all' | 'income' | 'expense'>('all')
  const [search, setSearch] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const db = createClient()
    Promise.all([
      db.from('accounts').select('*').eq('id', id).maybeSingle(),
      db.from('transactions').select(OP_COLS).eq('account_id', id).order('date', { ascending: false }).order('created_at', { ascending: false }),
    ]).then(async ([a, t]) => {
      setAccount((a.data as Account) ?? null)
      setRows((t.data as unknown as OpRow[]) ?? [])
      if (a.data) setIcon((await db.from('account_types').select('icon').eq('name', a.data.kind).maybeSingle()).data?.icon)
    })
  }, [id, reload])

  const back = <Link href="/dashboard/finance/accounts" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-slate-500 hover:text-slate-800"><ArrowLeft className="h-4 w-4" /> Счета</Link>
  if (account === undefined) return <div className="space-y-4">{back}<div className="skeleton h-40 w-full rounded-2xl" /></div>
  if (account === null) return <div className="space-y-4">{back}<p className="py-14 text-center text-[14px] text-slate-500">Счёт не найден</p></div>

  let inc = 0, exp = 0
  for (const t of rows) { const v = booked(t).value; if (t.type === 'expense') exp += v; else inc += v }
  const balance = Number(account.balance) + inc - exp
  const q = search.trim().toLowerCase()
  const visible = rows.filter(t => (filter === 'all' || t.type === filter) &&
    (!q || [t.counterparty, t.client?.name, t.description, t.category].some(v => v?.toLowerCase().includes(q))))

  return (
    <div className="space-y-5 pb-6">
      {back}
      <PageHeader title={<span className="inline-flex items-center gap-2.5"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100">{createElement(accountIcon(icon), { className: 'h-4 w-4 text-slate-600' })}</span>{account.name}</span>}
        subtitle={[account.kind, account.bank, maskNumber(account.number), account.currency, account.archived_at && 'в архиве'].filter(Boolean).join(' · ')} />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard icon={Coins} label="Остаток" value={money(balance, account.currency)} hint={Number(account.balance) ? `начальный ${money(account.balance, account.currency)}` : undefined} />
        <StatCard icon={TrendingUp} label="Приход" value={money(inc, account.currency)} />
        <StatCard icon={TrendingDown} label="Расход" value={money(exp, account.currency)} />
        <StatCard icon={ReceiptText} label="Операций" value={rows.length} />
      </div>

      <MonthlyChart rows={rows} currency={account.currency} />

      <div className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white">
        <FilterBar className="border-b border-slate-100 px-4 py-3">
          <FilterTabs label="Тип операции" value={filter} onChange={setFilter} options={[
            { key: 'all', label: 'Все', count: rows.length },
            { key: 'income', label: 'Приходы', count: rows.filter(t => t.type !== 'expense').length },
            { key: 'expense', label: 'Расходы', count: rows.filter(t => t.type === 'expense').length },
          ]} />
          <SearchInput value={search} onChange={setSearch} placeholder="Контрагент, категория, описание" />
        </FilterBar>
        {visible.length ? <OperationRows rows={visible} onOpen={setOpenId} /> : <p className="px-6 py-14 text-center text-[14px] font-medium text-slate-500">{q ? 'Ничего не найдено' : 'Операций пока нет'}</p>}
      </div>
      {openId && <OperationPopup id={openId} onClose={() => setOpenId(null)} onChanged={() => setReload(r => r + 1)} />}
    </div>
  )
}
