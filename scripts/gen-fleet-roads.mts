// Road geometry for the land legs of the map on «Обзор», asked from OSRM once and kept in src/lib/fleet-roads.json,
// so the map draws real roads at once and does not depend on the demo router.
// Run: npx tsx scripts/gen-fleet-roads.mts   (again after adding an origin or a border below; finished legs are kept)
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fleetPosition } from '../src/lib/fleet-position'
import { bridge, seaPath } from '../src/lib/sea-route'
import { getCoord } from '../src/lib/places'
import { roadKey } from '../src/lib/fleet-roads'

type P = [number, number]
const ORIGINS = ['Дубай', 'Абу-Даби', 'Шэньчжень', 'Гуаньчжоу', 'Чжуншань', 'Гонконг', 'Тайвань', 'Шанхай', 'Чингдао', 'Шаньдун', 'Дэчжоу', 'Тяньцзинь', 'Чэнгду', 'Чуньцинь',
  'Япония', 'Корея', 'Пусан', 'Шри Ланка', 'Австралия', 'США', 'Англия', 'Германия', 'Швейцария']
const BORDERS = ['Актау Порт', 'Темир-Баба', 'Сары-агаш', 'Конысбаев', 'Алтынколь', 'Достык', 'Калжат', 'Нурлы Жолы']
const FILE = 'src/lib/fleet-roads.json'

// Douglas–Peucker, tolerance in degrees (0.01° ≈ 1 km): smooth at the zooms the map allows, a few hundred points a leg.
function simplify(pts: P[], tol: number): P[] {
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1
  const stack: [number, number][] = [[0, pts.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()!
    const [ax, ay] = pts[a], dx = pts[b][0] - ax, dy = pts[b][1] - ay, len = Math.hypot(dx, dy) || 1
    let worst = 0, at = -1
    for (let i = a + 1; i < b; i++) { const d = Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / len; if (d > worst) { worst = d; at = i } }
    if (worst > tol) { keep[at] = 1; stack.push([a, at], [at, b]) }
  }
  return pts.filter((_, i) => keep[i])
}

const legs = new Map<string, [P, P, string]>()
for (const origin of ORIGINS) for (const border of BORDERS) {
  const { route } = fleetPosition({ origin, port: null, via: null, destination_station: border, destination_city: null, departure_date: null, export_date: null, via_date: null, arrival_date: null, customs_date: null, truck_date: null })
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1], via = bridge(a, route[i]), b = via ? via.name : route[i]
    if (!via && seaPath(a, b)) continue
    const ca = getCoord(a), cb = getCoord(b)
    if (ca && cb) legs.set(roadKey(ca, cb), [ca, cb, `${a} → ${b}`])
  }
}

const out: Record<string, P[]> = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {}
let n = 0
for (const [key, [a, b, name]] of legs) {
  n++
  if (out[key]) continue
  const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${a[1]},${a[0]};${b[1]},${b[0]}?overview=full&geometries=geojson`).then(r => r.json()).catch(() => null)
  const c: [number, number][] | undefined = r?.routes?.[0]?.geometry?.coordinates
  if (!c) { console.log(`${n}/${legs.size} ${name}: no route`); continue }
  out[key] = simplify(c.map(([lng, lat]) => [lat, lng] as P), 0.01).map(([la, ln]) => [+la.toFixed(3), +ln.toFixed(3)] as P)
  console.log(`${n}/${legs.size} ${name}: ${c.length} → ${out[key].length} points`)
  writeFileSync(FILE, JSON.stringify(out))
  await new Promise(r => setTimeout(r, 1100)) // demo router: about one request a second
}
console.log('legs:', Object.keys(out).length, 'file:', Math.round(JSON.stringify(out).length / 1024), 'KB')
