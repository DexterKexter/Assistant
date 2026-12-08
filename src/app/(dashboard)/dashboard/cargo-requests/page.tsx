'use client'

import { useState } from 'react'
import { Plus } from 'lucide-react'
import { NewCargoRequest } from '@/components/new-cargo-request'
import { CargoRequestsList } from '@/components/cargo-requests-list'
import { PageHeader, PageAction } from '@/components/page-header'

export default function CargoRequestsPage() {
  const [createOpen, setCreateOpen] = useState(false)
  const [sendFailed, setSendFailed] = useState(false)
  const [reload, setReload] = useState(0)
  return (
    <div className="space-y-4 pb-6">
      <PageHeader title="Заявки на груз">
        <PageAction icon={Plus} onClick={() => setCreateOpen(true)}>Новая заявка</PageAction>
      </PageHeader>
      <CargoRequestsList reload={reload} />
      {sendFailed && <p role="alert" className="text-sm text-red-600">Заявка сохранена, но отправить её перевозчику в Telegram не удалось.</p>}
      {createOpen && <NewCargoRequest onClose={() => setCreateOpen(false)} onCreated={failed => { setSendFailed(failed); setCreateOpen(false); setReload(v => v + 1) }} />}
    </div>
  )
}
