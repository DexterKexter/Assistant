// «На продажу»: a container we buy and sell on later — the carrier sees it as SOC. A plain switch, not a type pill.
export function SaleSwitch({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="mt-2 inline-flex cursor-pointer select-none items-center gap-2">
      <input type="checkbox" role="switch" className="peer sr-only" checked={checked} onChange={e => onChange(e.target.checked)} />
      <span className="relative h-5 w-9 shrink-0 rounded-full bg-slate-200 transition-colors after:absolute after:left-0.5 after:top-0.5 after:size-4 after:rounded-full after:bg-white after:shadow-sm after:transition-transform peer-checked:bg-indigo-500 peer-checked:after:translate-x-4 peer-focus-visible:ring-2 peer-focus-visible:ring-indigo-500/30" />
      <span className="text-[12px] font-medium text-slate-700">На продажу</span>
      <span className="text-[11px] text-slate-400">перевозчику SOC</span>
    </label>
  )
}
