'use client'

import { createContext, useContext, useState, type ReactNode } from 'react'

interface ShipmentModalContextType {
  openShipment: (id: string, tab?: ShipmentTab) => void // tab: which tab the card opens on
  createShipment: () => void
  closeShipment: () => void
  selectedId: string | null
  isCreating: boolean
  tab?: ShipmentTab
}
export type ShipmentTab = 'shipment' | 'auto' | 'documents' | 'finance'

const ShipmentModalContext = createContext<ShipmentModalContextType>({
  openShipment: () => {},
  createShipment: () => {},
  closeShipment: () => {},
  selectedId: null,
  isCreating: false,
})

export function useShipmentModal() {
  return useContext(ShipmentModalContext)
}

export function ShipmentModalProvider({ children }: { children: ReactNode }) {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [isCreating, setIsCreating] = useState(false)
  const [tab, setTab] = useState<ShipmentTab>()

  return (
    <ShipmentModalContext.Provider value={{
      openShipment: (id, t) => { setSelectedId(id); setIsCreating(false); setTab(t) },
      createShipment: () => { setSelectedId(null); setIsCreating(true) },
      closeShipment: () => { setSelectedId(null); setIsCreating(false) },
      selectedId,
      isCreating,
      tab,
    }}>
      {children}
    </ShipmentModalContext.Provider>
  )
}
