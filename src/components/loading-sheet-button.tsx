'use client'

import { useState } from 'react'
import { ClipboardList, Copy, ExternalLink, Check, Send } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { confirmDialog } from '@/components/confirm-dialog'
import { fmtDate } from '@/lib/utils'

// «Загрузочный лист»: makes (or reuses) a link to the public page /load/<token> where the client fills the packing list
// (rows, or scanned from a photo) and attaches photos/documents. Copy it, or send it to the client's WhatsApp
// (also sent automatically after weighing unless the list is already in).
export function LoadingSheetButton({ shipmentId, className, showLabel }: { shipmentId: string; className?: string; showLabel?: boolean }) {
  const [url, setUrl] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [receivedAt, setReceivedAt] = useState<string | null>(null)
  const [sending, setSending] = useState<'idle' | 'busy' | 'sent'>('idle')

  const open = async () => {
    setBusy(true)
    setSending('idle')
    fetch(`/api/crm/packing-list?shipmentId=${shipmentId}`).then(r => r.ok ? r.json() : null).then(d => setReceivedAt(d?.receivedAt ?? null))
    const db = createClient()
    const { data: fresh } = await db.from('loading_links').select('token').eq('shipment_id', shipmentId)
      .gt('expires_at', new Date(Date.now() + 2 * 86400e3).toISOString()).order('created_at', { ascending: false }).limit(1).maybeSingle()
    let token = fresh?.token
    if (!token) {
      token = crypto.randomUUID().replace(/-/g, '')
      const { data: { user } } = await db.auth.getUser()
      const { error } = await db.from('loading_links').insert({ token, shipment_id: shipmentId, created_by: user?.id })
      if (error) { setBusy(false); alert('Не удалось создать ссылку: ' + error.message); return }
    }
    setBusy(false)
    setUrl(`${location.origin}/load/${token}`)
  }
  const send = async () => {
    if (receivedAt && !(await confirmDialog(`Упаковочный лист уже получен ${fmtDate(receivedAt.slice(0, 10))}.\nОтправить ссылку клиенту ещё раз?`, 'Отправить'))) return
    setSending('busy')
    const res = await fetch('/api/crm/packing-list', { method: 'POST', body: JSON.stringify({ shipmentId, force: !!receivedAt }) })
    if (!res.ok) { setSending('idle'); alert('Не отправлено: ' + await res.text()); return }
    setSending('sent')
  }
  const copy = async () => { await navigator.clipboard.writeText(url!); setCopied(true); setTimeout(() => setCopied(false), 1500) }

  return (
    <div className={showLabel ? 'relative w-full' : 'relative shrink-0'}>
      <button type="button" onClick={open} disabled={busy} title="Запросить загрузочный лист у клиента" className={className}>
        <ClipboardList className={showLabel ? 'w-4 h-4 text-slate-500' : 'w-3 h-3'} /><span className={showLabel ? '' : 'hidden sm:inline'}>{busy ? 'Создаём…' : 'Загрузочный лист'}</span>
      </button>
      {url && (
        <>
          <div className="fixed inset-0 z-[1300]" onClick={() => setUrl(null)} />
          <div className="absolute right-0 top-full z-[1301] mt-2 w-[min(340px,calc(100vw-2rem))] rounded-2xl bg-white p-3 shadow-[0_12px_40px_-4px_rgba(15,23,42,0.25)] ring-1 ring-slate-900/[0.06]">
            <p className="text-[13px] font-semibold text-slate-900">Ссылка для клиента</p>
            <p className={`mt-1 text-[12px] font-medium ${receivedAt ? 'text-emerald-600' : 'text-amber-600'}`}>
              {receivedAt ? `✅ Упаковочный лист получен ${fmtDate(receivedAt.slice(0, 10))}` : '⏳ Упаковочный лист ещё не получен'}
            </p>
            <p className="mt-0.5 text-[12px] text-slate-500">Клиент впишет список груза (наименование, количество, вес) или распознает его по фото и приложит документы. Ссылка действует 14 дней.</p>
            <input readOnly value={url} onFocus={e => e.target.select()} className="mt-2.5 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 font-mono text-[11px] text-slate-700" />
            <div className="mt-2 flex gap-2">
              <button type="button" onClick={copy} className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-slate-900 text-[13px] font-medium text-white hover:bg-slate-800">
                {copied ? <><Check className="h-4 w-4" /> Скопировано</> : <><Copy className="h-4 w-4" /> Копировать</>}
              </button>
              <a href={url} target="_blank" rel="noreferrer" aria-label="Открыть" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-[13px] font-medium text-slate-700 hover:bg-slate-50">
                <ExternalLink className="h-4 w-4" />
              </a>
            </div>
            <button type="button" onClick={send} disabled={sending !== 'idle'} className="mt-2 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 text-[13px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60">
              {sending === 'sent' ? <><Check className="h-4 w-4" /> Отправлено в WhatsApp</> : <><Send className="h-4 w-4" /> {sending === 'busy' ? 'Отправляем…' : 'Отправить клиенту в WhatsApp'}</>}
            </button>
          </div>
        </>
      )}
    </div>
  )
}
