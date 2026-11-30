// Next-point hints in the request form: after each filled point, the most common value for the next one.
// Counted from past shipments, conditioned on the nearest filled point before it (same column, same value).
// Until history exists for a pair (port / transit are new fields), a known default route is offered without a percent.

export const ROUTE_KEYS = ['origin', 'port', 'transit', 'station', 'destination'] as const
export type RouteKey = (typeof ROUTE_KEYS)[number]
export type RouteRow = Partial<Record<RouteKey, string | null>>
export type Hint = { value: string; pct: number | null }

// ponytail: the routes the manager described; real counts take over as soon as there are any.
const DEFAULTS: Partial<Record<RouteKey, Record<string, string>>> = {
  port: { 'Дубай': 'Бандар-Аббас', 'Абу-Даби': 'Бандар-Аббас' },
  transit: { 'Бандар-Аббас': 'Амирабад' },
  station: { 'Амирабад': 'Актау Порт' },
}

const MIN_SAMPLE = 5

export function routeHints(rows: RouteRow[], draft: RouteRow, key: RouteKey, limit = 3): Hint[] {
  const i = ROUTE_KEYS.indexOf(key)
  const prevKey = ROUTE_KEYS.slice(0, i).reverse().find(k => draft[k])
  if (!prevKey || draft[key]) return []
  const prev = draft[prevKey]!
  const counts = new Map<string, number>()
  let total = 0
  for (const r of rows) {
    const v = r[key]?.trim()
    if (r[prevKey]?.trim() !== prev || !v) continue
    // Only rows whose points in between are empty, like the draft's: «origin → station» skips port/transit.
    if (ROUTE_KEYS.slice(ROUTE_KEYS.indexOf(prevKey) + 1, i).some(k => r[k]?.trim())) continue
    counts.set(v, (counts.get(v) ?? 0) + 1)
    total++
  }
  // Fewer than MIN_SAMPLE past routes: the values are shown, a percent would be noise.
  if (total) return [...counts].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([value, n]) => ({ value, pct: total < MIN_SAMPLE ? null : Math.round(n / total * 100) }))
  const def = DEFAULTS[key]?.[prev]
  return def ? [{ value: def, pct: null }] : []
}

// Step by step: hints only for the first empty point after the last filled one that has any.
export function nextHints(rows: RouteRow[], draft: RouteRow): { key: RouteKey; hints: Hint[] } | null {
  const last = ROUTE_KEYS.reduce((acc, k, i) => (draft[k] ? i : acc), -1)
  for (const key of ROUTE_KEYS.slice(last + 1)) {
    const hints = routeHints(rows, draft, key)
    if (hints.length) return { key, hints }
  }
  return null
}
