'use client'

import { useEffect } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useShipmentModal } from '@/lib/shipment-modal'

// /dashboard/shipments/<id> (links from the AI assistant, a new-tab click in «Воронка») opens the same shipment window
// as everywhere else, over the list. The separate full page that lived here named every file «Упаковочный лист» and
// uploaded without a type, marks or notifications.
export default function ShipmentPage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const { openShipment } = useShipmentModal()
  useEffect(() => {
    openShipment(id)
    router.replace('/dashboard/shipments')
    // eslint-disable-next-line react-hooks/exhaustive-deps -- openShipment is a new function on every render
  }, [id])
  return null
}
