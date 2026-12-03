'use client'

import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { createClient } from '@/lib/supabase/client'
import { useShipmentModal } from '@/lib/shipment-modal'
import { roadRoute } from '@/components/shipment-map'
import { getCoord } from '@/lib/places'
import { savedRoad } from '@/lib/fleet-roads'
import { bridge, seaPath, splitAtDateline } from '@/lib/sea-route'
import { FLEET_STATUS, fleetPosition, type FleetShipment, type FleetStatus } from '@/lib/fleet-position'
import { cn, fmtDate } from '@/lib/utils'

type LatLng = [number, number]
type Row = FleetShipment & { id: string; container_number: string | null; client: { name: string } | null }
// from = the place it stands at or left last; legs = what it still has to run from there (empty when it stands).
type Item = { id: string; number: string; client: string; border: string; city: string; status: FleetStatus; since: string | null; from: string; legs: [string, string][] }

const COLS = 'id, kind, container_number, client:clients(name), origin, port, via, destination_station, destination_city, departure_date, export_date, via_date, arrival_date, customs_date, release_date, truck_date'
const SEA = '#0ea5e9'
const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const days = (d: string | null) => (d ? Math.max(0, Math.round((Date.now() - new Date(d).getTime()) / 86400000)) : null)

function toItem(r: Row): Item | null {
  const pos = fleetPosition(r)
  const from = pos.route[pos.stop]
  if (!from || !getCoord(from)) return null
  // On the way: the rest of the route up to the border (a truck: border → city). Points the map does not know are skipped.
  const rest = pos.moving ? pos.route.slice(pos.stop, (pos.status === 'truck' ? pos.stop + 1 : Math.max(pos.border, pos.stop + 1)) + 1).filter(getCoord) : []
  return {
    id: r.id, number: r.container_number || 'Без номера', client: r.client?.name || '—', border: r.destination_station || '—', city: r.destination_city || '—',
    status: pos.status, since: pos.since, from, legs: rest.slice(1).map((b, i) => [rest[i], b]),
  }
}

// Road geometry of a land leg: the ones we run are in the project (fleet-roads.json, precise). A leg that is not there
// yet is asked from OSRM (rough, one request at a time) and kept in the browser — rerun scripts/gen-fleet-roads.mts.
const roads = new Map<string, Promise<LatLng[] | null>>()
let queue: Promise<unknown> = Promise.resolve()
function road(a: string, b: string): Promise<LatLng[] | null> {
  const key = `road:${a}|${b}`
  if (!roads.has(key)) {
    let saved: LatLng[] | null = savedRoad(getCoord(a)!, getCoord(b)!)
    if (!saved) try { saved = JSON.parse(localStorage.getItem(key) ?? 'null') } catch {}
    const fetched = () => roadRoute(getCoord(a)!, getCoord(b)!).then(r => {
      if (r) try { localStorage.setItem(key, JSON.stringify(r.path)) } catch {}
      return r?.path ?? null
    })
    const p = saved ? Promise.resolve(saved) : queue.then(fetched)
    if (!saved) queue = p
    roads.set(key, p)
  }
  return roads.get(key)!
}

// «Обзор»: every container that is not delivered yet.
// A number on a place = containers standing there, or that left it and are on the way (their routes run from it).
// Routes follow the same rules as the shipment map: sea legs dashed along the sea lanes, the Trans-Caspian through
// Baku, land legs along real roads; a port not typed in is the usual one for that border.
export function FleetMap() {
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const layer = useRef<L.LayerGroup | null>(null)
  const [items, setItems] = useState<Item[] | null>(null)
  const [missing, setMissing] = useState<string[]>([])
  const [hidden, setHidden] = useState<Set<FleetStatus>>(new Set())
  const [zoom, setZoom] = useState(0) // redraw on zoom: place names are thinned out per zoom level
  const { openShipment } = useShipmentModal()

  useEffect(() => {
    createClient().from('shipments').select(COLS).is('delivery_date', null).eq('is_completed', false).limit(2000)
      .then(({ data }) => {
        const all = ((data as unknown as Row[]) ?? []).map(r => [r, toItem(r)] as const)
        setItems(all.flatMap(([, it]) => (it ? [it] : [])))
        setMissing(all.filter(([, it]) => !it).map(([r]) => r.container_number || 'Без номера'))
      })
  }, [])

  useEffect(() => {
    if (!box.current) return
    const m = L.map(box.current, { minZoom: 2, maxZoom: 7, scrollWheelZoom: false, maxBounds: [[-85, -180], [85, 180]], maxBoundsViscosity: 1 })
    // Same keyless Esri light-gray canvas as the shipment map; no label layer — our own place names are enough.
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', { maxZoom: 7, noWrap: true, attribution: '© Esri' }).addTo(m)
    m.attributionControl.setPrefix(false)
    m.fitBounds([[0, 30], [57, 142]]) // Suez → Japan, KZ and RF: where nearly everything runs; the rest is a drag away
    m.on('zoomend', () => setZoom(m.getZoom()))
    layer.current = L.layerGroup().addTo(m)
    map.current = m
    const ro = new ResizeObserver(() => m.invalidateSize())
    ro.observe(box.current)
    return () => { ro.disconnect(); m.remove(); map.current = null }
  }, [])

  useEffect(() => {
    const m = map.current, g = layer.current
    if (!m || !g || !items) return
    g.clearLayers()
    const shown = items.filter(i => !hidden.has(i.status))

    // Click on a number or a line: the containers behind it, each opens its shipment.
    const list = <T extends L.Layer>(target: T, title: string, sub: string, color: string, rows: Item[]) => {
      const n = rows.length
      const html = [...rows].sort((a, b) => (a.since ?? '').localeCompare(b.since ?? '')).slice(0, 80).map(i =>
        `<button type="button" data-id="${i.id}" style="display:flex;width:100%;gap:8px;align-items:baseline;padding:4px 0;text-align:left;background:none;border:0;border-top:1px solid #f1f5f9;cursor:pointer"><b style="font:600 12px ui-monospace,monospace;color:#0f172a">${esc(i.number)}</b><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#64748b;font-size:12px">${esc(i.client)} · ${esc(i.border)} → ${esc(i.city)}</span><span style="color:#94a3b8;font-size:11px;white-space:nowrap">${i.since ? `${fmtDate(i.since)} · ${days(i.since)} д` : ''}</span></button>`).join('')
      return target
        .bindPopup(`<div style="width:320px;max-height:260px;overflow:auto"><p style="margin:0 0 2px;font:600 13px Inter,sans-serif;color:#0f172a">${esc(title)}</p><p style="margin:0 0 6px;font:500 12px Inter,sans-serif;color:${color}">${esc(sub)} · ${n}</p>${html}${n > 80 ? `<p style="margin:4px 0 0;color:#94a3b8;font-size:11px">и ещё ${n - 80}</p>` : ''}</div>`, { maxWidth: 360 })
        .on('popupopen', e => e.popup.getElement()?.querySelectorAll<HTMLButtonElement>('[data-id]').forEach(b => { b.onclick = () => { m.closePopup(); openShipment(b.dataset.id!) } }))
    }

    // Routes: every leg once, thicker = more containers still have to run it.
    const legs = new Map<string, { a: string; b: string; rows: Item[] }>()
    for (const it of shown) for (const [a, b] of it.legs) { const k = `${a}|${b}`; legs.set(k, { a, b, rows: [...(legs.get(k)?.rows ?? []), it] }) }
    for (const { a, b, rows } of legs.values()) {
      const ca = getCoord(a)!, cb = getCoord(b)!, weight = 1.5 + Math.min(Math.sqrt(rows.length) * 0.3, 3), truck = rows.every(r => r.status === 'truck')
      const land = truck ? FLEET_STATUS.truck.color : FLEET_STATUS.transit.color
      // A line and its wide invisible twin to hover and click.
      const draw = (flat: LatLng[], sea: boolean, what: string) => {
        const path = sea ? splitAtDateline(flat) : flat
        const line = L.polyline(path, { color: sea ? SEA : land, weight, opacity: 1, dashArray: sea ? '4, 6' : undefined, lineJoin: 'round', lineCap: sea ? 'butt' : 'round', smoothFactor: 1.5, interactive: false }).addTo(g)
        const hit = list(L.polyline(path, { weight: 14, opacity: 0 }).addTo(g), `${a} → ${b}`, what, sea ? SEA : land, rows)
          .bindTooltip(`${a} → ${b} · ${what} · ${rows.length}`, { className: 'map-tooltip', sticky: true })
        return { line, hit }
      }
      const byRoad = (x: string, y: string, cx: LatLng, cy: LatLng, what: string) => {
        const { line, hit } = draw([cx, cy], false, what)
        line.setStyle({ opacity: 0.3, dashArray: '2, 6' }) // straight and faint until the road arrives
        road(x, y).then(path => { if (path && g.hasLayer(line)) { line.setLatLngs(path); line.setStyle({ opacity: 1, dashArray: undefined }); hit.setLatLngs(path) } })
      }
      const via = bridge(a, b), sea = seaPath(a, b)
      if (via) { byRoad(a, via.name, ca, via.coord, 'ж/д до Баку'); draw(seaPath(via.name, b)?.path ?? [via.coord, cb], true, 'паром') }
      else if (sea) draw(sea.path, true, 'море')
      else byRoad(a, b, ca, cb, truck ? 'авто' : 'по суше')
    }

    // Numbers: one per place and status. Two statuses at one place sit side by side.
    const SLOT: Record<FleetStatus, number> = { loading: -1, transit: 0, border: 0, truck: 1 }
    const weight = new Map<string, number>()
    for (const rows of Map.groupBy(shown, i => `${i.status}|${i.from}`).values()) {
      const { from, status } = rows[0], st = FLEET_STATUS[status], n = rows.length, size = Math.round(Math.min(22 + Math.sqrt(n) * 1.6, 46))
      weight.set(from, Math.max(weight.get(from) ?? 0, size))
      const sub = status === 'transit' ? 'Выехали отсюда, в пути' : status === 'truck' ? 'Авто выехало отсюда' : st.label
      list(L.marker(getCoord(from)!, {
        zIndexOffset: 1000 + n, title: `${from} · ${sub}: ${n}`,
        icon: L.divIcon({ className: '', iconSize: [size, size], iconAnchor: [size / 2 - SLOT[status] * (size + 2), size / 2], html: `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${st.color};border:2px solid #fff;box-shadow:0 2px 6px rgba(15,23,42,.25);display:flex;align-items:center;justify-content:center;color:#fff;font:600 11px/1 Inter,sans-serif;cursor:pointer">${n}</div>` }),
      }).addTo(g), from, sub, st.color, rows)
    }

    // Place names: big places first; a name that would run into one already drawn is skipped until you zoom in.
    const ends = new Set(shown.flatMap(i => [i.from, ...i.legs.map(l => l[1])]))
    const drawn: L.Point[] = []
    for (const name of [...ends].sort((a, b) => (weight.get(b) ?? 0) - (weight.get(a) ?? 0))) {
      const c = getCoord(name)!, px = m.latLngToContainerPoint(c), r = (weight.get(name) ?? 0) / 2
      const clash = drawn.some(d => Math.abs(d.y - px.y) < 14 && Math.abs(d.x - px.x) < 90)
      if (!clash) drawn.push(px)
      L.marker(c, {
        interactive: false, zIndexOffset: -1000,
        icon: L.divIcon({ className: '', iconSize: [6, 6], iconAnchor: [3, 3], html: `<div style="position:relative;width:6px;height:6px;border-radius:50%;background:#475569">${clash ? '' : `<span style="position:absolute;left:${Math.round(r) + 8}px;top:50%;transform:translateY(-50%);white-space:nowrap;font:600 11px Inter,sans-serif;color:#334155;text-shadow:0 0 3px #fff,0 0 3px #fff,0 0 3px #fff">${esc(name)}</span>`}</div>` }),
      }).addTo(g)
    }
  }, [items, hidden, zoom, openShipment])

  const count = (s: FleetStatus) => items?.filter(i => i.status === s).length ?? 0
  const toggle = (s: FleetStatus) => setHidden(h => { const n = new Set(h); if (n.has(s)) n.delete(s); else n.add(s); return n })

  return (
    <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-900/[0.04] shadow-[0_1px_3px_0_rgba(15,23,42,0.03),0_4px_16px_-4px_rgba(15,23,42,0.06)]">
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
        <h2 className="font-heading text-[14px] font-semibold text-slate-900">Где контейнеры</h2>
        <div className="flex flex-wrap gap-1">
          {(Object.keys(FLEET_STATUS) as FleetStatus[]).map(s => (
            <button key={s} type="button" onClick={() => toggle(s)} aria-pressed={!hidden.has(s)}
              className={cn('flex h-7 items-center gap-1.5 rounded-md px-2 text-[12px] font-medium transition-colors hover:bg-slate-50', hidden.has(s) ? 'text-slate-300' : 'text-slate-600')}>
              <span className="size-2 rounded-full" style={{ background: hidden.has(s) ? '#e2e8f0' : FLEET_STATUS[s].color }} />
              {FLEET_STATUS[s].label}<span className="tabular-nums text-slate-400">{count(s)}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="relative">
        <div ref={box} className="h-[320px] w-full md:h-[460px]" />
        {items === null && <div className="absolute inset-0 animate-pulse bg-slate-50" />}
        <p className="absolute bottom-2 left-2 z-[400] flex items-center gap-3 rounded-md bg-white/90 px-2 py-1 text-[11px] text-slate-500">
          <span className="flex items-center gap-1.5"><span className="w-5 border-t-2 border-dashed" style={{ borderColor: SEA }} />море</span>
          <span className="flex items-center gap-1.5"><span className="w-5 border-t-2" style={{ borderColor: FLEET_STATUS.transit.color }} />суша</span>
          {missing.length > 0 && <span title={missing.join(', ')}>без точки: {missing.length}</span>}
        </p>
      </div>
    </div>
  )
}
