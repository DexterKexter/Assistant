'use client'

import { useEffect } from 'react'

// While a modal/sheet is open, touch and wheel scrolling must only move the modal's own
// scrollable content. The page (<main>) is a separate scroll container, so without this
// it keeps scrolling underneath on mobile.
// Overlays are rendered conditionally in this app, so "present and visible" == "open".
const OVERLAY_SEL = '[data-overlay], [class~="fixed"][class~="inset-0"]'

// Empty full-screen divs are click catchers for dropdowns (onClick to close), not modals:
// they have no children, so they are ignored. Otherwise they "win" over the real modal
// and block touches inside it.
function openOverlays(): Element[] {
  return Array.from(document.querySelectorAll(OVERLAY_SEL)).filter(el => {
    if (el.childElementCount === 0) return false
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.height > 0
  })
}

// True if some element between target and root (inclusive) can really scroll.
function canScrollWithin(target: Element, root: Element): boolean {
  for (let n: Element | null = target; n; n = n.parentElement) {
    const s = getComputedStyle(n)
    if ((s.overflowY === 'auto' || s.overflowY === 'scroll') && n.scrollHeight > n.clientHeight + 1) return true
    if (n === root) break
  }
  return false
}

function blockBackgroundScroll(e: Event) {
  const overlays = openOverlays()
  if (overlays.length === 0) return
  const target = e.target instanceof Element ? e.target : null
  if (!target) return
  // Innermost open overlay that contains the touch target.
  const owner = [...overlays].reverse().find(o => o.contains(target))
  if (owner) {
    // Inside a modal: allowed only if something inside it really scrolls.
    if (!canScrollWithin(target, owner)) e.preventDefault()
    return
  }
  // Outside any open modal while one is open: keep the page still.
  e.preventDefault()
}


export function ModalScrollLock() {
  useEffect(() => {
    const opts: AddEventListenerOptions = { passive: false, capture: true }
    document.addEventListener('touchmove', blockBackgroundScroll, opts)
    document.addEventListener('wheel', blockBackgroundScroll, opts)
    return () => {
      document.removeEventListener('touchmove', blockBackgroundScroll, opts)
      document.removeEventListener('wheel', blockBackgroundScroll, opts)
    }
  }, [])
  return null
}
