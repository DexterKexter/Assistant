'use client'

import { useState } from 'react'
import { Sidebar } from '@/components/layout/sidebar'
import { Header } from '@/components/layout/header'
import { MobileNav } from '@/components/layout/mobile-nav'
import { ShipmentModalProvider } from '@/lib/shipment-modal'
import { ShipmentModalGlobal } from '@/components/shipment-modal-global'
import { TaskModalProvider } from '@/lib/task-modal'
import { TaskDetailGlobal } from '@/components/task-detail-global'
import { OnboardingModal } from '@/components/onboarding-modal'
import { AgentFab } from '@/components/agent-fab'
import { ModalScrollLock } from '@/components/modal-scroll-lock'
import { useUnreadCount } from '@/lib/useMessages'
import { useMyTaskCount } from '@/lib/useTasks'

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const [collapsed, setCollapsed] = useState(false)
  // Counted once here and passed down: sidebar and mobile nav are both mounted.
  const unreadCount = useUnreadCount()
  const taskCount = useMyTaskCount()

  return (
    <ShipmentModalProvider>
      <TaskModalProvider>
        <div className="relative flex h-screen overflow-hidden">
          <div className="hidden md:block shrink-0">
            <Sidebar unreadCount={unreadCount} taskCount={taskCount} collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)} />
          </div>
          <div
            className="flex flex-1 flex-col overflow-hidden min-w-0 bg-white md:rounded-[20px] md:-ml-4 md:my-3 md:mr-3 relative z-10"
            style={{ boxShadow: '-6px 0 30px rgba(0,0,0,0.06), 0 4px 20px rgba(0,0,0,0.04)' }}
          >
            <Header />
            <main
              className="flex-1 overflow-y-auto overflow-x-hidden px-3 pt-3 md:px-5 md:pt-4 md:pb-4 relative pb-[calc(5.5rem+env(safe-area-inset-bottom))]"
            >
              {children}
            </main>
          </div>
          <MobileNav unreadCount={unreadCount} taskCount={taskCount} />
        </div>
        <ShipmentModalGlobal />
        <TaskDetailGlobal />
        <OnboardingModal />
        <AgentFab />
        <ModalScrollLock />
      </TaskModalProvider>
    </ShipmentModalProvider>
  )
}
