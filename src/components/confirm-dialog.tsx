'use client'

import { createRoot } from 'react-dom/client'

// Our own confirmation window instead of window.confirm(): embedded browsers (the app pane, some PWAs)
// answer confirm() with «no» without showing it, so deletes silently did nothing.
// z-[3000]: above every modal and popover in the app (they go up to 2000).
// Usage: if (!(await confirmDialog('Удалить договор?'))) return
export function confirmDialog(message: string, confirmLabel = 'Подтвердить'): Promise<boolean> {
  return new Promise(resolve => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    const done = (ok: boolean) => { root.unmount(); host.remove(); resolve(ok) }
    root.render(
      <div data-overlay className="fixed inset-0 z-[3000] flex items-end justify-center md:items-center md:p-4" onClick={() => done(false)}
        onKeyDown={e => { if (e.key === 'Escape') done(false) }}>
        <div className="absolute inset-0 bg-black/30 backdrop-blur-sm animate-in fade-in duration-150" />
        <div role="alertdialog" aria-modal="true" aria-label={message} onClick={e => e.stopPropagation()}
          className="relative mx-3 mb-3 w-full rounded-[24px] border border-white/60 bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-[0_12px_40px_-4px_rgba(15,23,42,0.25)] animate-in slide-in-from-bottom duration-200 md:mx-0 md:mb-0 md:max-w-[400px] md:zoom-in-95">
          <p className="whitespace-pre-line text-[14px] leading-relaxed text-slate-800">{message}</p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={() => done(false)} className="inline-flex h-9 items-center rounded-lg border border-slate-200 bg-white px-4 text-[13px] font-medium text-slate-700 hover:bg-slate-50">Отмена</button>
            <button type="button" autoFocus onClick={() => done(true)} className="inline-flex h-9 items-center rounded-lg bg-slate-900 px-4 text-[13px] font-medium text-white hover:bg-slate-800">{confirmLabel}</button>
          </div>
        </div>
      </div>,
    )
  })
}
