'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useState } from 'react'
import { OperationPopup } from '@/components/operation-popup'
import { OperationRows, OP_COLS, booked, type OpRow as Row } from '@/components/operation-list'
import { createClient } from '@/lib/supabase/client'
import { FinanceTabs } from '@/components/finance-tabs'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Plus, Coins, ReceiptText } from 'lucide-react'
import { TRANSACTION_CATEGORIES, type Client, type Shipment } from '@/types/database'
import { StatCard } from '@/components/stat-card'
import { PageHeader, PageAction } from '@/components/page-header'
import { FilterBar, FilterTabs, SearchInput } from '@/components/filter-bar'
import { CURRENCIES, money } from '@/lib/accounts'

export default function FinancePage() {
  const [transactions, setTransactions] = useState<Row[]>([])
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
    ]).then(([{ data: t }, { data: c }, { data: cont }]) => {
      setTransactions((t as unknown as Row[]) || [])
      setClients(c || [])
      setShipments(cont || [])
    })
  }

  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Never converted: one net figure per currency, incomes and expenses as the hint.
  const totals = new Map<string, { inc: number; exp: number }>()
  for (const t of transactions) {
    const { value, currency } = booked(t)
    const x = totals.get(currency) ?? { inc: 0, exp: 0 }
    if (t.type === 'expense') x.exp += value; else x.inc += value
    totals.set(currency, x)
  }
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

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[...totals].map(([currency, x]) => (
          <StatCard key={currency} icon={Coins} label={`Итого · ${currency}`} value={money(x.inc - x.exp, currency)}
            hint={`+${money(x.inc, currency)} · −${money(x.exp, currency)}`} />
        ))}
        <StatCard icon={ReceiptText} label="Операций" value={transactions.length} />
      </div>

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
