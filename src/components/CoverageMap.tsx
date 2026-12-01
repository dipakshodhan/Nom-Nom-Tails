import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { ServiceableArea } from '../types'

const BENGALURU: L.LatLngTuple = [12.9716, 77.5946]
/** Each pincode is drawn as a soft circle of roughly this radius around its centre point. */
const RADIUS_M = 1800

const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

interface Props {
  areas: ServiceableArea[]
  zoneColor: (zone: string) => string
  /** Pincode to fly to and open, e.g. when tapped in the list. */
  focus?: string | null
}

/** Bengaluru map (Leaflet + OpenStreetMap, no API key) with a shaded circle per active delivery pincode. */
export default function CoverageMap({ areas, zoneColor, focus }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const layers = useRef(new Map<string, L.Circle>())

  useEffect(() => {
    if (!el.current) return
    const m = L.map(el.current, { center: BENGALURU, zoom: 11, scrollWheelZoom: false, attributionControl: true })
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(m)
    map.current = m
    return () => {
      m.remove()
      map.current = null
    }
  }, [])

  useEffect(() => {
    const m = map.current
    if (!m) return
    const group = L.featureGroup()
    layers.current.clear()
    for (const a of areas) {
      if (a.latitude == null || a.longitude == null) continue
      const color = zoneColor(a.zone)
      const circle = L.circle([a.latitude, a.longitude], { radius: RADIUS_M, color, weight: 1.5, fillColor: color, fillOpacity: 0.22 })
      const localities = a.localities.length ? `<div style="margin-top:4px;color:#65544a">${esc(a.localities.join(', '))}</div>` : ''
      circle.bindPopup(
        `<div style="font-family:Nunito,system-ui,sans-serif;max-width:240px"><b style="font-size:14px">${esc(a.pincode)}</b> · ${esc(a.areaName)}
         <div style="font-size:11px;color:#a8978b;margin-top:2px">${esc(a.zone)}</div>${localities}</div>`,
      )
      circle.bindTooltip(`${a.pincode} · ${a.areaName}`, { sticky: true, direction: 'top' })
      circle.addTo(group)
      layers.current.set(a.pincode, circle)
    }
    group.addTo(m)
    if (group.getLayers().length) m.fitBounds(group.getBounds(), { padding: [24, 24], maxZoom: 13 })
    return () => {
      group.remove()
    }
  }, [areas, zoneColor])

  useEffect(() => {
    if (!focus || !map.current) return
    const c = layers.current.get(focus)
    if (!c) return
    map.current.flyTo(c.getLatLng(), 13, { duration: 0.6 })
    c.openPopup()
  }, [focus])

  return (
    <div
      ref={el}
      className="w-full h-[320px] sm:h-[420px] md:h-[480px] rounded-2xl overflow-hidden border border-gray-100 bg-gray-100 isolate"
      role="region"
      aria-label="Map of our delivery areas in Bengaluru"
    />
  )
}
