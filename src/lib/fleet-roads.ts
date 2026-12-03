import roads from './fleet-roads.json'

// Road geometry of the land legs we run, made by scripts/gen-fleet-roads.mts. Keyed by the two ends' coordinates,
// so two spellings of one place share a road.
type P = [number, number]
export const roadKey = (a: P, b: P) => `${a.join(',')}|${b.join(',')}`
export const savedRoad = (a: P, b: P) => (roads as unknown as Record<string, P[]>)[roadKey(a, b)] ?? null
