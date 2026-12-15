/**
 * Map pins and delivery order for the community food routes.
 * Pins come from the Google Maps links saved on each drop (short maps.app.goo.gl links are followed
 * to the full link, which carries the coordinates). Distances are straight-line (no paid map API).
 */
export type Pin = { lat: number; lng: number }

const valid = (lat: number, lng: number) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0)

/** Coordinates written in a Google Maps link, if any. The exact place (!3d…!4d…) wins over the map centre (@…). */
export function pinFromText(text: string): Pin | null {
  const s = decodeURIComponent(text.replace(/\+/g, ' '))
  const tries = [
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/,
    /[?&](?:q|query|ll|destination|daddr|center)=(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/,
    /\/(?:place|search|dir)\/[^/]*?(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/,
    /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
    /^\s*(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)\s*$/,
  ]
  for (const re of tries) {
    const m = s.match(re)
    if (m) {
      const lat = Number(m[1])
      const lng = Number(m[2])
      if (valid(lat, lng)) return { lat, lng }
    }
  }
  return null
}

/** Only Google Maps hosts are ever fetched (never an address someone typed in). */
const MAP_HOSTS = /^(maps\.app\.goo\.gl|goo\.gl|maps\.google\.[a-z.]+|(www\.)?google\.[a-z.]+)$/i
export function isMapsLink(url: string) {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && MAP_HOSTS.test(u.hostname)
  } catch {
    return false
  }
}

type Fetcher = (url: string, init: RequestInit) => Promise<Response>

/** Follows a Google Maps link (up to 5 redirects) until its coordinates show up. */
export async function resolvePin(url: string, fetcher: Fetcher = fetch): Promise<Pin | null> {
  const direct = pinFromText(url)
  if (direct) return direct
  let next = url
  for (let hop = 0; hop < 5; hop++) {
    if (!isMapsLink(next)) return null
    const res = await fetcher(next, { redirect: 'manual', signal: AbortSignal.timeout(6000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; route-planner)' } })
    const to = res.headers.get('location')
    if (to) {
      next = new URL(to, next).toString()
      const pin = pinFromText(next)
      if (pin) return pin
      continue
    }
    if (!res.ok) return null
    // Some links land on a page; its own canonical link carries the place.
    const body = (await res.text()).slice(0, 400_000)
    return pinFromText(body.match(/https:\/\/www\.google\.[a-z.]+\/maps\/[^"'\s<>]+/)?.[0] ?? '') ?? pinFromText(body.match(/!3d-?\d+\.\d+!4d-?\d+\.\d+/)?.[0] ?? '')
  }
  return null
}

/** Straight-line distance in km. */
export function km(a: Pin, b: Pin) {
  const R = 6371
  const rad = Math.PI / 180
  const dLat = (b.lat - a.lat) * rad
  const dLng = (b.lng - a.lng) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

/** Length of a run from the start through the stops in the given order (not back to the start). */
export function pathKm(start: Pin | null, stops: Pin[]) {
  let total = 0
  let at = start ?? stops[0]
  for (const p of stops) {
    if (at) total += km(at, p)
    at = p
  }
  return total
}

/**
 * Shortest-looking order through the stops from the start: nearest next stop first, then
 * 2-opt (reverse any stretch that makes the run shorter) until nothing improves.
 * Returns indexes into `stops`.
 */
export function bestOrder(start: Pin | null, stops: Pin[]): number[] {
  const n = stops.length
  if (n < 2) return stops.map((_, i) => i)
  const left = new Set(stops.map((_, i) => i))
  const order: number[] = []
  let at: Pin = start ?? stops[0]
  if (!start) {
    order.push(0)
    left.delete(0)
  }
  while (left.size) {
    let best = -1
    let bestKm = Infinity
    for (const i of left) {
      const d = km(at, stops[i])
      if (d < bestKm) [best, bestKm] = [i, d]
    }
    order.push(best)
    left.delete(best)
    at = stops[best]
  }
  const pt = (k: number) => (k < 0 ? start! : stops[order[k]])
  const first = start ? 0 : 1 // without a start point the first stop stays first
  let improved = true
  for (let round = 0; improved && round < 50; round++) {
    improved = false
    for (let i = first; i < n - 1; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = pt(i - 1)
        const b = pt(i)
        const c = pt(j)
        const d = j + 1 < n ? pt(j + 1) : null
        const before = km(a, b) + (d ? km(c, d) : 0)
        const after = km(a, c) + (d ? km(b, d) : 0)
        if (after < before - 1e-9) {
          order.splice(i, j - i + 1, ...order.slice(i, j + 1).reverse())
          improved = true
        }
      }
    }
  }
  return order
}
