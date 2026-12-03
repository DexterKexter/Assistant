import { impliedStops } from './sea-route'

// Where an active container is right now, for the map on «Обзор». The route is the named points it passes
// (origin → transshipment port → intermediate point → KZ border → city); the last filled date says how far it got.
// Port and intermediate point not typed in: the usual ones for that border (impliedStops), same as on the shipment map.
export type FleetStatus = 'loading' | 'transit' | 'border' | 'truck'
export const FLEET_STATUS: Record<FleetStatus, { label: string; color: string }> = {
  loading: { label: 'Загрузка', color: '#94a3b8' },
  transit: { label: 'В пути', color: '#6366f1' },
  border: { label: 'На границе', color: '#f59e0b' },
  truck: { label: 'Авто к клиенту', color: '#10b981' },
}

export type FleetShipment = {
  kind?: string | null; origin: string | null; port: string | null; via: string | null
  destination_station: string | null; destination_city: string | null
  departure_date: string | null; export_date: string | null; via_date: string | null
  arrival_date: string | null; customs_date: string | null; release_date?: string | null; truck_date: string | null
}

// stop = index into the route where it stands; on the move it is between stop and stop + 1.
// border = index of the KZ border point in the route (-1: none).
export function fleetPosition(s: FleetShipment): { route: string[]; border: number; stop: number; moving: boolean; status: FleetStatus; since: string | null } {
  const pts: { name: string; date: string | null }[] = []
  const add = (name: string | null, date: string | null) => { if (name?.trim()) pts.push({ name: name.trim(), date }) }
  if (s.kind !== 'customs') {
    add(s.origin, s.departure_date); add(s.port, s.export_date); add(s.via, s.via_date)
    if (!s.port?.trim() && !s.via?.trim()) for (const name of impliedStops(s.origin, s.destination_station)) add(name, null)
  }
  add(s.destination_station, s.arrival_date || s.customs_date || (s.kind === 'customs' ? s.release_date || '' : null))
  const border = pts.length - 1
  add(s.destination_city, null)
  const route = pts.map(p => p.name)

  if (s.truck_date && border >= 0 && border < route.length - 1) return { route, border, stop: border, moving: true, status: 'truck', since: s.truck_date }
  if (s.kind === 'customs') return { route, border, stop: Math.max(border, 0), moving: false, status: 'border', since: s.customs_date }
  if (!s.departure_date) return { route, border, stop: 0, moving: false, status: 'loading', since: null }

  // Last point it has reached; the origin counts as passed once it left.
  let last = 0
  pts.forEach((p, i) => { if (i > 0 && i <= border && p.date) last = i })
  if (last === border && border > 0) return { route, border, stop: border, moving: false, status: 'border', since: pts[border].date }
  return { route, border, stop: last, moving: last < route.length - 1, status: 'transit', since: pts[last].date || s.departure_date }
}
