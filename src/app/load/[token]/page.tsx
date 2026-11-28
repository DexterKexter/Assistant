import type { Metadata } from 'next'
import { createServiceClient } from '@/lib/crm'
import { LoadingSheetForm } from './form'

export const metadata: Metadata = { title: 'Загрузочный лист — STI Logistics', robots: { index: false, follow: false } }

// Public page from the link «Запросить загрузочный лист». No login: the token is the access.
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const db = createServiceClient()
  const { data: link } = /^[0-9a-f]{32}$/.test(token)
    ? await db.from('loading_links').select('shipment_id, expires_at, shipment:shipments(container_number, container_size, container_type, origin, destination_city, destination_station, seal_number, weighbridge_ticket, gross_kg, cargo_description)').eq('token', token).maybeSingle()
    : { data: null }
  const shipment = link?.shipment as unknown as Shipment | null
  if (!link || !shipment || new Date(link.expires_at) < new Date()) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-slate-50 p-6 text-center">
        <div>
          <p className="font-heading text-[18px] font-bold text-slate-900">Ссылка недействительна</p>
          <p className="mt-1 text-[14px] text-slate-500">Link is invalid or expired. Ask STI Logistics for a new one.</p>
        </div>
      </main>
    )
  }
  return <LoadingSheetForm token={token} shipment={shipment} />
}

export type Shipment = {
  container_number: string | null; container_size: number | null; container_type: string | null
  origin: string | null; destination_city: string | null; destination_station: string | null
  seal_number: string | null; weighbridge_ticket: string | null; gross_kg: number | null; cargo_description: string | null
}
