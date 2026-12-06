'use client'

import { useSyncExternalStore } from 'react'

const QUERY = '(max-width: 767px)' // below Tailwind's md
const subscribe = (cb: () => void) => {
  const m = window.matchMedia(QUERY)
  m.addEventListener('change', cb)
  return () => m.removeEventListener('change', cb)
}

/** True on a phone. Lists use it to build only the table or only the cards — not both with one hidden by CSS. */
export const useIsMobile = () => useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches, () => false)
