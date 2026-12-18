/**
 * Map pins and delivery order for the community food routes.
 * Pins come from the Google Maps links saved on each drop (short maps.app.goo.gl links are followed
 * to the full link, which carries the coordinates). Distances are straight-line (no paid map API).
 */
export type Pin = { lat: number; lng: number }

const valid = (lat: number, lng: number) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0)

/**
 * Every drop and the kitchen are in and around Bengaluru. A pin read from a map link that lands
 * further away is wrong: a Maps page with no exact place in it opens on the viewer's own area, and
 * for the server that is Mumbai. Such a pin is never saved.
 */
export const SERVICE_CENTRE: Pin = { lat: 12.9716, lng: 77.5946 }
export const SERVICE_KM = 100
export const inServiceArea = (p: Pin | null): p is Pin => !!p && km(SERVICE_CENTRE, p) <= SERVICE_KM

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
// Google's own country domains only (google.com, google.co.in, google.com.au, google.de): a loose pattern
// such as google.[a-z.]+ would also match a stranger's site like google.example.com.
const MAP_HOSTS = /^(maps\.app\.goo\.gl|goo\.gl|((www|maps)\.)?google\.(com|co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2}))$/i
export function isMapsLink(url: string) {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && MAP_HOSTS.test(u.hostname)
  } catch {
    return false
  }
}

type Fetcher = (url: string, init: RequestInit) => Promise<Response>

/** Google could not be reached or asked us to slow down: try the link again later (not "no place in this link"). */
export class PinRetryLater extends Error {}

/**
 * Coordinates on a Google Maps page. Links shared from the Maps app ("…/maps/place/Name/data=…1s0x…")
 * carry no coordinates in the link itself, only in the page: the exact place (!3d…!4d…), the preview
 * picture's centre (staticmap?center=lat,lng) or the map's starting view ([[[zoom, lng, lat]).
 */
export function pinFromPage(html: string): Pin | null {
  const pick = (re: RegExp, latAt = 1, lngAt = 2) => {
    const m = html.match(re)
    if (!m) return null
    const lat = Number(m[latAt])
    const lng = Number(m[lngAt])
    // The map's starting view can be the viewer's own area: only a pin near Bengaluru counts.
    return valid(lat, lng) && inServiceArea({ lat, lng }) ? { lat, lng } : null
  }
  const num = '(-?\\d{1,3}\\.\\d+)'
  return (
    pick(new RegExp(`!3d${num}!4d${num}`)) ??
    pick(new RegExp(`staticmap\\?center=${num}(?:%2C|,)${num}`)) ??
    pick(new RegExp(`APP_INITIALIZATION_STATE=\\[\\[\\[-?[\\d.e+]+,${num},${num}\\]`), 2, 1) ??
    pick(new RegExp(`/maps/[^"'\\s<>]*@${num},${num}`))
  )
}

// Google answers a plain script differently from a phone or browser (and slows it down sooner),
// so the lookup asks like a browser would.
const BROWSER_HEADERS = {
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'accept-language': 'en-IN,en;q=0.9',
  cookie: 'CONSENT=YES+cb; SOCS=CAI',
}

/**
 * Follows a Google Maps link (up to 6 redirects) until its coordinates show up.
 * Returns null when the link really holds no place; throws PinRetryLater when Google could not be
 * reached, was busy, or sent a "too many requests" / consent page.
 */
export async function resolvePin(url: string, fetcher: Fetcher = fetch): Promise<Pin | null> {
  const pin = await followPin(url, fetcher)
  return inServiceArea(pin) ? pin : null
}

async function followPin(url: string, fetcher: Fetcher): Promise<Pin | null> {
  const direct = pinFromText(url)
  if (direct) return direct
  if (!isMapsLink(url)) return null
  let next = url
  for (let hop = 0; hop < 6; hop++) {
    let res: Response
    try {
      res = await fetcher(next, { redirect: 'manual', signal: AbortSignal.timeout(8000), headers: BROWSER_HEADERS })
    } catch (e) {
      throw new PinRetryLater(`could not reach Google (${(e as Error)?.name ?? 'error'})`)
    }
    const to = res.headers.get('location')
    if (to && res.status >= 300 && res.status < 400) {
      next = new URL(to, next).toString()
      const pin = pinFromText(next)
      if (pin) return pin
      const host = new URL(next).hostname
      // "Unusual traffic" and cookie-consent pages: Google's, but not a place. Try again later.
      if (/^consent\./i.test(host) || /\/sorry\//.test(new URL(next).pathname)) throw new PinRetryLater('Google asked to slow down')
      if (!isMapsLink(next)) return null
      continue
    }
    if (res.status === 429 || res.status >= 500) throw new PinRetryLater(`Google answered ${res.status}`)
    if (!res.ok) return null
    const body = (await res.text()).slice(0, 2_000_000)
    return pinFromPage(body) ?? (await pinFromAddress(placeText(next), fetcher))
  }
  return null
}

/** The place name or address in a ".../maps/place/<text>/..." link, if any. */
export function placeText(url: string) {
  try {
    const m = new URL(url).pathname.match(/\/maps\/place\/([^/]+)/)
    return m ? decodeURIComponent(m[1].replace(/\+/g, ' ')).trim() : ''
  } catch {
    return ''
  }
}

// OpenStreetMap's free address search allows about one lookup a second.
let osmNext = 0
async function osmTurn() {
  const wait = osmNext - Date.now()
  osmNext = Math.max(Date.now(), osmNext) + 1100
  if (wait > 0) await new Promise((r) => setTimeout(r, wait))
}

/**
 * A Maps page with no exact place in it (links shared from the Maps app for an address): look the
 * address up on OpenStreetMap, near Bengaluru, dropping leading parts (house number, shop or building
 * name, street) one at a time (never down to just the city or PIN), then the first part (often the locality).
 * Only a Bengaluru pin counts.
 */
export async function pinFromAddress(text: string, fetcher: Fetcher = fetch): Promise<Pin | null> {
  const parts = text.split(',').map((x) => x.trim()).filter(Boolean)
  if (parts.length < 2) return null
  // Full address, then without its leading parts, then its first part (often the locality) in Bengaluru.
  // A try that is only the city/state/PIN would give the city centre: never a drop's pin.
  const cityOnly = /^(bengaluru|bangalore|karnataka|india|\d{6})\b/i
  const suffixes = parts.slice(0, -1).map((_, i) => parts.slice(i)).filter((p) => !cityOnly.test(p[0])).map((p) => p.join(', '))
  const tries = [...new Set([...suffixes.slice(0, 6), `${parts[0]}, Bengaluru`])]
  for (const text of tries) {
    await osmTurn()
    const q = encodeURIComponent(text)
    let res: Response
    try {
      res = await fetcher(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&viewbox=77.3,13.3,77.9,12.7&q=${q}`, {
        headers: { 'user-agent': 'NomNomTails-admin/1.0 (route pins)' },
        signal: AbortSignal.timeout(8000),
      })
    } catch {
      throw new PinRetryLater('could not reach OpenStreetMap')
    }
    if (res.status === 429 || res.status >= 500) throw new PinRetryLater(`OpenStreetMap answered ${res.status}`)
    if (!res.ok) return null
    const hit = ((await res.json().catch(() => [])) as { lat?: string; lon?: string }[])[0]
    const pin = hit ? { lat: Number(hit.lat), lng: Number(hit.lon) } : null
    if (pin && valid(pin.lat, pin.lng) && inServiceArea(pin)) return pin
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

export type Load = { pin: Pin | null; kg: number }
const legKm = (a: Pin | null, b: Pin | null) => (a && b ? km(a, b) : 0)

/** Km of one trip: from the start through the stops, back to the start unless it is the day's last trip. */
function tripKm(start: Pin | null, stops: Load[], back: boolean) {
  let total = 0
  let at = start
  for (const s of stops) {
    if (at && s.pin) total += km(at, s.pin)
    if (s.pin) at = s.pin
  }
  return total + (back ? legKm(at, start) : 0)
}

/**
 * Splits stops (kept in this order) into trips that each carry at most `capacity` kg, going back to
 * the start to reload in between. Picks the split with the fewest km (a stop heavier than the
 * scooter gets a trip of its own). Returns the trip number (1, 2, …) of each stop.
 */
export function splitTrips(start: Pin | null, stops: Load[], capacity: number): number[] {
  const n = stops.length
  if (!n) return []
  const cost = new Array<number>(n + 1).fill(Infinity)
  const trips = new Array<number>(n + 1).fill(Infinity)
  const from = new Array<number>(n + 1).fill(0)
  cost[0] = 0
  trips[0] = 0
  for (let j = 1; j <= n; j++) {
    let load = 0
    for (let i = j - 1; i >= 0; i--) {
      load += stops[i].kg
      if (load > capacity + 1e-9 && i < j - 1) break
      const c = cost[i] + tripKm(start, stops.slice(i, j), j < n)
      const t = trips[i] + 1
      // fewer km wins; on a tie, fewer trips
      if (c < cost[j] - 1e-9 || (Math.abs(c - cost[j]) <= 1e-9 && t < trips[j])) [cost[j], trips[j], from[j]] = [c, t, i]
    }
  }
  const out = new Array<number>(n)
  const cuts: number[] = []
  for (let j = n; j > 0; j = from[j]) cuts.unshift(from[j])
  cuts.push(n)
  for (let t = 0; t < cuts.length - 1; t++) for (let k = cuts[t]; k < cuts[t + 1]; k++) out[k] = t + 1
  return out
}

/** Total km of the stops in this order, split into trips as given (reloading at the start in between). */
export function tripsKm(start: Pin | null, stops: Load[], trip: number[]) {
  let total = 0
  const last = Math.max(0, ...trip)
  for (let t = 1; t <= last; t++) total += tripKm(start, stops.filter((_, i) => trip[i] === t), t < last)
  return total
}

/**
 * Shortest-looking order when the scooter can carry only `capacity` kg a trip: tries the plain best
 * order, the current order and a sweep around the start, splits each into trips, tidies each trip,
 * and keeps the shortest. Returns indexes into `stops` and each one's trip number.
 */
export function bestTrips(start: Pin | null, stops: Load[], capacity: number, current?: number[]) {
  const n = stops.length
  const idx = stops.map((_, i) => i)
  const pins = (list: number[]) => list.map((i) => stops[i].pin!)
  const candidates: number[][] = [bestOrder(start, pins(idx)).map((k) => idx[k]), current ?? idx]
  if (start) {
    const angle = (i: number) => Math.atan2(stops[i].pin!.lat - start.lat, stops[i].pin!.lng - start.lng)
    const sweep = [...idx].sort((a, b) => angle(a) - angle(b))
    // try the sweep starting at every stop so a trip never has to cross the start
    for (let k = 0; k < n; k++) candidates.push([...sweep.slice(k), ...sweep.slice(0, k)])
  }
  let best = { order: candidates[0], trip: [] as number[], km: Infinity }
  for (const cand of candidates) {
    const trip = splitTrips(start, cand.map((i) => stops[i]), capacity)
    // tidy each trip on its own
    const order: number[] = []
    const tidyTrip: number[] = []
    const last = Math.max(0, ...trip)
    for (let t = 1; t <= last; t++) {
      const inTrip = cand.filter((_, k) => trip[k] === t)
      const tidy = bestOrder(start, pins(inTrip)).map((k) => inTrip[k])
      const pick = tripKm(start, tidy.map((i) => stops[i]), t < last) < tripKm(start, inTrip.map((i) => stops[i]), t < last) ? tidy : inTrip
      order.push(...pick)
      tidyTrip.push(...pick.map(() => t))
    }
    const total = tripsKm(start, order.map((i) => stops[i]), tidyTrip)
    if (total < best.km - 1e-9) best = { order, trip: tidyTrip, km: total }
  }
  return best
}
