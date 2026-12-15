'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, Save, Download, ExternalLink, Plus, X, Sparkles, Send, FileText, Package, User, Building2, Landmark, FileCheck2, FileDown, Clock, type LucideIcon } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { PageHeader, PageAction } from '@/components/page-header'
import { elementToPdf } from '@/lib/doc-pdf'
import { elementToWord } from '@/lib/doc-word'
import { cn, fmtDate } from '@/lib/utils'
import { SearchableSelect } from '@/components/searchable-select'
import { contractMissing, contractStage, editedNote, isOurUnsigned, UNSIGNED_ERROR, UNSIGNED_MARK, pdfNo, amountInWords, fmtMoney, contractTotal, type ContractData, type ContractItem, type Party, type Bank } from '@/lib/contract'

const PARTY_COLS = 'legal_name, signer, signer_short, requisites'
const BANK_COLS = 'bin, iik, kbe, bank, bik'
type Ship = {
  id: string; container_number: string | null; contract: ContractData | null; contract_pdf: string | null
  cargo_description: string | null; invoice_amount: number | null; client_id: string | null; recipient_id: string | null
  packing_list: { name: string; qty: number }[] | null
  client: (Party & { name: string; address: string | null; phone: string | null }) | null
  recipient: (Party & Bank & { name: string }) | null
}
const EMPTY: Party = { legal_name: '', signer: '', signer_short: '', requisites: '' }
const NO_BANK: Bank = { bin: '', iik: '', kbe: '', bank: '', bik: '' }
// Each supplier numbers its contracts on its own and now and then starts over from 1 (Alma Invest: up to 65 in 2023,
// from 1 again in 2025), so the next number follows the supplier's contracts of the last 12 months.
// Old contracts are PDFs only, the number sits in the file name (pdfNo); generated ones keep it in contract.no.
type Numbered = { recipient_id: string | null; contract: ContractData | null; contract_pdf: string | null; departure_date: string | null; created_at: string }
const YEAR_AGO = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10)
const nextNo = (rows: Numbered[], sellerId: string | null) => String(1 + Math.max(0, ...rows
  .filter(r => (r.contract?.seller_id ?? r.recipient_id) === sellerId && (r.contract?.date ?? r.departure_date ?? r.created_at) >= YEAR_AGO)
  .map(r => Math.max(parseInt(r.contract?.no ?? '') || 0, +(pdfNo(r.contract_pdf) ?? 0))))
)
const isPdf = (url: string | null | undefined) => !!url && /\.pdf$/i.test(url.split('?')[0])
type Buyer = Party & { id: string; name: string; address: string | null }
type Seller = Party & Bank & { id: string; name: string }

type Seal = { bin: string; seal: string; sign: string } // image URLs: the supplier's stamp and the director's signature

export default function ContractPage() {
  const { id } = useParams<{ id: string }>()
  const [ship, setShip] = useState<Ship | null>(null)
  const [c, setC] = useState<ContractData | null>(null)
  const [buyer, setBuyer] = useState<Party>(EMPTY)
  const [seller, setSeller] = useState<Party>(EMPTY)
  const [bank, setBank] = useState<Bank>(NO_BANK)
  const [busy, setBusy] = useState('')
  const [buyers, setBuyers] = useState<Buyer[]>([])
  // An uploaded contract is the main one: it is shown first, the template is one click away.
  const [view, setView] = useState<'pdf' | 'doc'>('doc')
  const [note, setNote] = useState('')
  const [numbered, setNumbered] = useState<Numbered[]>([])
  const [sellers, setSellers] = useState<Seller[]>([])
  const [loadedSeal, setSeal] = useState<Seal | null>(null)
  const [missing, setMissing] = useState<string[]>([])
  const [menu, setMenu] = useState(false)
  const signedInput = useRef<HTMLInputElement>(null)
  // The supplier's stamp and signature: private bucket, staff only, <BIN>/seal.png and <BIN>/sign.png.
  useEffect(() => {
    let off = false
    const load = async () => {
      if (!bank.bin) return setSeal(null)
      const { data } = await createClient().storage.from('stamps').createSignedUrls([`${bank.bin}/seal.png`, `${bank.bin}/sign.png`], 3600)
      const [seal, sign] = (data ?? []).map(d => d.error ? null : d.signedUrl)
      if (!off) setSeal(seal && sign ? { bin: bank.bin, seal, sign } : null)
    }
    load()
    return () => { off = true }
  }, [bank.bin])
  // Right after another supplier is picked the old one's stamp is still loaded: never show it on the new supplier's contract.
  const seal = loadedSeal?.bin === bank.bin ? loadedSeal : null
  const [refs, setRefs] = useState<Record<string, string[]>>({})
  useEffect(() => {
    createClient().from('reference_items').select('category, name').in('category', ['city', 'station', 'cargo']).order('name')
      .then(({ data }) => {
        const by: Record<string, string[]> = {}
        for (const r of data ?? []) (by[r.category] ??= []).push(r.name)
        setRefs(by)
      })
  }, [])
  const ref = (cat: string) => refs[cat] ?? []
  const addRef = (category: string) => async (name: string) => {
    await createClient().from('reference_items').insert({ category, name })
    setRefs(r => ({ ...r, [category]: [...(r[category] ?? []), name] }))
  }

  useEffect(() => {
    const sb = createClient()
    Promise.all([
      sb.from('shipments').select(`id, container_number, contract, contract_pdf, cargo_description, invoice_amount, client_id, recipient_id, packing_list, client:clients(name, address, phone, ${PARTY_COLS}), recipient:recipients(name, ${PARTY_COLS}, ${BANK_COLS})`).eq('id', id).single(),
      // ponytail: every contract in one request (~700 now); page it past 1000
      sb.from('shipments').select('recipient_id, contract, contract_pdf, departure_date, created_at').or('contract.not.is.null,contract_pdf.not.is.null'),
      sb.from('clients').select(`id, name, address, ${PARTY_COLS}`).order('name'),
      sb.from('recipients').select(`id, name, ${PARTY_COLS}, ${BANK_COLS}`).order('name'),
    ]).then(([{ data }, { data: all }, { data: bs }, { data: ss }]) => {
      const s = data as unknown as Ship
      if (!s) return
      setNumbered((all ?? []) as Numbered[])
      if (isPdf(s.contract_pdf) && !s.contract) setView('pdf')
      setShip(s)
      setBuyers((bs ?? []) as Buyer[]); setSellers((ss ?? []) as Seller[])
      // A party picked earlier for this contract wins over the shipment's own client / recipient.
      const b = (bs as Buyer[] | null)?.find(x => x.id === s.contract?.buyer_id) ?? s.client
      const r = (ss as Seller[] | null)?.find(x => x.id === s.contract?.seller_id) ?? s.recipient
      setBuyer({ ...EMPTY, legal_name: b?.name ?? '', ...strip(b) })
      setSeller({ ...EMPTY, legal_name: r?.name ?? '', ...strip(r) })
      setBank({ ...NO_BANK, ...pick(r, NO_BANK) })
      if (s.contract?.buyer) setBuyer(s.contract.buyer)
      if (s.contract?.seller) setSeller(s.contract.seller)
      if (s.contract?.bank) setBank(s.contract.bank)
      // an uploaded contract keeps its own number; a new one takes the next in the supplier's series
      const no = pdfNo(s.contract_pdf) ?? nextNo((all ?? []) as Numbered[], s.contract?.seller_id ?? s.recipient_id)
      setC(s.contract ?? {
        no, inv_no: no, date: new Date().toISOString().slice(0, 10), city: 'Алматы',
        // packing list lines if any, else one line for the whole invoice amount
        items: s.packing_list?.length
          ? s.packing_list.map(i => ({ name: i.name.toUpperCase(), qty: i.qty || 1, price: 0 }))
          : [{ name: (s.cargo_description || 'Автозапчасти в ассортименте').toUpperCase(), qty: 1, price: s.invoice_amount ?? 0 }],
        currency: 'RUB', // buyers are Russian companies, they pay in roubles
        address: s.client?.address ?? '', payment_days: 7, delivery_days: '20-30', with_delivery: true,
      })
    })
  }, [id])

  if (!ship || !c) return <p className="py-10 text-center text-[13px] text-slate-400">Загрузка…</p>
  const set = <K extends keyof ContractData>(k: K, v: ContractData[K]) => setC({ ...c, [k]: v })

  // «Договор № 12 — Иван Москва»: the client's name, so downloaded files tell each other apart.
  const fileName = () => [`Договор № ${c!.no}`, ship?.client?.name].filter(Boolean).join(' — ').replace(/[\\/:*?"<>|]/g, ' ')

  // Our PDF of the form as it is now, drawn from the contract on the page.
  async function makePdf() {
    setView('doc'); setBusy('pdf'); setNote('')
    await new Promise(r => setTimeout(r, 100)) // let the contract appear if the signed copy was shown
    try {
      return new File([await elementToPdf(document.getElementById('contract-doc')!, UNSIGNED_MARK)], `${fileName()}.pdf`, { type: 'application/pdf' })
    } catch (e) {
      console.error('contract pdf', e)
      setNote('Не удалось сделать PDF в этом браузере. Откройте страницу в Chrome')
      return null
    } finally { setBusy('') }
  }

  async function downloadPdf() {
    const file = await makePdf()
    if (!file) return
    const a = document.createElement('a')
    a.href = URL.createObjectURL(file); a.download = file.name; a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  }

  async function downloadWord() {
    setView('doc')
    await new Promise(r => setTimeout(r, 100)) // let the contract appear if the signed copy was shown
    const a = document.createElement('a')
    a.href = URL.createObjectURL(elementToWord(document.getElementById('contract-doc')!)); a.download = `${fileName()}.doc`; a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  }

  // One button: make the PDF, save the contract, send it to the client's WhatsApp. The phone is offered and can be corrected.
  async function createAndSend() {
    if (!ship || !complete()) return
    const phone = window.prompt(`Отправить договор № ${c!.no} клиенту в WhatsApp. Номер:`, ship.client?.phone ?? '')
    if (!phone?.trim()) return
    const file = await makePdf()
    if (!file || !(await save(file, true))) return
    setBusy('send')
    const res = await fetch(`/api/shipments/${ship.id}/contract-send`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone }) }).catch(() => null)
    const j = await res?.json().catch(() => null)
    setBusy('')
    if (!j?.ok) { setNote(`Договор сохранён, но не отправлен: ${j?.error ?? 'нет связи'}`); return }
    setShip(s => s && { ...s, contract: s.contract && { ...s.contract, sent_at: new Date().toISOString(), edited_at: null, edited_by: null } })
    setNote('Договор отправлен клиенту в WhatsApp')
  }

  function complete() {
    const m = contractMissing(c!, buyer, seller, bank)
    setMissing(m); setNote('')
    return m.length === 0
  }

  // The form, and with a file our PDF for the client to sign (draft_pdf). The shipment itself only gets the signed copy: saveSigned.
  // `resend`: saved right before sending, so the client gets this very version and nothing is marked as changed.
  async function save(file?: File, resend = false) {
    if (!ship || !c) return false
    setBusy('save'); setNote('')
    const sb = createClient()
    const prev = ship.contract
    const contract: ContractData = { ...c, buyer, seller, bank, draft_pdf: prev?.draft_pdf, sent_at: prev?.sent_at, edited_at: prev?.edited_at, edited_by: prev?.edited_by }
    // A contract already saved (or sent) and now changed stays «Ждём подпись», marked with when and by whom it was corrected.
    const terms = (x: ContractData | null | undefined) => JSON.stringify({ ...x, draft_pdf: 0, sent_at: 0, edited_at: 0, edited_by: 0 })
    if (resend) { contract.edited_at = null; contract.edited_by = null }
    else if ((prev?.draft_pdf || prev?.sent_at) && terms(contract) !== terms(prev)) {
      const { data: { user } } = await sb.auth.getUser()
      const { data: me } = user ? await sb.from('profiles').select('full_name').eq('id', user.id).maybeSingle() : { data: null }
      contract.edited_at = new Date().toISOString(); contract.edited_by = me?.full_name ?? null
    }
    let err: { message: string } | null = null
    if (file) {
      const path = `${ship.id}/files/${Date.now()}_contract_pdf_dogovor_${c.no.replace(/[^0-9A-Za-z-]/g, '-')}.pdf`
      err = (await sb.storage.from('shipment-docs').upload(path, file, { contentType: 'application/pdf' })).error
      contract.draft_pdf = sb.storage.from('shipment-docs').getPublicUrl(path).data.publicUrl
    }
    if (!err) err = (await sb.from('shipments').update({ contract }).eq('id', ship.id).select('id').single()).error
    // The cards of the client and the recipient for the next contracts; the accountant may only read those, this contract keeps its own copy.
    if (!err) await Promise.all([
      (c.buyer_id ?? ship.client_id) && sb.from('clients').update(buyer).eq('id', (c.buyer_id ?? ship.client_id)!),
      (c.seller_id ?? ship.recipient_id) && sb.from('recipients').update({ ...seller, ...bank }).eq('id', (c.seller_id ?? ship.recipient_id)!),
    ])
    setBusy('')
    if (err) { setNote(`Не сохранено: ${err.message}`); return false }
    setShip({ ...ship, contract })
    if (!file) setNote('Сохранено')
    return true
  }

  // «Сохранить»: the form and its PDF — the unsigned contract shows in the shipment's documents until the signed one replaces it.
  async function saveDraft() {
    if (!complete()) return
    const file = await makePdf()
    if (file && await save(file)) setNote('Сохранено. Неподписанный договор лежит в карточке перевозки')
  }

  // The copy the client signed and sent back: this one is attached to the shipment and closes the contract.
  async function saveSigned(file: File) {
    if (!ship) return
    if (await isOurUnsigned(file, ship.contract?.draft_pdf)) { setNote(UNSIGNED_ERROR); return }
    setBusy('signed'); setNote('')
    const sb = createClient()
    const ext = file.name.split('.').pop()?.replace(/[^0-9A-Za-z]/g, '').toLowerCase() || 'pdf'
    const path = `${ship.id}/files/${Date.now()}_contract_pdf_signed_${c!.no.replace(/[^0-9A-Za-z-]/g, '-')}.${ext}`
    const contract_pdf = sb.storage.from('shipment-docs').getPublicUrl(path).data.publicUrl
    let err: { message: string } | null = (await sb.storage.from('shipment-docs').upload(path, file, { contentType: file.type || 'application/pdf' })).error
    if (!err) err = (await sb.from('shipments').update({ contract_pdf, contract_at: new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Almaty' }) }).eq('id', ship.id).select('id').single()).error
    setBusy('')
    if (err) { setNote(`Не сохранено: ${err.message}`); return }
    setShip({ ...ship, contract_pdf })
    if (isPdf(contract_pdf)) setView('pdf')
    setNote('Подписанный договор прикреплён к перевозке')
  }

  // Read the uploaded PDF and put what it says into the form; saving stays a separate step.
  async function fillFromPdf() {
    if (!ship || !c) return
    setBusy('parse'); setNote('')
    const r = await fetch(`/api/shipments/${ship.id}/contract-parse`, { method: 'POST' })
    const d = await r.json().catch(() => ({ error: 'Не удалось прочитать договор' }))
    setBusy('')
    if (!r.ok || d.error) { setNote(d.error ?? 'Не удалось прочитать договор'); return }
    const filled = <T extends object>(o: T | null | undefined) => Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v != null && v !== '')) as Partial<T>
    const { buyer: b, seller: sl, bank: bk, items, ...rest } = d
    setC({ ...c, ...filled(rest as Partial<ContractData>), ...(items?.length ? { items } : {}) })
    setBuyer({ ...buyer, ...filled<Party>(b) })
    setSeller({ ...seller, ...filled<Party>(sl) })
    setBank({ ...bank, ...filled<Bank>(bk) })
    setView('doc')
    setNote('Данные перенесены из PDF — проверьте и нажмите «Сохранить»')
  }

  const stage = contractStage(ship)

  // Colored status pill next to the number: not sent, sent and signed must never look alike.
  const sent = ship.contract?.sent_at && fmtDate(ship.contract.sent_at.slice(0, 10))
  const [StatusIcon, statusCls, statusText] = stage === 'todo'
    ? [Send, 'bg-red-50 text-red-700 ring-red-200', 'Не отправлен']
    : stage === 'wait'
      ? [Clock, 'bg-amber-50 text-amber-800 ring-amber-200', `Ждём подпись${sent ? ` · с ${sent}` : ''}`]
      : [FileCheck2, 'bg-emerald-50 text-emerald-700 ring-emerald-200', 'Подписан']
  // Beside the number on a computer; on a phone the title row is full, so it opens the line under it.
  const status = (cls: string) => <span title={stage === 'wait' ? (sent ? `Отправлен клиенту ${sent}` : 'Сохранён, клиенту не отправлялся') : undefined} className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-lg font-sans font-semibold tracking-normal ring-1', statusCls, cls)}><StatusIcon className="size-3.5" aria-hidden="true" />{statusText}</span>

  return (
    <div className="space-y-4">
      {/* print only the document */}
      <style>{`@media print { @page { size: A4; margin: 15mm } body * { visibility: hidden } #contract-doc, #contract-doc * { visibility: visible } #contract-doc { position: absolute; inset: 0 auto auto 0; width: 100%; box-shadow: none; padding: 0 } }`}</style>
      <PageHeader title={<span className="flex items-center gap-2"><Link href="/dashboard/contracts" aria-label="Назад" className="text-slate-400 hover:text-slate-700"><ArrowLeft className="h-5 w-5" /></Link>Договор № {c.no}{status('h-7 px-2.5 text-[13px] max-sm:hidden')}</span>}
        subtitle={<span className="flex min-w-0 items-center gap-1.5">{status('h-5 px-1.5 text-[11px] sm:hidden')}<span className="truncate">{ship.container_number ?? ''} · {ship.client?.name ?? '—'}{editedNote(ship.contract) && stage === 'wait' && <span className="font-medium text-amber-700"> · {editedNote(ship.contract)}{ship.contract?.sent_at ? ', у клиента старая версия' : ''}</span>}</span></span>}>
        <input ref={signedInput} type="file" accept="application/pdf,image/*" className="hidden" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) saveSigned(f) }} />
        {/* The dark button is always the next step; the rest sit in the gray group. */}
        <div className="flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5">
          {stage === 'signed' ? <>
            <a href={ship.contract_pdf!} target="_blank" rel="noopener noreferrer" aria-label="Открыть подписанный" title="Открыть подписанный договор" className={cn('flex w-9 items-center justify-center gap-1.5 rounded-lg text-[13px] font-medium text-slate-700 sm:w-auto sm:px-3', quiet)}><ExternalLink className="h-4 w-4" /><span className="hidden sm:inline">Открыть подписанный</span></a>
            {isPdf(ship.contract_pdf) && <PageAction icon={Sparkles} variant="secondary" className={cn(quiet, 'hidden sm:flex')} onClick={fillFromPdf} disabled={!!busy} title="Заполнить форму данными из подписанного PDF">{busy === 'parse' ? 'Читаю…' : 'Заполнить из PDF'}</PageAction>}
          </> : <>
            <PageAction icon={Save} variant="secondary" className={quiet} disabled={!!busy} onClick={saveDraft} title="Сохранить и положить PDF в карточку перевозки, пока не отправлять">{busy === 'save' ? 'Сохраняю…' : 'Сохранить'}</PageAction>
            {/* One «Скачать» button, the format is picked in a small menu under it. */}
            <div className="relative">
              <PageAction icon={Download} variant="secondary" className={quiet} disabled={!!busy} onClick={() => setMenu(m => !m)} aria-expanded={menu} title="Скачать договор: PDF или Word">{busy === 'pdf' ? 'Готовлю PDF…' : 'Скачать'}</PageAction>
              {menu && <>
                <div className="fixed inset-0 z-40" onClick={() => setMenu(false)} />
                <div role="menu" className="absolute right-0 top-full z-50 mt-1.5 w-52 rounded-xl bg-white p-1 shadow-lg ring-1 ring-slate-200">
                  {([['PDF', 'Для отправки клиенту', downloadPdf], ['Word', 'Чтобы поправить текст', downloadWord]] as const).map(([l, hint, fn]) => (
                    <button key={l} type="button" role="menuitem" onClick={() => { setMenu(false); fn() }} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-slate-100">
                      <FileDown className="size-4 shrink-0 text-slate-500" aria-hidden="true" />
                      <span><span className="block text-[13px] font-medium text-slate-800">{l}</span><span className="block text-[11.5px] text-slate-500">{hint}</span></span>
                    </button>
                  ))}
                </div>
              </>}
            </div>
          </>}
          {stage === 'signed' && <PageAction icon={FileCheck2} variant="secondary" className={quiet} disabled={!!busy} onClick={() => signedInput.current?.click()} title="Договор, подписанный клиентом: PDF или фото">{busy === 'signed' ? 'Загружаю…' : 'Заменить подписанный'}</PageAction>}
        </div>
        {stage === 'wait' && <PageAction icon={FileCheck2} className="sm:px-4" disabled={!!busy} onClick={() => signedInput.current?.click()} title="Договор, подписанный клиентом: PDF или фото">{busy === 'signed' ? 'Загружаю…' : 'Загрузить подписанный'}</PageAction>}
        {stage === 'todo' && <PageAction icon={Send} className="sm:px-4" disabled={!!busy} onClick={createAndSend} title="Сделать PDF и отправить клиенту в WhatsApp">{busy === 'pdf' ? 'Готовлю PDF…' : busy === 'send' ? 'Отправляю…' : 'Создать и отправить'}</PageAction>}
      </PageHeader>

      {missing.length > 0 && <p role="alert" className="text-[13px] font-medium text-red-600">Не хватает: {missing.join(', ')}</p>}
      {note && <p role="status" className="text-[13px] text-slate-600">{note}</p>}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="space-y-4">
          <Card title="Договор" icon={FileText}>
            <div className="grid grid-cols-2 gap-2">
              <F label="Номер"><input value={c.no} onChange={e => set('no', e.target.value)} className={inp} /></F>
              <F label="Дата"><input type="date" value={c.date} onChange={e => set('date', e.target.value)} className={inp} /></F>
            </div>
            <F label="Город"><Pick list={ref('city')} value={c.city} onChange={v => set('city', v)} onCreate={addRef('city')} /></F>
          </Card>
          <Card title="Спецификация" icon={Package}>
            <div className="grid grid-cols-[minmax(0,1fr)_56px_88px_24px] gap-1.5 text-[12px] font-medium text-slate-600"><span>Товар</span><span>Кол-во</span><span>Цена</span></div>
            {c.items.map((it, i) => {
              const upd = (p: Partial<ContractItem>) => set('items', c.items.map((x, j) => j === i ? { ...x, ...p } : x))
              return (
                <div key={i} className="grid grid-cols-[minmax(0,1fr)_56px_88px_24px] items-center gap-1.5">
                  <Pick list={ref('cargo').map(n => n.toUpperCase())} value={it.name} onChange={v => upd({ name: v.toUpperCase() })} onCreate={addRef('cargo')} />
                  <input type="number" value={it.qty} onChange={e => upd({ qty: +e.target.value })} className={cn(inp, 'px-2')} />
                  <input type="number" value={it.price} onChange={e => upd({ price: +e.target.value })} className={cn(inp, 'px-2')} />
                  <button type="button" aria-label="Убрать строку" onClick={() => set('items', c.items.filter((_, j) => j !== i))} className="flex h-9 w-6 items-center justify-center text-slate-400 hover:text-red-500"><X className="h-4 w-4" /></button>
                </div>
              )
            })}
            <div className="flex items-center justify-between">
              <button type="button" onClick={() => set('items', [...c.items, { name: '', qty: 1, price: 0 }])} className="flex items-center gap-1 text-[12px] font-medium text-indigo-600 hover:text-indigo-800"><Plus className="h-3.5 w-3.5" />Строка</button>
              <span className="text-[12px] text-slate-500">Итого <b className="ml-1 text-[14px] font-semibold tabular-nums text-slate-900">{fmtMoney(contractTotal(c))} {c.currency}</b></span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <F label="Валюта"><select value={c.currency} onChange={e => set('currency', e.target.value as ContractData['currency'])} className={inp}><option>RUB</option><option>KZT</option><option>USD</option></select></F>
              <F label="Счёт №"><input value={c.inv_no} onChange={e => set('inv_no', e.target.value)} className={inp} /></F>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <F label="Оплата, дней"><Pick list={['3', '5', '7', '10', '14', '30']} value={String(c.payment_days)} onChange={v => set('payment_days', +v || 0)} /></F>
              <F label="Поставка, дней"><Pick list={['10-15', '15-20', '20-30', '30-45', '45-60']} value={c.delivery_days} onChange={v => set('delivery_days', v)} /></F>
            </div>
            <F label="Пункт назначения"><Pick list={[...ref('city'), ...ref('station')]} value={c.address} onChange={v => set('address', v)} /></F>
            <label className="flex items-center gap-2 text-[13px] text-slate-700"><input type="checkbox" className="size-4 accent-slate-900" checked={c.with_delivery} onChange={e => set('with_delivery', e.target.checked)} />Цена с учётом доставки</label>
          </Card>
          <PartyForm icon={User} title="Покупатель (клиент)" p={buyer} onChange={setBuyer} signerHint="в лице генерального директора Болдырева В.А."
            list={buyers} picked={c.buyer_id ?? ship.client_id} onPick={b => {
              setBuyer({ ...EMPTY, legal_name: b.name, ...strip(b) })
              setC({ ...c, buyer_id: b.id, address: b.address || c.address })
            }} />
          <PartyForm icon={Building2} title="Поставщик (получатель)" p={seller} onChange={setSeller} signerHint="в лице директора Шалабаевой А.А., действующего на основании Устава"
            list={sellers} picked={c.seller_id ?? ship.recipient_id} onPick={r => {
              setSeller({ ...EMPTY, legal_name: r.name, ...strip(r) })
              setBank({ ...NO_BANK, ...pick(r, NO_BANK) })
              // a contract not saved yet takes the next number in the new supplier's own series
              setC({ ...c, seller_id: r.id, ...(ship.contract || pdfNo(ship.contract_pdf) ? {} : { no: nextNo(numbered, r.id), inv_no: nextNo(numbered, r.id) }) })
            }} />
          <Card title="Банк поставщика (для счёта)" icon={Landmark}>
            <div className="grid grid-cols-2 gap-2">
            {([['bin', 'БИН'], ['iik', 'ИИК (RUB)'], ['kbe', 'Кбе'], ['bank', 'Банк'], ['bik', 'БИК']] as const).map(([k, l]) =>
              <F key={k} label={l}><input value={bank[k] ?? ''} onChange={e => setBank({ ...bank, [k]: e.target.value })} className={inp} /></F>)}
            </div>
          </Card>
        </div>
        <div className="min-w-0 space-y-3">
          {isPdf(ship.contract_pdf) && (
            <div className="flex gap-5 border-b border-slate-200/70">
              {([['pdf', 'Подписанный договор'], ['doc', 'Наш договор']] as const).map(([k, l]) => (
                <button key={k} type="button" onClick={() => setView(k)}
                  className={cn('-mb-px border-b-2 pb-2.5 text-[13px]', view === k ? 'border-slate-900 font-semibold text-slate-900' : 'border-transparent font-medium text-slate-400 hover:text-slate-700')}>{l}</button>
              ))}
            </div>
          )}
          {view === 'pdf' && ship.contract_pdf
            ? <iframe src={ship.contract_pdf} title="Загруженный договор" className="h-[80vh] w-full rounded-xl border border-slate-200 bg-white" />
            : <div className="rounded-2xl bg-slate-100 p-3 print:p-0"><Doc c={c} buyer={buyer} seller={seller} bank={bank} seal={seal} /></div>}
        </div>
      </div>
    </div>
  )
}

// non-null fields of `src` that exist in `shape`
const pick = <T extends object>(src: object | null, shape: T) => Object.fromEntries(Object.entries(src ?? {}).filter(([k, v]) => v != null && k in shape)) as Partial<T>
const strip = (p: Party | null) => pick(p, EMPTY)
const inp = 'h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-[13px] text-slate-800 outline-none transition-colors hover:border-slate-300 focus:border-indigo-400 focus:ring-1 focus:ring-indigo-400'
const quiet = 'h-8 border-0 bg-transparent transition-all hover:bg-white hover:shadow-sm disabled:opacity-50'
// Gray panel with white fields, like StatCard.
const Card = ({ title, icon: Icon, children }: { title: string; icon: LucideIcon; children: ReactNode }) =>
  <section className="space-y-3 rounded-2xl bg-slate-100 p-4">
    <h3 className="flex items-center gap-2.5 font-heading text-[14px] font-semibold text-slate-900">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-white text-slate-600 shadow-sm"><Icon className="size-4" aria-hidden="true" /></span>{title}
    </h3>
    {children}
  </section>
// Dropdown from a list; anything typed that is not in it is still accepted (onCreate also saves it to Справочники).
const Pick = ({ list, value, onChange, onCreate }: { list: string[]; value: string; onChange: (v: string) => void; onCreate?: (v: string) => unknown }) =>
  <SearchableSelect options={[...new Set([value, ...list].filter(Boolean))].map(v => ({ value: v, label: v }))} value={value} onChange={onChange} onCreate={onCreate ?? (() => {})} />
const F = ({ label, children }: { label: string; children: ReactNode }) =>
  <label className="block min-w-0 space-y-1"><span className="block text-[12px] font-medium text-slate-600">{label}</span>{children}</label>

function PartyForm<T extends Party & { id: string; name: string }>({ title, icon, p, onChange, signerHint, list, picked, onPick }: {
  title: string; icon: LucideIcon; p: Party; onChange: (p: Party) => void; signerHint: string; list: T[]; picked: string | null; onPick: (x: T) => void
}) {
  const set = (k: keyof Party) => (e: { target: { value: string } }) => onChange({ ...p, [k]: e.target.value })
  return (
    <Card title={title} icon={icon}>
      <F label="Из базы"><SearchableSelect placeholder="Выберите..." options={list.map(x => ({ value: x.id, label: x.name }))} value={picked ?? ''}
        onChange={id => { const x = list.find(y => y.id === id); if (x) onPick(x) }} /></F>
      <F label="Название"><input value={p.legal_name ?? ''} onChange={set('legal_name')} placeholder="ООО «Гарант Моторс»" className={inp} /></F>
      <F label="В лице"><input value={p.signer ?? ''} onChange={set('signer')} placeholder={signerHint} className={inp} /></F>
      <F label="Подпись (ФИО)"><input value={p.signer_short ?? ''} onChange={set('signer_short')} placeholder="Иванов И.И." className={inp} /></F>
      <F label="Реквизиты"><textarea value={p.requisites ?? ''} onChange={set('requisites')} rows={6} placeholder={'ИНН / БИН\nАдрес\nР/С, банк, БИК'} className={cn(inp, 'h-auto py-2 leading-relaxed')} /></F>
    </Card>
  )
}

// Text follows the company's standard supply contract (договор поставки), sections 1–13 + specification.
// Stamp and signature laid over the supplier's signature line; the parent is position: relative.
const Sealed = ({ seal, className }: { seal: Seal | null; className: string }) => seal && (
  <span className={cn('pointer-events-none absolute block size-[34mm]', className)}>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={seal.sign} alt="" className="absolute left-[4mm] top-[2mm] h-[16mm] w-[24mm] object-contain" />
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={seal.seal} alt="" className="absolute inset-0 size-full object-contain mix-blend-multiply" />
  </span>
)

function Doc({ c, buyer, seller, bank, seal }: { c: ContractData; buyer: Party; seller: Party; bank: Bank; seal: Seal | null }) {
  const amount = contractTotal(c)
  const total = `${fmtMoney(amount)} (${amountInWords(amount, c.currency)})`
  const lead = (s: string | null) => s ? ` ${s},` : ','
  const items = c.items.map((it, i) => <tr key={i}><td>{i + 1}.</td><td>{it.name}</td><td className="text-center">{it.qty}</td><td className="text-right">{fmtMoney(it.price)}</td><td className="text-right">{fmtMoney(it.qty * it.price)}</td></tr>)
  const longDate = new Date(c.date).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })
  const cell = 'border border-black p-1.5'
  const H = ({ children }: { children: ReactNode }) => <h4 className="mb-1 mt-4 text-center font-bold">{children}</h4>
  return (
    <div id="contract-doc" className="rounded-xl bg-white p-10 font-serif text-[12px] leading-snug text-black shadow-sm ring-1 ring-slate-200 [&_p:not(.text-right)]:text-justify">
      <h2 className="text-center text-[15px] font-bold">Договор поставки № {c.no}</h2>
      <div className="mt-3 flex justify-between font-bold"><span>г. {c.city}</span><span>{fmtDate(c.date)}г</span></div>
      <p className="mt-3 indent-8"><b>{buyer.legal_name}</b>{lead(buyer.signer)} именуемый в дальнейшем «Покупатель», с одной стороны, и <b>{seller.legal_name}</b>, именуемое в дальнейшем «Поставщик»{lead(seller.signer)} с другой стороны, именуемые в дальнейшем Стороны, заключили настоящий Договор о нижеследующем:</p>

      <H>1. ПРЕДМЕТ ДОГОВОРА.</H>
      <p>1.1. Поставщик обязуется поставить, а Покупатель принять и оплатить товар, в соответствии с условиями настоящего договора и заказами/спецификациями на поставку Товаров предоставляемыми Покупателем и подтверждаемыми Поставщиком в каждом конкретном случае. Все заказы/спецификации регламентируются настоящим Договором и являются его неотъемлемыми частями.</p>
      <H>2. КОЛИЧЕСТВО, НАИМЕНОВАНИЕ И СТОИМОСТЬ ТОВАРА.</H>
      <p>2.1. Количество, наименование и стоимость поставляемого товара указывается в счете на оплату, выставляемому на основе заказа или спецификации, подписываемой Покупателем и Поставщиком. Любые спецификации или изменения в спецификации имеют силу только в том случае, если они совершены в письменном виде и подписаны представителями обеих сторон Договора.</p>
      <p>2.2. Счет выставляется в долларах США, в тенге или в российских рублях. Счет является неотъемлемой частью данного Договора, носит информационный характер и является одним из оснований для оплаты товара.</p>
      <H>3. СРОКИ И УСЛОВИЯ ПОСТАВКИ ТОВАРА.</H>
      <p>3.1. Поставка товара осуществляется на основе заказа Покупателя, согласованного с Поставщиком или спецификации поставки.</p>
      <p>3.2. Передача товара осуществляется на складе у Покупателя по адресу выгрузки, кладовщику либо иным работником Покупателя, которые уполномочены Покупателем, расписываться в накладной Поставщика, на получение товара.</p>
      <p>3.3. Поставка товара Покупателю осуществляется по накладной Поставщика. Датой поставки считается дата, подписанная накладной Поставщика при получении товара на складе у Покупателя.</p>
      <p>3.4. Сроки и условия поставки фиксируется в спецификациях к настоящему Договору.</p>
      <p>3.5. В день отгрузки Товара Поставщик обязан отправить Покупателю оригиналы следующих документов: счет-фактуру – 1 экземпляр; CMR – 1 экземпляр; оригинал спецификации (с графой кода ТНВЭД) – 2 экземпляра; товарная накладная – 2 экземпляра; договор – 2 экземпляра.</p>
      <H>4. ПРИЕМКА ПРОДУКЦИИ ПО КАЧЕСТВУ, КОЛИЧЕСТВУ И КОМПЛЕКТНОСТИ.</H>
      <p>4.1. Качество товара должно соответствовать международным стандартам для аналогичных изделий.</p>
      <p>4.2. Соответствие качества товара должно быть подтверждено сертификатом качества на отгруженную по заявке Покупателя партию товара.</p>
      <p>4.3. Поставщик гарантирует качество поставляемого Товара. Гарантийный срок устанавливается в техническом паспорте на каждое изделие и исчисляется с момента поставки Товара.</p>
      <p>4.4. В случае установления нарушения качества или комплектности Товара либо недостатка его количества, Покупатель приостанавливает приемку и составляет акт, в котором указываются все выявленные недостатки Товара. Одновременно с составлением акта Покупатель обязан вызвать (посредством факсимильной или телеграфной связи) представителя Поставщика для продолжения приемки Товара и составления двухстороннего акта приемки.</p>
      <p className="indent-8">4.4.1. В случае если по истечении трех рабочих дней от даты извещения Поставщика о необходимости прибытия его представителя на приемку Товара, Поставщик не направит своего представителя, Покупатель вправе продолжить приемку Товара в одностороннем порядке.</p>
      <p className="indent-8">4.4.2. В случае, если по прибытии представителя Поставщика на приемку Товара, будет установлено соответствие Товара качественным показателям, установленным техническим паспортом на этот Товар, либо будет установлено, что недостача Товара возникла по вине перевозчика, Покупатель обязан возместить Поставщику расходы, связанные с прибытием его представителя на приемку Товара.</p>
      <p className="indent-8">4.4.3. В случае, если Поставщик оспаривает факт поставки Товара, ненадлежащего качества, стороны привлекают для выявления недостатков Товара независимого эксперта. Оплата услуг эксперта осуществляется за счет Покупателя, а в случае, если экспертиза подтверждает, что ненадлежащее качество Товара возникло по вине Поставщика, то расходы по оплате услуг эксперта должны быть возмещены Поставщиком.</p>
      <p className="indent-8">4.4.4. Если в течение 5 календарных дней Поставщику не поступило уведомление Покупателя о выявленных недостатках Товара, то условия договора, касающиеся качества, количества и комплектности Товара, считаются надлежаще выполненными Поставщиком, а Товар — принят Покупателем без замечаний.</p>
      <p>4.5. Требования, связанные с недостатками Товара, Покупатель вправе заявить в течение гарантийного срока на этот Товар.</p>
      <H>5. ВЗАИМНЫЕ РАСЧЕТЫ СТОРОН.</H>
      <p>5.1. Общая сумма Договора составляет {total}.</p>
      <p>5.2. Расчеты производятся российских рублях или в казахских тенге по курсу согласованному в письменном виде обеими странами.</p>
      <p>5.3. Цену спецификации Покупатель обязан оплачивать согласно условиям и срокам оплаты, указанными в спецификациях или согласно выставленным счетам.</p>
      <p>5.4. Моментом выполнения Покупателем обязательств по оплате товаров считается момент поступления денежных средств на расчетный счет Поставщика.</p>
      <H>6. ПЕРЕХОД ПРАВА СОБСТВЕННОСТИ И РИСК СЛУЧАЙНОЙ ГИБЕЛИ ТОВАРА</H>
      <p>6.1. Право собственности на поставляемый товар переходит Покупателю с момента подписания накладной Поставщика при получении товара на складе Покупателя в соответствии с условиями настоящего Договора.</p>
      <p>6.2. Риск случайной гибели или порчи поставляемого товара переходит на Покупателя с момента подписания накладной Поставщика при получении товара на складе Покупателя в соответствии с п.3.2 настоящего Договора.</p>
      <H>7. ОТВЕТСТВЕННОСТЬ СТОРОН</H>
      <p>7.1. В случае просрочки в поставке товара, либо просрочки в оплате поставленного товара, виновная сторона выплачивает другой стороне пени в размере 0,01% от стоимости недопоставленного товара за каждый день просрочки, но не более 10% стоимости несвоевременно поставленного либо несвоевременно оплаченного товара.</p>
      <p>7.2. Если требование об оплате по пункту 7.1. не было предъявлено, то сумма пени составит 0 рублей за каждый день просрочки.</p>
      <p>7.3. В случае уплаты пени Поставщик и Покупатель не освобождаются от надлежащего выполнения своих обязательств по Договору.</p>
      <H>8. КОНФИДЕНЦИАЛЬНОСТЬ</H>
      <p>8.1. Конфиденциальной считается информация, содержащаяся в сопроводительных документах на груз и являющаяся коммерческой тайной.</p>
      <p>8.2. Каждая из сторон предпримет все необходимые и разумные меры с тем, чтобы предохранить полученную ей конфиденциальную информацию от разглашения.</p>
      <p>8.3. Передача указанной информации третьим лицам, опубликованные или иное разглашение такой информации, в том числе и в течении трех лет после прекращение действия настоящего Договора, могут осуществляться только с согласия стороны, к которой относится эта информация, независимо от причин прекращения Договора.</p>
      <p>8.4. Бремя доказательства нарушений положений настоящей статьи возлагается на сторону, заявляющую о таком нарушении.</p>
      <H>9. ФОРС-МАЖОР</H>
      <p>9.1. Стороны освобождаются от ответственности за частичное или полное неисполнение обязательств по настоящему Договору, если это неисполнение явилось следствием обстоятельств непреодолимой силы, возникающих после заключения настоящего Договора, которые стороны не могли ни предвидеть, ни предотвратить. К таким обстоятельствам чрезвычайного характера относятся: землетрясения, наводнения или иные явления природы, а также война, военные действия, пожар вследствие подобных явлений или действия государственных органов и любые другие обстоятельства, находящиеся вне разумного контроля сторон.</p>
      <p>9.2. При наступлении вышеуказанных обстоятельств сторона должны в трехдневный срок известить о них в письменной форме другую сторону. По прекращении действий чрезвычайных обстоятельств сторона обязана в трехдневный срок известить об этом другую сторону.</p>
      <p>9.3. При наступлении указанных обстоятельств Стороны имеют право отложить выполнение настоящего Договора, пересмотреть его условия или расторгнуть Договор.</p>
      <H>10. АРБИТРАЖ</H>
      <p>10.1. Стороны примут все меры к разрешению споров и разногласий, могущих возникнуть из настоящего Договора или в связи с ним, путем переговоров.</p>
      <p>10.2. В случае, если стороны не могли прийти к соглашению, то споры и разногласия без процедуры предъявления претензий подлежат разрешению в Арбитражном суде по месту нахождения Покупателя соответствии с действующим законодательством РК.</p>
      <H>11. СРОК ДЕЙСТВИЯ ДОГОВОРА И ПОРЯДОК ЕГО РАСТОРЖЕНИЯ</H>
      <p>11.1. Договор вступает в силу с даты подписания обеими сторонами и действует до полного выполнения условий данного договора. Настоящий Договор может быть расторгнут досрочно по взаимному согласию сторон, а также по вступившему силу решению суда или арбитражного суда.</p>
      <H>12. ПРОЧИЕ УСЛОВИЯ</H>
      <p>12.1. По всем вопросам, не предусмотренным настоящим договором, стороны руководствуются действующим законодательством РК.</p>
      <p>12.2. Все приложения, изменения и дополнения к настоящему Договору являются его неотъемлемыми частями.</p>
      <p>12.3. Все приложения, изменения и дополнения к настоящему Договору действительны только в том случае, если они совершенны в письменной форме и подписаны полномочными представителями обеих договаривающихся сторон с приложением печатей сторон Договора. Письменная форма сделки считается соблюденной, в том числе если настоящий договор заключен путем обмена подписанными скан-копиями договора с использованием адресов электронной почты, указанных в разделе 13 настоящего договора.</p>
      <p>12.4. Настоящий Договор, в том числе приложения к нему, заменяют все предшествующие переговоры и договоренности между сторонами письменные и устные.</p>
      <p>12.5. Ни одна из сторон не вправе передавать свои права и обязанности по настоящему Договора третьей стороне без письменного согласия другой стороны.</p>
      <p>12.6. Для обоснования применения Поставщиком нулевой ставки НДС, Покупатель в 70-ти (семидесяти) - дневный срок с момента получения подтверждения Покупателем от налогового органа Республики Казахстан о принятии налоговой отчетности по НДС, обязан выслать Поставщику уведомление о подтверждении факта уплаты косвенных налогов.</p>
      <H>13. РЕКВИЗИТЫ И ПОДПИСИ СТОРОН</H>
      <div className="grid grid-cols-2 gap-8">
        {([['Покупатель', buyer], ['Поставщик', seller]] as const).map(([role, p]) => (
          <div key={role}>
            <p className="font-bold">{role}:<br />{p.legal_name}</p>
            <p className="mt-2 whitespace-pre-line text-left">{p.requisites}</p>
            <p className="mt-6 font-bold">{p.legal_name}</p>
            <p className="relative mt-4">_____________ / {p.signer_short}{p === seller && <Sealed seal={seal} className="-top-[12mm] left-0" />}</p>
            <p className="mt-2 font-bold">М.П.</p>
          </div>
        ))}
      </div>

      <div className="break-before-page pt-10">
        <p className="text-right">Спецификация № 1<br />К Договору № {c.no} от {fmtDate(c.date)} г</p>
        <table className="mt-4 w-full border-collapse text-[11px] [&_td]:border [&_td]:border-black [&_td]:p-1.5 [&_th]:border [&_th]:border-black [&_th]:p-1.5">
          <thead><tr><th className="w-10">№ п/п</th><th>Товар</th><th className="w-20">Количество</th><th className="w-24">Цена</th><th className="w-24">Сумма</th></tr></thead>
          <tbody>{items}</tbody>
        </table>
        <p className="mt-2 text-right font-bold">Итого: {fmtMoney(amount)}</p>
        <p className="mt-2"><u>Всего наименований {c.items.length}, на сумму {fmtMoney(amount)} {c.currency}</u><br />{amountInWords(amount, c.currency)}.</p>
        <p className="mt-4">1. Оплата – {fmtMoney(amount)} {c.currency} производится в течение {c.payment_days} дней с момента предоставления Поставщиком документов, подтверждающих прохождение таможенного оформления товара после его ввоза на территорию Республики Казахстан.</p>
        <p>2. Срок поставки {c.delivery_days} дней с момента заключения договора.</p>
        <p>3. Цена на согласованный в настоящей спецификации товар изменению не подлежит.</p>
        <p>4. Настоящая спецификация составлена в двух экземплярах, имеющих равную юридическую силу, по одному для каждой из сторон и является неотъемлемой частью договора.</p>
        {c.with_delivery && <p>5. Цена указана с учётом доставки Покупателю.</p>}
        <p>{c.with_delivery ? 6 : 5}. Пункт назначения: {c.address}</p>
        <div className={cn('mt-10 flex justify-between', seal && 'mb-[22mm]')}><span>_____________ Покупатель</span><span className="relative">Поставщик _____________<Sealed seal={seal} className="-top-[13mm] right-0" /></span></div>
      </div>

      {/* Счет на оплату — last page of every contract */}
      <div className="break-before-page pt-10 font-sans text-[11px]">
        <p className="text-center text-[10px]">Внимание! Оплата данного счета означает согласие с условиями поставки товара. Уведомление об оплате обязательно, в противном случае не гарантируется наличие товара на складе. Товар отпускается по факту прихода денег на р/с Поставщика, самовывозом, при наличии доверенности и документов удостоверяющих личность.</p>
        <p className="mt-4 font-bold">Образец платежного поручения</p>
        <table className="w-full border-collapse">
          <tbody>
            <tr><td className={cell}><b>Бенефициар:</b><br />{seller.legal_name}<br />БИН: {bank.bin}</td><td className={cell + ' text-center'}><b>ИИК</b><br />{bank.iik}</td><td className={cell + ' text-center'}><b>Кбе</b><br />{bank.kbe}</td></tr>
            <tr><td className={cell}>Банк бенефициара:<br />{bank.bank}</td><td className={cell + ' text-center'}><b>БИК</b><br />{bank.bik}</td><td className={cell + ' text-center'}><b>Код назначения платежа</b><br />710</td></tr>
          </tbody>
        </table>
        <h3 className="mt-6 border-b-2 border-black pb-1 text-[16px] font-bold">Счет на оплату № {c.inv_no} от {longDate}</h3>
        <p className="mt-3"><span className="inline-block w-24">Поставщик:</span><b>БИН / ИИН {bank.bin}, {seller.legal_name}</b></p>
        <p className="mt-2"><span className="inline-block w-24">Покупатель:</span><b>{buyer.legal_name}, {c.address}</b></p>
        <p className="mt-2"><span className="inline-block w-24">Договор:</span><b>Договор № {c.no} от {fmtDate(c.date)}г</b></p>
        <table className="mt-3 w-full border-collapse [&_td]:border [&_td]:border-black [&_td]:p-1 [&_th]:border [&_th]:border-black [&_th]:p-1">
          <thead><tr><th className="w-8">№</th><th>Наименование</th><th className="w-16">Кол-во</th><th className="w-24">Цена</th><th className="w-24">Сумма</th></tr></thead>
          <tbody>{items}</tbody>
        </table>
        <p className="mt-2 text-right font-bold">Итого: {fmtMoney(amount)}<br />В том числе НДС: -</p>
        <p className="mt-2">Всего наименований {c.items.length}, на сумму {fmtMoney(amount)} {c.currency}<br /><b>Всего к оплате: {fmtMoney(amount)}</b></p>
        <p className={cn('relative mt-6 border-t-2 border-black pt-3', seal && 'mb-[20mm]')}><Sealed seal={seal} className="-top-[10mm] left-[24mm]" /><b>Исполнитель</b> _______________________________ /{seller.signer_short?.toUpperCase()}/</p>
      </div>
    </div>
  )
}
