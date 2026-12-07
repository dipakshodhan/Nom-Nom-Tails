/**
 * Google Maps links for the delivery run (the admin app's mapsLink in admin/lib.js follows the same
 * rules): the GPS pin when the customer shared one; otherwise a cleaned-up place that Maps can
 * find. Typed addresses start with house names and numbers ("No 51/3 Harani Sitaram nilaya") that
 * Maps can't route to, so we keep only the road parts (13th Cross, 6th Main) and add the area,
 * city and PIN. "dir" links open turn-by-turn navigation in the Google Maps app on a phone.
 */
export interface Place { lat?: number | string | null; lng?: number | string | null; line1?: string | null; line2?: string | null; city?: string | null; pin?: string | null }

const ROAD = /\b(cross|main|road|rd|street|st|lane|ln|layout|nagar|block|stage|phase|sector|colony|extension|extn|circle|avenue|marg|halli|palya|pura|puram|garden|park|town)\b/i
const LANDMARK = /^(opp|opposite|near|nr|behind|beside|next to|above|below|in front of)\b/i
const HOUSE = /^(no|door no|flat|flat no|house no|h ?no|#)\.?\s*[\w/-]+\s*/i

/** Road parts of a typed address: "13th cross", "6th main". Drops house names, numbers and landmarks. */
export function roadParts(a: Place) {
  return [a.line1, a.line2]
    .filter(Boolean)
    .join(',')
    .split(/[,\n]+/)
    .map((p) => p.trim().replace(HOUSE, '').trim())
    .filter((p) => p && ROAD.test(p) && !LANDMARK.test(p))
    .slice(0, 3)
}

/** Where to send Google Maps: "12.97,77.59", or "13th cross, 6th main, Malleswaram, Bangalore 560003". */
export function placeOf(a: Place, area = '') {
  const lat = a.lat == null || a.lat === '' ? NaN : Number(a.lat)
  const lng = a.lng == null || a.lng === '' ? NaN : Number(a.lng)
  if (Number.isFinite(lat) && Number.isFinite(lng)) return `${lat},${lng}`
  const city = (a.city ?? '').trim()
  const parts = [...roadParts(a), area && area.toLowerCase() !== city.toLowerCase() ? area : '', [city, a.pin].filter(Boolean).join(' ')]
  return parts.filter(Boolean).join(', ')
}

/** Navigate to one stop. */
export function navUrl(a: Place | null | undefined, area = '') {
  const place = a ? placeOf(a, area) : ''
  return place ? `https://www.google.com/maps/dir/?${new URLSearchParams({ api: '1', destination: place, travelmode: 'driving' })}` : ''
}

/** One route through several stops in order (Google allows up to 9 waypoints plus the destination). */
export function routeUrl(stops: { address: Place | null | undefined; area?: string }[]) {
  const places = stops.filter((s) => s.address).map((s) => placeOf(s.address!, s.area)).filter(Boolean).slice(0, 10)
  if (!places.length) return ''
  const destination = places.pop()!
  const p = new URLSearchParams({ api: '1', destination, travelmode: 'driving' })
  if (places.length) p.set('waypoints', places.join('|'))
  return `https://www.google.com/maps/dir/?${p}`
}
