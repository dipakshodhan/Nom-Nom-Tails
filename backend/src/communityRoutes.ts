import { one, query, tx } from './db.js'
import { bestTrips, inServiceArea, isMapsLink, pinFromText, PinRetryLater, resolvePin, km, splitTrips, tripsKm, type Pin } from './geo.js'
import { loadSchedule, loadSpots, monthEnd, monthOf, monthStart, packing, r2, setting } from './communityFood.js'
import { deliveryRun } from './routes/adminOps.js'

/**
 * Day plans for the community food routes: which drops have food that day, the home pet food (shop)
 * deliveries put on each route, and the suggested shortest order from the kitchen.
 */

/** Kitchen pin (start of every run) and how many kg of food the scooter carries per trip. */
export type Kitchen = { mapUrl: string; lat: number | null; lng: number | null; capacityKg: number }
export const DEFAULT_CAPACITY_KG = 120
export const NO_KITCHEN: Kitchen = { mapUrl: '', lat: null, lng: null, capacityKg: DEFAULT_CAPACITY_KG }
export const kitchenPin = (k: Kitchen): Pin | null => (k.lat != null && k.lng != null ? { lat: k.lat, lng: k.lng } : null)

/**
 * Looks up pins for drops whose map link changed (at most `limit` links per call). Drops sharing a
 * link are looked up once, two links at a time. When Google can't be reached or is busy the drop is
 * left as "not looked up yet", so the next visit to Routes tries it again; only a link that really
 * has no place in it is marked "map link not readable".
 */
export async function ensurePins(spotIds?: string[], limit = 150, resolve = resolvePin) {
  await recheckOldMisses()
  const todo = await query(
    `SELECT id, map_url FROM cf_spots WHERE map_url <> '' AND pin_from <> map_url ${spotIds ? 'AND id = ANY($1)' : ''} ORDER BY id LIMIT ${Number(limit)}`,
    spotIds ? [spotIds] : [],
  )
  const links = new Map<string, string[]>()
  for (const s of todo) links.set(s.map_url, [...(links.get(s.map_url) ?? []), s.id])
  // A link another drop already has a pin for needs no lookup.
  const known = new Map<string, Pin>()
  if (links.size) {
    for (const r of await query(`SELECT DISTINCT ON (map_url) map_url, lat, lng FROM cf_spots WHERE map_url = ANY($1) AND lat IS NOT NULL AND pin_from = map_url`, [[...links.keys()]])) {
      known.set(r.map_url, { lat: Number(r.lat), lng: Number(r.lng) })
    }
  }
  let found = 0
  let retryLater = 0
  const list = [...links]
  for (let i = 0; i < list.length; i += 2) {
    await Promise.all(
      list.slice(i, i + 2).map(async ([url, ids]) => {
        let pin: Pin | null = known.get(url) ?? null
        if (!pin) {
          try {
            pin = isMapsLink(url) ? await resolve(url) : pinFromText(url)
            if (!inServiceArea(pin)) pin = null
          } catch (e) {
            // Busy or unreachable: leave these drops to be tried again next time.
            retryLater += ids.length
            if (!(e instanceof PinRetryLater)) console.warn('map pin lookup failed:', (e as Error)?.message ?? e)
            return
          }
        }
        if (pin) found += ids.length
        await query('UPDATE cf_spots SET lat = $2, lng = $3, pin_from = $4 WHERE id = ANY($1)', [ids, pin?.lat ?? null, pin?.lng ?? null, url])
      }),
    )
  }
  if (retryLater) console.warn(`map pins: ${retryLater} drop(s) could not be looked up now (Google busy or unreachable), will try again`)
  return { checked: todo.length, found, retryLater }
}

/**
 * Before this fix a busy or unreadable answer from Google marked a link "not readable" for good,
 * and links shared from the Maps app (no coordinates in the link) were never read from their page.
 * Once, look those drops up again.
 */
async function recheckOldMisses() {
  const done = await setting('pins_recheck', { v: 0 })
  if (done.v >= 2) return
  await tx(async (c) => {
    if (done.v < 1) await c.query(`UPDATE cf_spots SET pin_from = '' WHERE lat IS NULL AND map_url <> ''`)
    // v2: pins read from a page's starting view could land where the server is (Mumbai). Drop any
    // pin far from Bengaluru and look those links up again.
    const far = (await c.query('SELECT id, lat, lng FROM cf_spots WHERE lat IS NOT NULL')).rows
      .filter((r: { lat: unknown; lng: unknown }) => !inServiceArea({ lat: Number(r.lat), lng: Number(r.lng) }))
      .map((r: { id: string }) => r.id)
    if (far.length) await c.query(`UPDATE cf_spots SET lat = NULL, lng = NULL, pin_from = '' WHERE id = ANY($1)`, [far])
    await c.query(`INSERT INTO cf_settings (key, value) VALUES ('pins_recheck', '{"v":2}') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`)
  })
}

export async function saveKitchen(mapUrl: string, capacityKg?: number, resolve = resolvePin) {
  const was = await setting('kitchen', NO_KITCHEN)
  // Same link as before: keep the pin already read.
  const pin = !mapUrl ? null : mapUrl === was.mapUrl && kitchenPin(was) ? kitchenPin(was) : isMapsLink(mapUrl) ? await resolve(mapUrl).catch(() => null) : pinFromText(mapUrl)
  if (pin && !inServiceArea(pin)) return null
  if (mapUrl && !pin) return null
  const value: Kitchen = { mapUrl, lat: pin?.lat ?? null, lng: pin?.lng ?? null, capacityKg: capacityKg ?? was.capacityKg }
  await query(`INSERT INTO cf_settings (key, value) VALUES ('kitchen', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [JSON.stringify(value)])
  return value
}

/** Trip number of each stop when one scooter drives them in this order (reloading at the kitchen). */
export const tripsFor = (start: Pin | null, stops: { pin: Pin | null; kg?: number }[], capacityKg: number) =>
  splitTrips(start, stops.map((x) => ({ pin: x.pin, kg: x.kg ?? 0 })), capacityKg)

/** Kg each drop has in the month: a drop with none is inactive for that month. */
export async function monthKg(month: string) {
  const s = await loadSchedule(monthStart(month), monthEnd(month))
  const spots = await query('SELECT id FROM cf_spots')
  const out = new Map<string, number>()
  for (const { id } of spots) {
    let n = 0
    for (let d = new Date(`${monthStart(month)}T00:00:00Z`); d.toISOString().slice(0, 10) <= monthEnd(month); d.setUTCDate(d.getUTCDate() + 1)) n += s.kg(id, d.toISOString().slice(0, 10))
    out.set(id, r2(n))
  }
  return out
}

export type Stop = {
  kind: 'spot' | 'shop'
  /** spot id, or "order:<id>" / "subscription:<id>" for a shop stop */
  key: string
  id: string
  shopKind?: 'order' | 'subscription'
  name: string
  area: string
  routeId: string | null
  pos: number
  pin: Pin | null
  kg?: number
  /** shop stops: put on this route by the owner (false = nearest route, picked by the app) */
  placed?: boolean
  items?: { name: string; quantity: number }[]
  amountDue?: number
  totalAmount?: number
  status?: string
  phone?: string
  address?: string
  mapUrl?: string
}

/** Everything delivered on a day, route by route, in driving order. */
export async function dayPlan(date: string) {
  const [spots, schedule, run, placed, routes] = await Promise.all([
    loadSpots(),
    loadSchedule(date, date),
    deliveryRun(date),
    query('SELECT * FROM cf_shop_routes'),
    query('SELECT id FROM cf_routes'),
  ])
  const routeIds = new Set(routes.map((r) => r.id))
  const spotStops: Stop[] = spots
    .map((s) => ({ s, kg: schedule.kg(s.id, date) }))
    .filter((x) => x.kg > 0)
    .map(({ s, kg }) => ({
      kind: 'spot', key: s.id, id: s.id, name: s.name, area: s.area, routeId: s.route_id, pos: s.drop_order, kg,
      pin: s.lat != null && s.lng != null ? { lat: s.lat, lng: s.lng } : null, mapUrl: s.map_url,
    }))
  const spotById = new Map(spots.map((s) => [s.id, s]))
  // Pinned drops of every day: the nearest one gives a customer not placed yet the same route each day.
  const pinnedDrops = spots.filter((x) => x.lat != null && x.route_id).map((x) => ({ routeId: x.route_id, pos: x.drop_order, pin: { lat: x.lat, lng: x.lng } }))
  const placedBy = new Map(placed.map((p) => [p.user_id, p]))
  const shopStops: Stop[] = run.groups.flatMap((g) => g.stops).filter((s) => s.status !== 'CANCELLED').map((s) => {
    const key = `${s.kind}:${s.id}`
    const row = placedBy.get(s.customer?.id)
    const a = s.address ?? {}
    const pin = a.lat != null && a.lng != null ? { lat: Number(a.lat), lng: Number(a.lng) } : null
    const isPlaced = !!row && (row.route_id === null || routeIds.has(row.route_id))
    let routeId: string | null
    let pos: number
    if (isPlaced) {
      // The customer's lasting route: right after the drop picked (wherever it now is), else start/end.
      routeId = row.route_id
      const after = row.after_spot_id ? spotById.get(row.after_spot_id) : undefined
      pos = after && after.route_id === routeId ? after.drop_order + Number(row.sort) : row.after_spot_id ? 9999 : Number(row.sort)
    } else {
      const near = nearest(pin, pinnedDrops)
      routeId = near?.routeId ?? null
      pos = near ? near.pos + 0.5 : 9999
    }
    return {
      kind: 'shop', key, id: s.id, shopKind: s.kind, name: s.customer?.name ?? 'Customer', area: s.area || a.city || '', routeId, pos, pin, placed: isPlaced,
      items: s.items, amountDue: s.amountDue, totalAmount: s.totalAmount, status: s.status, phone: a.phone || s.customer?.phone || '',
      address: [a.line1, a.line2, a.city, a.pin].filter(Boolean).join(', '),
      mapUrl: pin ? `https://www.google.com/maps/search/?api=1&query=${pin.lat},${pin.lng}` : '',
    } satisfies Stop
  })
  const all = [...spotStops, ...shopStops].sort((a, b) => a.pos - b.pos || (a.kind === b.kind ? 0 : a.kind === 'spot' ? -1 : 1))
  return { date, stops: all, shop: shopStops }
}

/** The customer a shop order or meal plan belongs to (their route choice is kept per customer). */
async function shopCustomer(kind: string, id: string, db?: Parameters<typeof query>[2]) {
  const table = kind === 'order' ? 'orders' : kind === 'subscription' ? 'subscriptions' : null
  return table ? ((await query(`SELECT user_id FROM ${table} WHERE id = $1`, [id], db))[0]?.user_id as string | undefined) : undefined
}

async function keepShopRoute(userId: string, routeId: string | null, afterSpotId: string | null, sort: number, db?: Parameters<typeof query>[2]) {
  await query(
    `INSERT INTO cf_shop_routes (user_id, route_id, after_spot_id, sort) VALUES ($1,$2,$3,$4)
     ON CONFLICT (user_id) DO UPDATE SET route_id = EXCLUDED.route_id, after_spot_id = EXCLUDED.after_spot_id, sort = EXCLUDED.sort, updated_at = now()`,
    [userId, routeId, afterSpotId, sort],
    db,
  )
}

function nearest(pin: Pin | null, list: { routeId: string | null; pos: number; pin: Pin | null }[]) {
  if (!pin) return null
  let best: (typeof list)[number] | null = null
  let bestKm = Infinity
  for (const x of list) {
    if (!x.pin) continue
    const d = km(pin, x.pin)
    if (d < bestKm) [best, bestKm] = [x, d]
  }
  return best
}

/**
 * Current and suggested order for one route on a day, split into scooter trips of at most the
 * kitchen's capacity (back to the kitchen to reload in between). Drops without a pin go at the end.
 */
export async function suggest(routeId: string | null, date: string) {
  const ids = (await query(`SELECT id FROM cf_spots WHERE route_id IS NOT DISTINCT FROM $1`, [routeId])).map((r) => r.id)
  if (ids.length) await ensurePins(ids)
  const [plan, kitchen] = await Promise.all([dayPlan(date), setting('kitchen', NO_KITCHEN)])
  const start = kitchenPin(kitchen)
  const cap = Number(kitchen.capacityKg) > 0 ? Number(kitchen.capacityKg) : DEFAULT_CAPACITY_KG
  const load = (s: Stop) => ({ pin: s.pin, kg: s.kg ?? 0 })
  const now = plan.stops.filter((s) => s.routeId === routeId)
  const nowTrips = tripsFor(start, now, cap)
  const before = r2(tripsKm(start, now.map(load), nowTrips))
  const pinned = now.filter((s) => s.pin)
  const best = bestTrips(start, pinned.map(load), cap, pinned.map((_, i) => i))
  const better = [...best.order.map((i) => pinned[i]), ...now.filter((s) => !s.pin)]
  const betterTrips = tripsFor(start, better, cap)
  const after = r2(tripsKm(start, better.map(load), betterTrips))
  // Keep the current order when the suggestion is no shorter.
  const keep = after >= before
  const list = keep ? now : better
  const trip = keep ? nowTrips : betterTrips
  const tripCount = Math.max(0, ...trip)
  const view = (s: Stop, i: number) => ({ kind: s.kind, key: s.key, name: s.name, area: s.area, kg: s.kg ?? 0, trip: trip[i], was: now.indexOf(s) + 1, pin: !!s.pin })
  return {
    date,
    routeId,
    hasStart: !!start,
    capacityKg: cap,
    totalKg: r2(now.reduce((n, s) => n + (s.kg ?? 0), 0)),
    trips: Array.from({ length: tripCount }, (_, t) => ({ trip: t + 1, kg: r2(list.reduce((n, s, i) => n + (trip[i] === t + 1 ? s.kg ?? 0 : 0), 0)) })),
    tripsNow: Math.max(0, ...nowTrips),
    kmNow: before,
    kmSuggested: keep ? before : after,
    stops: list.map(view),
  }
}

/**
 * Saves a route's order for a day: the drops given in `keys` take the route's places in that order,
 * other drops on the route (no food that day) keep their places; shop stops sit after the drop before them.
 */
export async function applyOrder(routeId: string | null, date: string, keys: string[]) {
  await tx(async (db) => {
    const spots = await query(`SELECT id FROM cf_spots WHERE route_id IS NOT DISTINCT FROM $1 ORDER BY drop_order, lower(name)`, [routeId], db)
    const onRoute = new Set(spots.map((s) => s.id))
    const given = keys.filter((k) => onRoute.has(k))
    const givenSet = new Set(given)
    const queue = [...given]
    const final = spots.map((s) => (givenSet.has(s.id) ? queue.shift()! : s.id))
    const orderOf = new Map<string, number>()
    for (const [i, id] of final.entries()) {
      orderOf.set(id, i + 1)
      await query('UPDATE cf_spots SET drop_order = $2 WHERE id = $1', [id, i + 1], db)
    }
    // Shop stops keep their place (right after the drop before them) for that customer from now on.
    let after: string | null = null
    let step = 0
    for (const k of keys) {
      if (orderOf.has(k)) {
        after = k
        step = 0
        continue
      }
      const [kind, id] = k.split(':')
      const userId = id ? await shopCustomer(kind, id, db) : undefined
      if (!userId) continue
      step++
      await keepShopRoute(userId, routeId, after, step / 100, db)
    }
  })
}

/** Owner moves a customer's shop deliveries to another route, every day until changed (end of that route). */
export async function placeShopStop(kind: 'order' | 'subscription', id: string, routeId: string | null) {
  if (routeId && !(await one('SELECT 1 FROM cf_routes WHERE id = $1', [routeId]))) return false
  const userId = await shopCustomer(kind, id)
  if (!userId) return false
  await keepShopRoute(userId, routeId, null, 9999)
  return true
}

export const thisMonth = (date: string) => monthOf(date)

type Drop = { routeId: string | null; dropOrder: number; runnerId: string | null }
type RouteRow = { id: string; default_runner_id: string | null }

/** A shop stop rides with the runner of the community drop just before it on its route (else the route's usual runner). */
export function shopRunner(x: Pick<Stop, 'routeId' | 'pos'>, drops: Drop[], routeById: Map<string, RouteRow>) {
  const before = drops.filter((dr) => dr.routeId === x.routeId && dr.dropOrder <= x.pos).sort((a, b) => b.dropOrder - a.dropOrder)[0]
  return before ? before.runnerId : (x.routeId ? routeById.get(x.routeId)?.default_runner_id ?? null : null)
}

/**
 * The community runner carrying a shop order or plan delivery on a day, or undefined when it isn't on
 * any community route that day. Used to keep a runner to the shop stops on their own run.
 */
export async function shopStopRunner(date: string, kind: 'order' | 'subscription', id: string) {
  const [p, plan, routes] = await Promise.all([packing(date), dayPlan(date), query<RouteRow>('SELECT id, default_runner_id FROM cf_routes')])
  const x = plan.shop.find((s) => s.shopKind === kind && s.id === id)
  if (!x) return undefined
  return shopRunner(x, p.drops, new Map(routes.map((r) => [r.id, r])))
}
