// Sea legs on the shipment map. A leg goes by water only when both ends are sea ports connected by water
// (Bandar Abbas and Amirabad are both ports, but the Gulf and the Caspian are not connected → that leg is land).
// The path follows sea lanes through the straits instead of a straight line over land.
// ponytail: hand-made lane graph for the routes we run; add a node/port when a new sea route appears.

type LatLng = [number, number]

const NODES: Record<string, LatLng> = {
  // Persian Gulf → Indian Ocean
  gulf: [26.1, 55.6], hormuz: [26.55, 56.45], oman: [25.0, 58.5], arabian: [20.0, 63.0], lakshadweep: [9.0, 74.5],
  ceylon: [5.5, 80.5], andaman: [6.0, 94.5], malacca: [2.8, 100.8], singapore: [1.2, 104.0],
  scs: [12.0, 112.0], hkSea: [21.5, 115.0], taiwan: [23.5, 119.8], ecs: [30.0, 123.5], yellow: [35.0, 123.0],
  korea: [34.2, 128.8], japanSouth: [33.0, 133.5], tokyoBay: [34.6, 139.8],
  // Red Sea → Suez → Mediterranean → Black Sea
  aden: [13.0, 51.0], babMandeb: [12.6, 43.4], redSea: [20.0, 38.5], suez: [29.9, 32.6], portSaid: [31.6, 32.3],
  med: [34.0, 26.0], aegean: [37.5, 25.5], dardanelles: [40.2, 26.4], bosphorus: [41.2, 29.1], blackSea: [43.0, 35.0],
  // Atlantic, Western Med, Europe
  usEast: [39.5, -70.0], midAtlantic: [38.0, -40.0], azores: [37.0, -20.0], gibraltar: [35.95, -5.6],
  medWest: [37.5, 5.0], sicily: [36.8, 12.5], matapan: [35.9, 22.5], finisterre: [43.5, -10.5], channel: [49.9, -3.0], northSea: [53.8, 4.5],
  // Australia ↔ Asia through Indonesia
  tasman: [-34.5, 152.5], coral: [-20.0, 155.0], torres: [-10.3, 142.0], arafura: [-9.5, 130.0], lombok: [-8.8, 115.8], java: [-5.5, 110.0],
  bohai: [38.6, 120.0],
  // US East coast → Panama Canal → North Pacific → Japan. The map ends at the date line: the path leaves at
  // one edge (datelineE) and comes back at the other (datelineW) — draw it with splitAtDateline.
  caribbean: [20.0, -74.0], panama: [9.1, -79.7], pacMexico: [13.0, -100.0], pacEast: [22.0, -130.0], pacHawaii: [30.0, -160.0],
  datelineE: [34.0, -180.0], datelineW: [34.0, 180.0], pacWest: [35.0, 160.0],
  // Caspian (separate basin)
  caspianMid: [41.5, 51.0], caspianSouth: [38.0, 51.5],
}
const LANES: [string, string][] = [
  ['gulf', 'hormuz'], ['hormuz', 'oman'], ['oman', 'arabian'], ['arabian', 'lakshadweep'], ['lakshadweep', 'ceylon'],
  ['ceylon', 'andaman'], ['andaman', 'malacca'], ['malacca', 'singapore'], ['singapore', 'scs'], ['scs', 'hkSea'],
  ['hkSea', 'taiwan'], ['taiwan', 'ecs'], ['ecs', 'yellow'], ['ecs', 'korea'], ['yellow', 'korea'], ['korea', 'japanSouth'], ['japanSouth', 'tokyoBay'],
  ['arabian', 'aden'], ['oman', 'aden'], ['aden', 'babMandeb'], ['babMandeb', 'redSea'], ['redSea', 'suez'], ['suez', 'portSaid'],
  ['portSaid', 'med'], ['med', 'aegean'], ['aegean', 'dardanelles'], ['dardanelles', 'bosphorus'], ['bosphorus', 'blackSea'],
  ['usEast', 'midAtlantic'], ['midAtlantic', 'azores'], ['azores', 'gibraltar'], ['gibraltar', 'medWest'], ['medWest', 'sicily'], ['sicily', 'med'], ['sicily', 'matapan'], ['matapan', 'aegean'],
  ['gibraltar', 'finisterre'], ['midAtlantic', 'finisterre'], ['finisterre', 'channel'], ['channel', 'northSea'],
  ['tasman', 'coral'], ['coral', 'torres'], ['torres', 'arafura'], ['arafura', 'lombok'], ['lombok', 'java'], ['java', 'singapore'],
  ['bohai', 'yellow'],
  ['caspianSouth', 'caspianMid'],
  ['usEast', 'caribbean'], ['caribbean', 'panama'], ['panama', 'pacMexico'], ['pacMexico', 'pacEast'], ['pacEast', 'pacHawaii'],
  ['pacHawaii', 'datelineE'], ['datelineE', 'datelineW'], ['datelineW', 'pacWest'], ['pacWest', 'tokyoBay'],
]
// Port name (as written in shipments / Справочники) → where it is and which lane node it joins.
const PORTS: [RegExp, LatLng, string][] = [
  [/дубай|джебель/i, [25.2048, 55.2708], 'gulf'],
  [/абу-даби/i, [24.4539, 54.3773], 'gulf'],
  [/бандар-аббас/i, [27.1832, 56.2666], 'hormuz'],
  [/циндао|чингдао|шаньдун/i, [36.0671, 120.3826], 'yellow'],
  [/тяньцзинь/i, [39.0, 117.7], 'bohai'],
  [/тайвань/i, [22.6, 120.3], 'taiwan'],
  [/шри ланка|коломбо/i, [6.93, 79.85], 'ceylon'],
  [/австралия|сидней/i, [-33.86, 151.2], 'tasman'],
  [/сша|нью-йорк/i, [40.7128, -74.006], 'usEast'],
  [/англия|великобритания|феликстоу/i, [51.95, 1.35], 'northSea'],
  [/германия|гамбург/i, [53.55, 9.99], 'northSea'],
  [/шанхай/i, [31.2304, 121.4737], 'ecs'],
  [/гонконг|шэньчжень|гуаньчжоу|чжуншань/i, [22.3193, 114.1694], 'hkSea'],
  [/пусан|корея/i, [35.1, 129.04], 'korea'],
  [/иокохама|япония/i, [35.4437, 139.638], 'tokyoBay'],
  [/поти/i, [42.146, 41.6719], 'blackSea'],
  [/амирабад/i, [36.8575, 53.3594], 'caspianSouth'],
  [/баку/i, [40.4093, 49.8671], 'caspianMid'],
  [/актау/i, [43.65, 51.15], 'caspianMid'],
]

export function km(a: LatLng, b: LatLng): number {
  const r = Math.PI / 180, h = Math.sin((b[0] - a[0]) * r / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin((b[1] - a[1]) * r / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(h))
}

// Water path between two places, or null when the leg is not a sea leg.
export function seaPath(from: string, to: string): { path: LatLng[]; km: number } | null {
  const a = PORTS.find(p => p[0].test(from)), b = PORTS.find(p => p[0].test(to))
  if (!a || !b || a === b) return null
  // Dijkstra over the lane graph (a few dozen nodes).
  const dist: Record<string, number> = { [a[2]]: 0 }, prev: Record<string, string> = {}, done = new Set<string>()
  for (;;) {
    const u = Object.keys(dist).filter(n => !done.has(n)).sort((x, y) => dist[x] - dist[y])[0]
    if (!u) return null // different basins
    if (u === b[2]) break
    done.add(u)
    for (const [x, y] of LANES) {
      const v = x === u ? y : y === u ? x : null
      if (v && !done.has(v) && dist[u] + km(NODES[u], NODES[v]) < (dist[v] ?? Infinity)) { dist[v] = dist[u] + km(NODES[u], NODES[v]); prev[v] = u }
    }
  }
  const nodes = [b[2]]
  while (nodes[0] !== a[2]) nodes.unshift(prev[nodes[0]])
  const path: LatLng[] = [a[1], ...nodes.map(n => NODES[n]), b[1]]
  return { path, km: Math.round(path.slice(1).reduce((s, p, i) => s + km(path[i], p), 0)) }
}

// A path that crosses the date line jumps from one edge of the map to the other: cut it there, one line per piece.
export function splitAtDateline(path: LatLng[]): LatLng[][] {
  const parts: LatLng[][] = [[]]
  path.forEach((p, i) => { if (i && Math.abs(p[1] - path[i - 1][1]) > 180) parts.push([]); parts[parts.length - 1].push(p) })
  return parts
}

// Black Sea ↔ Caspian are not connected for containers: the Trans-Caspian route is rail Poti/Batumi → Baku, then the ferry.
// Returns the transfer port a leg has to pass through, or null.
const BLACK_SEA = /поти|батуми/i, CASPIAN = /актау|амирабад|туркменбаши/i
export const BAKU = { name: 'Баку', coord: [40.4093, 49.8671] as LatLng }
export function bridge(from: string, to: string): typeof BAKU | null {
  return (BLACK_SEA.test(from) && CASPIAN.test(to)) || (CASPIAN.test(from) && BLACK_SEA.test(to)) ? BAKU : null
}

// Port not typed in: the usual way to that border, so the map does not send a ship by road across a continent.
// A guess, shown as one — a port typed into the shipment always wins.
// ponytail: three rules for the corridors we run; add a rule when a new corridor appears.
const CHINA_BORDER = /алтынкол|достык|калжат|нурлы жол|хоргос/i
const CHINA_MAINLAND = /циндао|чингдао|шаньдун|тяньцзинь|шанхай|шэньчжень|гуаньчжоу|чжуншань|чэнгду|чуньцинь|дэчжоу/i
const SOUTH_BORDER = /темир-баба|сары-агаш|конысбаев|сарахс/i
const ATLANTIC = /сша|нью-йорк|англия|великобритания|феликстоу|германия|гамбург/i
export function impliedStops(origin: string | null, border: string | null): string[] {
  if (!origin || !border || !PORTS.some(p => p[0].test(origin)) || CHINA_MAINLAND.test(origin)) return [] // inland or China mainland: by land
  if (CHINA_BORDER.test(border)) return ['Циндао'] // by sea to China, then rail to the border
  if (/актау/i.test(border)) return ATLANTIC.test(origin) ? ['Поти'] : ['Бандар-Аббас', 'Амирабад'].filter(p => !origin.includes(p)) // Black Sea + Baku ferry, or Iran + Caspian ferry
  if (SOUTH_BORDER.test(border)) return /бандар-аббас/i.test(origin) ? [] : ['Бандар-Аббас'] // by sea to Iran, then by land
  return []
}
