'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { OperationPopup } from '@/components/operation-popup'
import { MonthlyChart, OperationRows, OP_COLS, type OpRow as Row } from '@/components/operation-list'
import { SharePie } from '@/components/share-pie'
import { flowUsd } from '@/lib/profit'
import { createClient } from '@/lib/supabase/client'
import { FinanceTabs } from '@/components/finance-tabs'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import Link from 'next/link'
import { Plus, Users } from 'lucide-react'
import { TRANSACTION_CATEGORIES, type Client, type Shipment } from '@/types/database'
import { StatCard } from '@/components/stat-card'
import { PageHeader, PageAction, PageActionLink } from '@/components/page-header'
import { FilterBar, FilterTabs, SearchInput } from '@/components/filter-bar'
import { CURRENCIES, money, withMovements, type Account } from '@/lib/accounts'
import { accountIcon } from '@/lib/account-icons'

export default function FinancePage() {
  const router = useRouter()
  const [transactions, setTransactions] = useState<Row[]>([])
  const [accounts, setAccounts] = useState<Account[]>([]) // open accounts with their current balance
  const [icons, setIcons] = useState<Record<string, string>>({}) // account type → icon
  const [search, setSearch] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const [clients, setClients] = useState<Pick<Client, 'id' | 'name'>[]>([])
  const [shipments, setShipments] = useState<Pick<Shipment, 'id' | 'container_number'>[]>([])
  const [filter, setFilter] = useState<'all' | 'income' | 'expense'>('all')
  const [addOpen, setAddOpen] = useState(false)
  const [form, setForm] = useState({
    type: 'income' as string, amount: '', currency: 'USD', description: '',
    category: '', client_id: '', shipment_id: '', date: new Date().toISOString().split('T')[0],
  })

  const supabase = createClient()

  // Loads everything; the effect sets state in .then so the first render is not cascaded.
  const load = () => {
    const query = supabase
      .from('transactions')
      .select(OP_COLS)
      .order('date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(500) // ponytail: last 500, paginate when the history outgrows it
    return Promise.all([
      query,
      supabase.from('clients').select('id, name').order('name').limit(300),
      supabase.from('shipments').select('id, container_number').order('container_number', { ascending: false }).limit(500),
      supabase.from('accounts').select('*').is('archived_at', null).order('name'),
      supabase.from('transactions').select('account_id, type, amount, account_amount').not('account_id', 'is', null),
      supabase.from('account_types').select('name, icon'),
    ]).then(([{ data: t }, { data: c }, { data: cont }, { data: acc }, { data: moves }, { data: types }]) => {
      setAccounts(withMovements((acc ?? []) as Account[], moves ?? []))
      setIcons(Object.fromEntries((types ?? []).map(x => [x.name, x.icon])))
      setTransactions((t as unknown as Row[]) || [])
      setClients(c || [])
      setShipments(cont || [])
    })
  }

  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Charts speak dollars: every operation is turned into USD (dirhams by the peg); other currencies stay out.
  const inUsd = transactions.flatMap(t => { const v = flowUsd({ ...t, shipment_usd: null }); return v == null ? [] : [{ ...t, amount: v, currency: 'USD', account_amount: null, account: null }] })
  const shares = (type: string, name: (t: Row) => string) => [...Map.groupBy(inUsd.filter(t => t.type === type), name)].map(([n, list]) => ({ name: n, sum: list.reduce((s, t) => s + t.amount, 0) }))
  const usd = (n: number) => `$${Math.round(n).toLocaleString('ru-RU')}`
  const q = search.trim().toLowerCase()
  const visible = transactions.filter(t => (filter === 'all' || t.type === filter) &&
    (!q || [t.counterparty, t.client?.name, t.account?.name, t.description, t.category].some(v => v?.toLowerCase().includes(q))))
  const count = (type: string) => transactions.filter(t => t.type === type).length

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault()
    await supabase.from('transactions').insert({
      ...form,
      amount: parseFloat(form.amount),
      client_id: form.client_id || null,
      shipment_id: form.shipment_id || null,
    })
    setForm({ type: 'income', amount: '', currency: 'USD', description: '', category: '', client_id: '', shipment_id: '', date: new Date().toISOString().split('T')[0] })
    setAddOpen(false)
    load()
  }

  return (
    <div className="space-y-5 pb-6">
      <FinanceTabs />
      <PageHeader title="Финансы">
        <PageActionLink href="/dashboard/finance/counterparties" icon={Users}>Контрагенты</PageActionLink>
        <Dialog open={addOpen} onOpenChange={setAddOpen}>
          <DialogTrigger render={<PageAction icon={Plus}>Новая операция</PageAction>} />
          <DialogContent>
            <DialogHeader><DialogTitle>Новая транзакция</DialogTitle></DialogHeader>
            <form onSubmit={handleAdd} className="space-y-3">
              <div><Label>Тип</Label>
                <Select value={form.type} onValueChange={(v: string | null) => v && setForm({ ...form, type: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="income">Доход</SelectItem><SelectItem value="expense">Расход</SelectItem></SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><Label>Сумма *</Label><Input type="number" required value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></div>
                <div><Label>Валюта</Label>
                  <Select value={form.currency} onValueChange={(v: string | null) => v && setForm({ ...form, currency: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{CURRENCIES.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </div>
              <div><Label>Описание</Label><Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
              <div><Label>Категория</Label>
                <Select value={form.category} onValueChange={(v: string | null) => v && setForm({ ...form, category: v })}>
                  <SelectTrigger><SelectValue placeholder="Выберите" /></SelectTrigger>
                  <SelectContent>{TRANSACTION_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div><Label>Клиент</Label>
                <Select value={form.client_id} onValueChange={(v: string | null) => v && setForm({ ...form, client_id: v })}>
                  <SelectTrigger><SelectValue placeholder="Выберите" /></SelectTrigger>
                  <SelectContent>{clients.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div><Label>Контейнер</Label>
                <Select value={form.shipment_id} onValueChange={(v: string | null) => v && setForm({ ...form, shipment_id: v })}>
                  <SelectTrigger><SelectValue placeholder="Выберите" /></SelectTrigger>
                  <SelectContent>{shipments.map((c) => <SelectItem key={c.id} value={c.id}>{c.container_number}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div><Label>Дата</Label><Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></div>
              <Button type="submit" className="w-full">Создать</Button>
            </form>
          </DialogContent>
        </Dialog>
      </PageHeader>

      {/* The accounts and what is on each now; a click opens the account with its operations. */}
      {accounts.length > 0 && (
        <section className="space-y-2">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[13px] font-semibold text-slate-900">Счета</h2>
            <Link href="/dashboard/finance/accounts" className="text-[13px] font-medium text-slate-500 hover:text-slate-900">Все счета</Link>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {accounts.map(a => (
              <StatCard key={a.id} icon={accountIcon(icons[a.kind])} label={a.name} value={money(a.balance, a.currency)} onClick={() => router.push(`/dashboard/finance/accounts/${a.id}`)} />
            ))}
          </div>
        </section>
      )}

      {/* The picture of the money: by month, who pays us, what we spend on. */}
      {transactions.length > 0 && (
        <section className="space-y-3 rounded-2xl bg-slate-100 p-3">
          <h2 className="px-1 pt-1 text-[13px] font-semibold text-slate-900">Приходы и расходы</h2>
          <MonthlyChart rows={inUsd} currency="USD" />
          <div className="grid gap-3 lg:grid-cols-2">
            <SharePie title="Приходы: от кого" rows={shares('income', t => t.counterparty || t.client?.name || 'Без названия')} empty="Приходов пока нет" format={usd} />
            <SharePie title="Расходы по категориям" rows={shares('expense', t => t.category || 'Без категории')} empty="Расходов пока нет" format={usd} />
          </div>
        </section>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white">
        <FilterBar className="border-b border-slate-100 px-4 py-3">
          <FilterTabs label="Тип операции" value={filter} onChange={setFilter} options={[
            { key: 'all', label: 'Все', count: transactions.length },
            { key: 'income', label: 'Приходы', count: count('income') },
            { key: 'expense', label: 'Расходы', count: count('expense') },
          ]} />
          <SearchInput value={search} onChange={setSearch} placeholder="Контрагент, счёт, описание" />
        </FilterBar>

        {visible.length === 0 ? (
          <p className="px-6 py-14 text-center text-[14px] font-medium text-slate-500">{q ? 'Ничего не найдено' : 'Операций пока нет'}</p>
        ) : (
          <OperationRows rows={visible} onOpen={setOpenId} />
        )}
      </div>
      {openId && <OperationPopup id={openId} onClose={() => setOpenId(null)} onChanged={load} />}
    </div>
  )
}
