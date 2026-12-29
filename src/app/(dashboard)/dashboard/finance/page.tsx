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
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { AccountPicker, MoneyAmount, MoneyCurrencyTag, MoneyDetails, MoneyFooter, MoneyTextRow, moneyLabelCls, uploadReceipts } from '@/components/money-dialog'
import { SearchableSelect } from '@/components/searchable-select'
import Link from 'next/link'
import { Plus, Users } from 'lucide-react'
import { TRANSACTION_CATEGORIES, type Client, type Shipment } from '@/types/database'
import { StatCard } from '@/components/stat-card'
import { PageHeader, PageAction, PageActionLink } from '@/components/page-header'
import { FilterBar, FilterTabs, SearchInput } from '@/components/filter-bar'
import { money, withMovements, type Account } from '@/lib/accounts'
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
  const blank = { type: 'income' as 'income' | 'expense', amount: '', account_id: '', description: '', category: '', client_id: '', shipment_id: '', date: new Date().toLocaleDateString('sv-SE') }
  const [form, setForm] = useState(blank)
  const [files, setFiles] = useState<File[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const set = (k: keyof typeof blank) => (v: string) => { setError(''); setForm(f => ({ ...f, [k]: v })) }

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
      supabase.from('shipments').select('id, container_number').not('container_number', 'is', null).neq('container_number', '').order('container_number', { ascending: false }).limit(500),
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

  // The amount is typed in the account's own currency, so no rate is asked here.
  const account = accounts.find(a => a.id === form.account_id), amount = Number(form.amount)
  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault()
    if (saving) return
    if (!account) return setError(form.type === 'income' ? 'Выберите, на какой счёт пришли деньги' : 'Выберите, с какого счёта ушли деньги')
    setSaving(true)
    const urls = await uploadReceipts(supabase, 'operations', files)
    if (typeof urls === 'string') { setSaving(false); return setError(urls) }
    const { data: { user } } = await supabase.auth.getUser()
    const { error } = await supabase.from('transactions').insert({
      type: form.type, amount, currency: account.currency, account_id: account.id, account_amount: amount, date: form.date,
      description: form.description.trim() || null, category: form.category || null,
      client_id: form.client_id || null, shipment_id: form.shipment_id || null, files: urls, created_by: user?.id ?? null,
    })
    setSaving(false)
    if (error) return setError('Не удалось записать: ' + error.message)
    setForm(blank); setFiles([])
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
          <DialogContent className="gap-0 p-0 sm:max-w-[460px]">
            <DialogHeader className="gap-1 px-5 pb-4 pt-5">
              <DialogTitle className="font-heading text-[18px] font-bold leading-tight text-slate-900">Новая операция</DialogTitle>
              <DialogDescription className="text-[13px] text-slate-500">Приход или расход по счёту</DialogDescription>
            </DialogHeader>
            <form onSubmit={handleAdd} className="min-w-0">
              <div className="max-h-[70vh] space-y-5 overflow-y-auto px-5 pb-5">
                <div className="[&>div]:w-full [&_button]:flex-1 [&_button]:justify-center">
                  <FilterTabs label="Тип" value={form.type} onChange={set('type')} options={[{ key: 'income', label: 'Приход' }, { key: 'expense', label: 'Расход' }]} />
                </div>
                <MoneyAmount label="Сумма" value={form.amount} onChange={set('amount')} currency={<MoneyCurrencyTag code={account?.currency ?? '—'} />}
                  side={account && <>на счёте <span className="font-semibold tabular-nums text-slate-900">{money(account.balance, account.currency)}</span></>} />
                <AccountPicker label={form.type === 'income' ? 'На какой счёт' : 'С какого счёта'} accounts={accounts} value={form.account_id} onChange={set('account_id')} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2"><span className={moneyLabelCls}>Категория</span><SearchableSelect placeholder="Не выбрана" options={TRANSACTION_CATEGORIES.map(c => ({ value: c, label: c }))} value={form.category} onChange={set('category')} /></div>
                  <div><span className={moneyLabelCls}>Клиент</span><SearchableSelect placeholder="Не выбран" options={clients.map(c => ({ value: c.id, label: c.name }))} value={form.client_id} onChange={set('client_id')} /></div>
                  <div><span className={moneyLabelCls}>Контейнер</span><SearchableSelect placeholder="Не выбран" options={shipments.map(c => ({ value: c.id, label: c.container_number! }))} value={form.shipment_id} onChange={set('shipment_id')} /></div>
                </div>
                <MoneyDetails date={form.date} onDate={set('date')} files={files} onFiles={setFiles}>
                  <MoneyTextRow label="За что" value={form.description} onChange={set('description')} placeholder="необязательно" />
                </MoneyDetails>
                {error && <p role="alert" className="text-[13px] text-red-600">{error}</p>}
              </div>
              <MoneyFooter onCancel={() => setAddOpen(false)} saving={saving} label={`${form.type === 'income' ? 'Записать приход' : 'Записать расход'}${amount > 0 && account ? ' ' + money(amount, account.currency) : ''}`} />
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
