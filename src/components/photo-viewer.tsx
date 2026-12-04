'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, Download, X, ZoomIn, ZoomOut } from 'lucide-react'
import { cn } from '@/lib/utils'

const MAX = 5
const clamp = (z: number) => Math.min(MAX, Math.max(1, z))

// The one photo viewer of the site: full screen, prev / next (arrows, keys, swipe), zoom (click, wheel, pinch, buttons)
// and dragging a zoomed photo. Rendered into <body> so a parent's transform or blur can't box it in;
// data-overlay hides the bottom bar and the AI button on phones.
export function PhotoViewer({ urls, index, onClose }: { urls: string[]; index: number; onClose: () => void }) {
  const [i, setI] = useState(index)
  const [view, setView] = useState({ z: 1, x: 0, y: 0 })
  const [touching, setTouching] = useState(false) // no easing while a finger / the mouse moves the photo
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<{ dist: number; z: number; x: number; y: number; moved: boolean; startX: number } | null>(null)
  const many = urls.length > 1

  const go = (d: number) => { setI(n => (n + d + urls.length) % urls.length); setView({ z: 1, x: 0, y: 0 }) }
  const zoomBy = (f: number) => setView(v => { const z = clamp(v.z * f); return z === 1 ? { z, x: 0, y: 0 } : { ...v, z } })

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowRight' && many) go(1)
      else if (e.key === 'ArrowLeft' && many) go(-1)
      else if (e.key === '+' || e.key === '=') zoomBy(1.5)
      else if (e.key === '-') zoomBy(1 / 1.5)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  const down = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId)
    setTouching(true)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const p = [...pointers.current.values()]
    gesture.current = { dist: p.length === 2 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0, z: view.z, x: view.x, y: view.y, moved: false, startX: e.clientX }
  }
  const move = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId)
    const g = gesture.current
    if (!prev || !g) return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const p = [...pointers.current.values()]
    if (p.length === 2 && g.dist) { // pinch
      g.moved = true
      const z = clamp(g.z * Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) / g.dist)
      setView(v => (z === 1 ? { z, x: 0, y: 0 } : { ...v, z }))
    } else if (p.length === 1) {
      const dx = e.clientX - prev.x, dy = e.clientY - prev.y
      if (Math.abs(e.clientX - g.startX) > 6) g.moved = true
      if (view.z > 1) setView(v => ({ ...v, x: v.x + dx, y: v.y + dy })) // drag a zoomed photo
    }
  }
  const up = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId)
    const g = gesture.current
    if (!g || pointers.current.size) return
    gesture.current = null
    setTouching(false)
    const dx = e.clientX - g.startX
    if (view.z === 1 && many && Math.abs(dx) > 60) return go(dx < 0 ? 1 : -1) // swipe
    if (!g.moved) { // click / tap: zoom in to that point, or back out
      if (view.z > 1) return setView({ z: 1, x: 0, y: 0 })
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
      setView({ z: 2.5, x: -(e.clientX - r.left - r.width / 2) * 1.5, y: -(e.clientY - r.top - r.height / 2) * 1.5 })
    }
  }

  const btn = 'flex size-11 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur transition hover:bg-white/20'
  return createPortal(
    <div data-overlay className="fixed inset-0 z-[2500] flex flex-col bg-slate-950/95" role="dialog" aria-modal="true" aria-label="Просмотр фото">
      <div className="flex items-center justify-between gap-2 p-3">
        <span className="px-2 text-[13px] tabular-nums text-white/70">{many ? `${i + 1} / ${urls.length}` : ''}</span>
        <div className="flex gap-2">
          <button type="button" onClick={() => zoomBy(1 / 1.5)} aria-label="Уменьшить" className={btn}><ZoomOut className="size-5" /></button>
          <button type="button" onClick={() => zoomBy(1.5)} aria-label="Увеличить" className={btn}><ZoomIn className="size-5" /></button>
          <a href={urls[i]} download target="_blank" rel="noreferrer" aria-label="Скачать" title="Скачать" className={btn}><Download className="size-5" /></a>
          <button type="button" autoFocus onClick={onClose} aria-label="Закрыть" title="Закрыть (Esc)" className={btn}><X className="size-5" /></button>
        </div>
      </div>
      <div className="relative flex-1 touch-none select-none overflow-hidden"
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onWheel={e => zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15)}>
        {/* eslint-disable-next-line @next/next/no-img-element -- files from storage, any size */}
        <img src={urls[i]} alt="" draggable={false}
          className={cn('absolute inset-0 m-auto max-h-full max-w-full object-contain', view.z > 1 ? 'cursor-grab' : 'cursor-zoom-in', !touching && 'transition-transform duration-150')}
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})` }} />
        {many && view.z === 1 && (
          <>
            <button type="button" onPointerDown={e => e.stopPropagation()} onClick={() => go(-1)} aria-label="Предыдущее фото" className={cn(btn, 'absolute left-3 top-1/2 -translate-y-1/2')}><ChevronLeft className="size-6" /></button>
            <button type="button" onPointerDown={e => e.stopPropagation()} onClick={() => go(1)} aria-label="Следующее фото" className={cn(btn, 'absolute right-3 top-1/2 -translate-y-1/2')}><ChevronRight className="size-6" /></button>
          </>
        )}
      </div>
      {many && (
        <div className="flex justify-center gap-1.5 overflow-x-auto p-3">
          {urls.map((u, n) => (
            <button key={u + n} type="button" onClick={() => { setI(n); setView({ z: 1, x: 0, y: 0 }) }} aria-label={`Фото ${n + 1}`}
              className={cn('size-12 shrink-0 overflow-hidden rounded-lg ring-2 transition', n === i ? 'ring-white' : 'opacity-50 ring-transparent hover:opacity-100')}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={u} alt="" loading="lazy" className="size-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>,
    document.body,
  )
}
