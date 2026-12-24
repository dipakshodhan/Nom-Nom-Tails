import type { Request } from 'express'
import { Router } from 'express'
import { z } from 'zod'
import { one, query, tx } from '../db.js'
import { addDays, isValidDate, todayIST } from '../dates.js'
import { badRequest, conflict, forbidden, noContent, notFound, ok, parse } from '../http.js'
import {
  addMonths, billsForMonth, frozenBill, runnerOf, datesBetween, daysInMonth, describeRule, inferRules, isMonth, liveBills, loadIngredients, loadItems,
  loadSchedule, loadSpots, monthEnd, monthName, monthOf, monthStart, packing, paymentJson, payroll, production, r2, r3,
  reminderText, scheduledKg, setting, stockAndNeeds, switchedBackOn, dayUse, type Rule,
} from '../communityFood.js'
import { newMonthBanner, newMonthCheck, newMonthState, nextMonth, saveNewMonthState } from '../communityNewMonth.js'
import { noteDrop } from './adminRunners.js'
import { packedOn, photosOn, requirePacked, requirePhoto } from './adminPhotos.js'
import { renderCfPackingPdf, renderCfProductionPdf } from '../sheetsPdf.js'
import { applyOrder, dayPlan, ensurePins, kitchenPin, monthKg, NO_KITCHEN, placeShopStop, saveKitchen, shopRunner, tripsFor } from '../communityRoutes.js'
import { dayState, linkedOn, workBetween } from '../staffWork.js'

/**
 * Community dog food section of the admin (/api/admin/community). Owner only, except the staff
 * routes listed in adminStaff.ts: production (cf_production), packing (cf_packing) and the
 * runner's own deliveries (cf_delivery).
 */
export const adminCommunityRouter = Router()

/** Dates the community books hold (2020 to 2099): a typo like 0026 would otherwise loop over centuries. */
const isCfDate = (v: string) => isValidDate(v) && v >= '2020-01-01' && v <= '2099-12-31'
const date = z.string().refine(isCfDate, 'Pick a valid date')
/** Money and stock entries happen today or earlier: a week ahead at most, so a mistyped year is caught. */
const entryDate = date.refine((v) => v <= addDays(todayIST(), 7), 'That date is in the future. Check the year.')
const month = z.string().refine(isMonth, 'Pick a month (YYYY-MM)')
const kg = z.coerce.number().min(0, 'Kg can’t be negative').max(5000).transform(r2)
/** ₹1 crore: more than any community bill, and within what the database keeps (whole paise, 32-bit). */
const MAX_PAISE = 1_000_000_000
const TOO_BIG = 'That amount is too big. Check for an extra zero.'
const paise = z.coerce.number().int().min(0).max(MAX_PAISE, TOO_BIG)
/** Balances and payments may be minus (credit, refund). */
const signedPaise = z.coerce.number().int().min(-MAX_PAISE, TOO_BIG).max(MAX_PAISE, TOO_BIG)
/**
 * For PATCH: only the fields the request actually sent. zod 4 fills in .default() values even inside
 * .partial(), so without this an edit that leaves out a field would wipe it (phone to '', price to 0...).
 */
const sent = <T extends object>(b: T, raw: unknown): Partial<T> =>
  Object.fromEntries(Object.entries(b).filter(([k]) => !!raw && typeof raw === 'object' && Object.hasOwn(raw, k))) as Partial<T>
/** A runner is an active owner login or a staff login with Community delivery. */
async function checkRunner(id: string | null | undefined) {
  if (!id) return
  const u = await one(`SELECT 1 FROM users WHERE id = $1 AND is_active AND (role = 'ADMIN' OR (role = 'STAFF' AND 'cf_delivery' = ANY(staff_access)))`, [id])
  if (!u) throw badRequest('Pick a runner (an owner or a login with Community delivery)')
}
const text = (max = 200) => z.string().trim().max(max)
/** Map links open on staff phones, so only web links (http/https), never javascript: or other schemes. */
const isWebLink = (v: string) => /^https?:\/\/[^\s]+$/i.test(v)
const webLink = z.string().trim().max(500).refine(isWebLink, 'Paste a full map link (starting with https://)')
const who = (req: Request) => req.user!.name
const isOwner = (req: Request) => req.user!.role === 'ADMIN'
const hasArea = (req: Request, a: string) => isOwner(req) || (req.user!.staff_access as string[]).includes(a)
const qDate = (req: Request, fallback = todayIST()) => {
  const d = String(req.query.date ?? fallback)
  if (!isCfDate(d)) throw badRequest('Pick a valid date')
  return d
}
const qMonth = (req: Request) => {
  const m = String(req.query.month ?? monthOf(todayIST()))
  if (!isMonth(m)) throw badRequest('Pick a month (YYYY-MM)')
  return m
}

async function assertMonthOpen(from: string, to = from) {
  const closed = await one('SELECT month FROM cf_month_closes WHERE month BETWEEN $1 AND $2 LIMIT 1', [monthOf(from), monthOf(to)])
  if (closed) throw conflict(`${monthName(closed.month)} is closed. Reopen it under Bills & payments to change it.`)
}

// ================================================================ production (staff: cf_production)

adminCommunityRouter.get('/community/production', async (req, res) => ok(res, await production(qDate(req))))

adminCommunityRouter.get('/community/production.pdf', async (req, res) => {
  const p = await production(qDate(req))
  const pdf = await renderCfProductionPdf(p)
  res.setHeader('Content-Type', 'application/pdf')
  res.setHeader('Content-Disposition', `inline; filename="community-production-${p.date}.pdf"`)
  res.send(pdf)
})

adminCommunityRouter.post('/community/production/lock', async (req, res) => {
  const { date: d, locked } = parse(z.object({ date, locked: z.boolean().default(true) }), req.body)
  if (locked) await query('INSERT INTO cf_locks (date, by_name) VALUES ($1, $2) ON CONFLICT (date) DO NOTHING', [d, who(req)])
  else {
    if (!isOwner(req)) throw forbidden('Only the owner can unlock production.')
    await query('DELETE FROM cf_locks WHERE date = $1', [d])
  }
  noContent(res)
})

// ================================================================ packing and delivery (staff: cf_packing, cf_delivery)

async function packingFor(req: Request, d: string) {
  const [p, plan, routes, kitchen] = await Promise.all([packing(d), dayPlan(d), query('SELECT id, name, default_runner_id FROM cf_routes'), setting('kitchen', NO_KITCHEN)])
  // Shop (home pet food) deliveries ride with the runner of the community drop just before them on the route.
  const routeById = new Map(routes.map((r) => [r.id, r]))
  const runnerName = new Map(p.runners.map((u) => [u.id, u.name]))
  // Runners never handle money (Dipak): staff without the Orders section get only a "still to pay" flag (1 or 0), no amounts.
  const money = hasArea(req, 'orders')
  const shop = plan.shop.map((x) => {
    const runnerId = shopRunner(x, p.drops, routeById)
    const due = x.amountDue ?? 0
    return {
      kind: x.shopKind, id: x.id, key: x.key, name: x.name, area: x.area, address: x.address, phone: x.phone, mapUrl: x.mapUrl,
      routeId: x.routeId, route: x.routeId ? routeById.get(x.routeId)?.name ?? 'No route' : 'No route', pos: x.pos,
      items: x.items ?? [], amountDue: money ? due : due > 0 ? 1 : 0, totalAmount: money ? x.totalAmount ?? 0 : 0, status: x.status, delivered: x.status === 'DELIVERED',
      runnerId, runner: runnerId ? runnerName.get(runnerId) ?? 'Removed login' : null,
    }
  })
  // Scooter trips: each runner's stops on a route, in driving order, split by what the scooter carries.
  const capacityKg = Number(kitchen.capacityKg) > 0 ? Number(kitchen.capacityKg) : NO_KITCHEN.capacityKg
  const runnerOfKey = new Map<string, string | null>([...p.drops.map((x) => [x.spotId, x.runnerId] as const), ...shop.map((x) => [x.key, x.runnerId] as const)])
  const runs = new Map<string, typeof plan.stops>()
  for (const st of plan.stops) {
    if (!runnerOfKey.has(st.key)) continue
    const k = `${st.routeId ?? 'none'}|${runnerOfKey.get(st.key) ?? ''}`
    runs.set(k, [...(runs.get(k) ?? []), st])
  }
  const tripOf = new Map<string, number>()
  for (const list of runs.values()) tripsFor(kitchenPin(kitchen), list, capacityKg).forEach((t, i) => tripOf.set(list[i].key, t))
  // Packed ticks (shared, so the runner's route opens once every bag on it is packed) and today's photos.
  const [packed, photos] = await Promise.all([packedOn(d), photosOn(d, shop.filter((x) => x.kind === 'order').map((x) => x.id))])
  for (const x of p.drops) Object.assign(x, { trip: tripOf.get(x.spotId) ?? 1, ...packed(`cf|${x.spotId}`, x.kg), photo: photos.get(`cf|${x.spotId}`) ?? null })
  for (const x of shop) Object.assign(x, { trip: tripOf.get(x.key) ?? 1, ...packed(`${x.kind}|${x.id}`), photo: photos.get(`${x.kind}|${x.id}`) ?? null })
  // Bags packed per route, counted before a runner's list is cut down to their own stops.
  const routePack: Record<string, { done: number; total: number }> = {}
  for (const x of [...p.drops, ...shop] as unknown as { routeId: string | null; packed: boolean }[]) {
    const c = (routePack[x.routeId ?? 'none'] ??= { done: 0, total: 0 })
    c.total++
    if (x.packed) c.done++
  }
  // A runner without the packing sheet sees only the drops given to them.
  const mine = !hasArea(req, 'cf_packing')
  if (mine) p.drops = p.drops.filter((x) => x.runnerId === req.user!.id)
  return { ...p, capacityKg, routePack, shop: mine ? shop.filter((x) => x.runnerId === req.user!.id) : shop, mine, canAssign: isOwner(req) }
}

adminCommunityRouter.get('/community/packing', async (req, res) => ok(res, await packingFor(req, qDate(req))))

adminCommunityRouter.get('/community/packing.pdf', async (req, res) => {
  const p = await packingFor(req, qDate(req))
  const route = req.query.route ? String(req.query.route) : ''
  if (route) p.drops = p.drops.filter((x) => (x.routeId ?? 'none') === route)
  const pdf = await renderCfPackingPdf(p)
  res.setHeader('Content-Type', 'application/pdf')
  res.setHeader('Content-Disposition', `inline; filename="community-packing-${p.date}.pdf"`)
  res.send(pdf)
})

adminCommunityRouter.post('/community/deliveries/:spotId/:date', async (req, res) => {
  const d = parse(date, req.params.date)
  const { delivered } = parse(z.object({ delivered: z.boolean() }), req.body)
  const spot = await one('SELECT s.id, s.name, r.default_runner_id FROM cf_spots s LEFT JOIN cf_routes r ON r.id = s.route_id WHERE s.id = $1', [req.params.spotId])
  if (!spot) throw notFound('Drop not found')
  if (!hasArea(req, 'cf_packing')) {
    const row = await one('SELECT runner_id, runner_set FROM cf_deliveries WHERE spot_id = $1 AND date = $2', [spot.id, d])
    if (runnerOf(row, spot.default_runner_id) !== req.user!.id) throw forbidden('This drop is not on your run.')
  }
  if (delivered && !isOwner(req)) {
    // Staff tick a drop on its day (or a late tick for an earlier day), and only once its bag is packed:
    // the route opens for delivery when every bag on it is packed (Dipak, 2026-12-16).
    if (d > todayIST()) throw badRequest('This drop is for a later day. Tick it Delivered on that day.')
    // Packed at today's kg (a bag whose kg changed after packing must be packed again), then photo and WhatsApp.
    await requirePacked(req, spot.id, d)
    await requirePhoto(req, 'cf', spot.id, d)
  }
  // A tick only changes a drop that isn't delivered yet, in one statement, so a repeated tap or a retry
  // racing the first request keeps the first tick's time and isn't noted as a second drop.
  const changed = await query(
    `INSERT INTO cf_deliveries (spot_id, date, delivered_at, delivered_by) VALUES ($1, $2, CASE WHEN $3 THEN now() END, CASE WHEN $3 THEN $4 ELSE '' END)
     ON CONFLICT (spot_id, date) DO UPDATE SET delivered_at = EXCLUDED.delivered_at, delivered_by = EXCLUDED.delivered_by
      WHERE NOT $3 OR cf_deliveries.delivered_at IS NULL
     RETURNING spot_id`,
    [spot.id, d, delivered, who(req)],
  )
  if (delivered && changed.length && d === todayIST()) await noteDrop(req.user!, spot.name)
  noContent(res)
})

// Owner: choose the runner for drops on a day (one drop, or many at once).
adminCommunityRouter.put('/community/deliveries/runner', async (req, res) => {
  const b = parse(z.object({ date, spotIds: z.array(z.string()).min(1).max(500), runnerId: z.string().nullable() }), req.body)
  await checkRunner(b.runnerId)
  for (const id of b.spotIds) {
    await query(
      `INSERT INTO cf_deliveries (spot_id, date, runner_id, runner_set) SELECT id, $2, $3, TRUE FROM cf_spots WHERE id = $1
       ON CONFLICT (spot_id, date) DO UPDATE SET runner_id = EXCLUDED.runner_id, runner_set = TRUE`,
      [id, b.date, b.runnerId],
    )
  }
  noContent(res)
})

// ================================================================ routes (owner)

adminCommunityRouter.get('/community/routes', async (req, res) => {
  const d = qDate(req, addDays(todayIST(), 1))
  const [routes, spots, plan, kitchen, mkg] = await Promise.all([
    query('SELECT * FROM cf_routes ORDER BY sort, lower(name)'),
    loadSpots(),
    dayPlan(d),
    setting('kitchen', NO_KITCHEN),
    monthKg(monthOf(d)),
  ])
  const dayKg = new Map(plan.stops.filter((x) => x.kind === 'spot').map((x) => [x.id, x.kg ?? 0]))
  ok(res, {
    date: d,
    kitchen: { mapUrl: kitchen.mapUrl, set: !!kitchenPin(kitchen), capacityKg: kitchen.capacityKg },
    routes: routes.map((r) => ({ id: r.id, name: r.name, sort: r.sort, defaultRunnerId: r.default_runner_id, isActive: r.is_active })),
    spots: spots.map((s) => ({
      id: s.id, name: s.name, area: s.area, routeId: s.route_id, dropOrder: s.drop_order, isActive: s.is_active,
      kg: dayKg.get(s.id) ?? 0, monthKg: mkg.get(s.id) ?? 0, hasLink: !!s.map_url, pinned: s.lat != null, pinTried: !!s.map_url && s.pin_from === s.map_url,
    })),
    shop: plan.shop.map((x) => ({ key: x.key, kind: x.shopKind, id: x.id, name: x.name, area: x.area, routeId: x.routeId, pos: x.pos, placed: x.placed, pinned: !!x.pin, items: x.items, amountDue: x.amountDue })),
  })
})

// Route planning: kitchen (start point), map pins, shop stops on routes.
adminCommunityRouter.put('/community/kitchen', async (req, res) => {
  const b = parse(z.object({ mapUrl: z.union([z.literal(''), webLink]), capacityKg: z.number().min(1).max(2000).optional() }), req.body)
  const k = await saveKitchen(b.mapUrl, b.capacityKg)
  if (!k) throw badRequest("Couldn't read a place from that link. Open the kitchen in Google Maps, tap Share, and paste that link.")
  ok(res, { mapUrl: k.mapUrl, set: !!kitchenPin(k), capacityKg: k.capacityKg })
})
adminCommunityRouter.post('/community/pins', async (_req, res) => ok(res, await ensurePins()))
adminCommunityRouter.put('/community/routes/:id/order', async (req, res) => {
  const b = parse(z.object({ date, keys: z.array(z.string().max(80)).max(1000) }), req.body)
  const routeId = req.params.id === 'none' ? null : req.params.id
  if (routeId && !(await one('SELECT 1 FROM cf_routes WHERE id = $1', [routeId]))) throw notFound('Route not found')
  // Runners and packers (Dipak) may reorder the stops they see on this route that day; owner and manager any stop.
  const u = req.user!
  if (u.role !== 'ADMIN' && !(u.staff_access as string[]).includes('manager')) {
    const p = await packingFor(req, b.date)
    const rk = routeId ?? 'none'
    const allowed = new Set([...p.drops.filter((x) => (x.routeId ?? 'none') === rk).map((x) => x.spotId), ...p.shop.filter((x) => (x.routeId ?? 'none') === rk).map((x) => x.key)])
    if (!b.keys.length || b.keys.some((k) => !allowed.has(k))) throw forbidden('You can only move the stops on your own route.')
  }
  await applyOrder(routeId, b.date, b.keys)
  noContent(res)
})
adminCommunityRouter.put('/community/shop-stops', async (req, res) => {
  const b = parse(z.object({ date, kind: z.enum(['order', 'subscription']), id: z.string().max(80), routeId: z.string().nullable() }), req.body)
  if (!(await placeShopStop(b.kind, b.id, b.routeId))) throw badRequest('Pick a route')
  noContent(res)
})

const routeBody = z.object({ name: text(60).min(1, 'Name the route'), defaultRunnerId: z.string().nullable().optional(), isActive: z.boolean().optional() })

adminCommunityRouter.post('/community/routes', async (req, res) => {
  const b = parse(routeBody, req.body)
  if (await one('SELECT 1 FROM cf_routes WHERE lower(name) = lower($1)', [b.name])) throw conflict('A route with this name already exists')
  await checkRunner(b.defaultRunnerId)
  const r = await one(
    `INSERT INTO cf_routes (name, default_runner_id, sort) VALUES ($1, $2, COALESCE((SELECT max(sort) + 1 FROM cf_routes), 0)) RETURNING id`,
    [b.name, b.defaultRunnerId ?? null],
  )
  ok(res, { id: r!.id }, 201)
})

adminCommunityRouter.patch('/community/routes/:id', async (req, res) => {
  const b = parse(routeBody.partial(), req.body)
  if (b.name && (await one('SELECT 1 FROM cf_routes WHERE lower(name) = lower($1) AND id <> $2', [b.name, req.params.id]))) throw conflict('A route with this name already exists')
  await checkRunner(b.defaultRunnerId)
  const r = await one(
    `UPDATE cf_routes SET name = COALESCE($2, name), default_runner_id = CASE WHEN $3 THEN $4 ELSE default_runner_id END,
       is_active = COALESCE($5, is_active) WHERE id = $1 RETURNING id`,
    [req.params.id, b.name ?? null, b.defaultRunnerId !== undefined, b.defaultRunnerId ?? null, b.isActive ?? null],
  )
  if (!r) throw notFound('Route not found')
  noContent(res)
})

adminCommunityRouter.delete('/community/routes/:id', async (req, res) => {
  if (await one('SELECT 1 FROM cf_spots WHERE route_id = $1 LIMIT 1', [req.params.id])) throw conflict('Move the drops on this route to another route first')
  await query('DELETE FROM cf_routes WHERE id = $1', [req.params.id])
  noContent(res)
})

// The whole order: routes top to bottom, and the drops on each route in order (moves drops between routes too).
adminCommunityRouter.put('/community/routes-order', async (req, res) => {
  const b = parse(
    z.object({ routes: z.array(z.object({ id: z.string().nullable(), spotIds: z.array(z.string()) })).max(100) }),
    req.body,
  )
  const ids = [...new Set(b.routes.map((r) => r.id).filter((x): x is string => !!x))]
  const known = new Set((await query('SELECT id FROM cf_routes WHERE id = ANY($1::text[])', [ids])).map((r) => r.id))
  if (ids.some((x) => !known.has(x))) throw badRequest('A route was removed meanwhile. Reload the page and try again.')
  await tx(async (db) => {
    let sort = 0
    for (const r of b.routes) {
      if (r.id) await query('UPDATE cf_routes SET sort = $2 WHERE id = $1', [r.id, sort++], db)
      let order = 1
      for (const s of r.spotIds) await query('UPDATE cf_spots SET route_id = $2, drop_order = $3 WHERE id = $1', [s, r.id, order++], db)
    }
  })
  noContent(res)
})

// ================================================================ feeders: accounts (bills) and spots (owner)

const ruleJson = (r: any) => ({
  id: r.id, startDate: r.start_date, endDate: r.end_date, kind: r.kind, days: (r.days ?? []).map(Number), everyN: Number(r.every_n),
  anchorDate: r.anchor_date, kg: Number(r.kg), text: describeRule({ kind: r.kind, days: (r.days ?? []).map(Number), every_n: Number(r.every_n), kg: Number(r.kg) }),
})

adminCommunityRouter.get('/community/feeders', async (req, res) => {
  const today = todayIST()
  const [accounts, spots, rules, items, routes, runners] = await Promise.all([
    query('SELECT * FROM cf_accounts ORDER BY lower(name)'),
    loadSpots(),
    query('SELECT * FROM cf_patterns ORDER BY start_date, created_at'),
    loadItems(),
    query('SELECT id, name FROM cf_routes ORDER BY sort, lower(name)'),
    query(`SELECT id, name FROM users WHERE is_active AND (role = 'ADMIN' OR (role = 'STAFF' AND 'cf_delivery' = ANY(staff_access))) ORDER BY lower(name)`),
  ])
  // Today's kg as production and packing see it: day changes included, switched-off spots and bills at 0.
  const [effective, mkg] = await Promise.all([loadSchedule(today, today), monthKg(monthOf(today))])
  const spotJson = (s: any) => {
    const mine = rules.filter((r) => r.spot_id === s.id)
    const current = mine.filter((r) => r.start_date <= today).map((r) => r.start_date).sort().pop()
    const active = mine.filter((r) => r.start_date === current)
    const upcoming = mine.filter((r) => r.start_date > today)
    return {
      id: s.id, accountId: s.account_id, name: s.name, area: s.area, phone: s.phone, mapUrl: s.map_url, routeId: s.route_id, route: s.route_name,
      dropOrder: s.drop_order, itemId: s.item_id, pricePaise: s.price_paise, packetSizes: (s.packet_sizes ?? []).map(Number), packingNote: s.packing_note,
      notes: s.notes, isActive: s.is_active, schedule: active.map(ruleJson), upcoming: upcoming.map(ruleJson),
      todayKg: effective.kg(s.id, today),
      // No kg booked this month: inactive for the month (comes back by itself once it has an order).
      monthKg: mkg.get(s.id) ?? 0,
    }
  }
  ok(res, {
    accounts: accounts.map((a) => ({
      id: a.id, name: a.name, phone: a.phone, notes: a.notes, deliveryChargePaise: a.delivery_charge_paise, gstPct: Number(a.gst_pct),
      openingMonth: a.opening_month, openingBalancePaise: isOwner(req) ? a.opening_balance_paise : undefined, // managers see no money owed
      isActive: a.is_active,
      spots: spots.filter((s) => s.account_id === a.id).map(spotJson),
    })),
    items: items.map((i) => ({ id: i.id, name: i.name, shortName: i.short_name, pricePaise: i.price_paise })),
    routes,
    runners,
  })
})

const accountBody = z.object({
  name: text(100).min(1, 'Enter the name on the bill'),
  phone: text(20).default(''),
  notes: text(500).default(''),
  deliveryChargePaise: paise.default(0),
  gstPct: z.coerce.number().min(0).max(28).default(0),
  openingMonth: month.optional(),
  openingBalancePaise: signedPaise.default(0),
  isActive: z.boolean().optional(),
})

adminCommunityRouter.post('/community/accounts', async (req, res) => {
  const b = parse(accountBody, req.body)
  if (await one('SELECT 1 FROM cf_accounts WHERE lower(name) = lower($1)', [b.name])) throw conflict('A bill with this name already exists')
  const a = await one(
    `INSERT INTO cf_accounts (name, phone, notes, delivery_charge_paise, gst_pct, opening_month, opening_balance_paise) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [b.name, b.phone, b.notes, b.deliveryChargePaise, b.gstPct, b.openingMonth ?? monthOf(todayIST()), b.openingBalancePaise],
  )
  ok(res, { id: a!.id }, 201)
})

adminCommunityRouter.patch('/community/accounts/:id', async (req, res) => {
  const b = sent(parse(accountBody.partial(), req.body), req.body)
  if (b.name && (await one('SELECT 1 FROM cf_accounts WHERE lower(name) = lower($1) AND id <> $2', [b.name, req.params.id]))) throw conflict('A bill with this name already exists')
  await tx(async (db) => {
    const was = await one('SELECT is_active, off_from FROM cf_accounts WHERE id = $1 FOR UPDATE', [req.params.id], db)
    if (!was) throw notFound('Bill not found')
    await query(
      `UPDATE cf_accounts SET name = COALESCE($2, name), phone = COALESCE($3, phone), notes = COALESCE($4, notes),
         delivery_charge_paise = COALESCE($5, delivery_charge_paise), gst_pct = COALESCE($6, gst_pct), opening_month = COALESCE($7, opening_month),
         opening_balance_paise = COALESCE($8, opening_balance_paise), is_active = COALESCE($9, is_active),
         off_from = CASE WHEN $9 IS TRUE THEN NULL WHEN $9 IS FALSE AND is_active THEN $10::date ELSE off_from END WHERE id = $1`,
      [req.params.id, b.name ?? null, b.phone ?? null, b.notes ?? null, b.deliveryChargePaise ?? null, b.gstPct ?? null, b.openingMonth ?? null, b.openingBalancePaise ?? null, b.isActive ?? null, todayIST()],
      db,
    )
    if (b.isActive === true && !was.is_active) {
      const spots = await query('SELECT id FROM cf_spots WHERE account_id = $1', [req.params.id], db)
      await switchedBackOn(spots.map((x) => x.id), was.off_from ?? todayIST(), db)
    }
  })
  noContent(res)
})

// Two customers become one bill: spots (each keeps its route, price and schedule), payments, opening
// balance and closed months all move together, so the money owed stays the same.
adminCommunityRouter.post('/community/accounts/:id/merge', async (req, res) => {
  const b = parse(z.object({ fromId: z.string(), name: text(100).min(1, 'Enter the name on the bill') }), req.body)
  const intoId = req.params.id
  if (b.fromId === intoId) throw badRequest('Pick a different customer to merge')
  await tx(async (db) => {
    const both = await query('SELECT * FROM cf_accounts WHERE id = ANY($1) ORDER BY id FOR UPDATE', [[intoId, b.fromId]], db)
    const into = both.find((a) => a.id === intoId)
    const from = both.find((a) => a.id === b.fromId)
    if (!into || !from) throw notFound('Customer not found')
    if (!into.is_active) throw conflict(`${into.name} is switched off. Switch it on first, or merge it into the other customer.`)
    if (await one('SELECT 1 FROM cf_accounts WHERE lower(name) = lower($1) AND id <> ALL($2)', [b.name, [intoId, b.fromId]], db)) throw conflict('Another bill already has this name')
    if (into.delivery_charge_paise !== from.delivery_charge_paise || Number(into.gst_pct) !== Number(from.gst_pct)) {
      throw conflict('These two have a different delivery charge or GST. Make them the same under Edit bill first.')
    }
    const owed = async () => {
      const rows = (await billsForMonth(monthOf(todayIST()), db)).rows.filter((x) => x.accountId === intoId || x.accountId === b.fromId)
      return `${rows.reduce((n, x) => n + (x.bill?.totalPaise ?? 0), 0)}|${rows.reduce((n, x) => n + x.balancePaise, 0)}`
    }
    const before = await owed()
    // A switched-off customer's spots stay off, from the same day; runners keep calling the number they had.
    await query(
      `UPDATE cf_spots SET account_id = $1, phone = CASE WHEN phone = '' AND $3 <> $4 THEN $3 ELSE phone END,
         off_from = CASE WHEN $5 THEN off_from ELSE LEAST(off_from, $6::date) END, is_active = is_active AND $5 WHERE account_id = $2`,
      [intoId, b.fromId, from.phone, into.phone, from.is_active, from.off_from ?? todayIST()],
      db,
    )
    await query('UPDATE cf_payments SET account_id = $1 WHERE account_id = $2', [intoId, b.fromId], db)
    await query(
      `INSERT INTO cf_bills (account_id, month, kg, days, food_paise, delivery_paise, gst_paise, total_paise, lines)
       SELECT $1, month, kg, days, food_paise, delivery_paise, gst_paise, total_paise, lines FROM cf_bills WHERE account_id = $2
       ON CONFLICT (account_id, month) DO UPDATE SET kg = cf_bills.kg + EXCLUDED.kg, days = cf_bills.days + EXCLUDED.days,
         food_paise = cf_bills.food_paise + EXCLUDED.food_paise, delivery_paise = cf_bills.delivery_paise + EXCLUDED.delivery_paise,
         gst_paise = cf_bills.gst_paise + EXCLUDED.gst_paise, total_paise = cf_bills.total_paise + EXCLUDED.total_paise, lines = cf_bills.lines || EXCLUDED.lines`,
      [intoId, b.fromId],
      db,
    )
    await query('DELETE FROM cf_accounts WHERE id = $1', [b.fromId], db)
    await query(
      `UPDATE cf_accounts SET name = $2, phone = $3, notes = $4, opening_month = LEAST(opening_month, $5), opening_balance_paise = opening_balance_paise + $6 WHERE id = $1`,
      [intoId, b.name, into.phone || from.phone, [into.notes, from.notes].filter(Boolean).join(' · '), from.opening_month, from.opening_balance_paise],
      db,
    )
    if ((await owed()) !== before) throw conflict('Nothing was merged: the amount owed would have changed. Check the first month and balance of both bills.')
  })
  noContent(res)
})

adminCommunityRouter.delete('/community/accounts/:id', async (req, res) => {
  if (await one('SELECT 1 FROM cf_spots WHERE account_id = $1 LIMIT 1', [req.params.id])) throw conflict('Move or remove its feeding spots first')
  if (await one('SELECT 1 FROM cf_payments WHERE account_id = $1 LIMIT 1', [req.params.id])) throw conflict('This bill has payments, so switch it off instead')
  await query('DELETE FROM cf_accounts WHERE id = $1', [req.params.id])
  noContent(res)
})

const ruleBody = z.object({
  kind: z.enum(['DAILY', 'WEEKDAYS', 'EVERY_N', 'MONTH_DAYS']),
  days: z.array(z.coerce.number().int().min(0).max(31)).max(31).default([]),
  everyN: z.coerce.number().int().min(1).max(31).default(1),
  anchorDate: date.nullable().optional(),
  kg,
})
const spotBody = z.object({
  accountId: z.string().optional(),
  newAccount: z.boolean().optional(),
  name: text(100).min(1, 'Name this feeding spot'),
  area: text(100).default(''),
  phone: text(20).default(''),
  mapUrl: z.union([z.literal(''), webLink]).default(''),
  routeId: z.string().nullable().default(null),
  itemId: z.string(),
  pricePaise: paise,
  packetSizes: z.array(z.coerce.number().positive().max(100)).max(5).default([]),
  packingNote: text(200).default(''),
  notes: text(500).default(''),
  isActive: z.boolean().optional(),
  schedule: z.object({ startDate: date, rules: z.array(ruleBody).max(6) }).optional(),
})

async function checkRules(rules: z.infer<typeof ruleBody>[]) {
  for (const r of rules) {
    if ((r.kind === 'WEEKDAYS' || r.kind === 'MONTH_DAYS') && !r.days.length) throw badRequest('Pick the days for this schedule')
    if (r.kind === 'WEEKDAYS' && r.days.some((d) => d > 6)) throw badRequest('Weekdays go from 0 (Sunday) to 6 (Saturday)')
    if (r.kind === 'MONTH_DAYS' && r.days.some((d) => d < 1)) throw badRequest('Days of the month go from 1 to 31')
  }
}

/** A new schedule from startDate: replaces any rules starting on or after it. */
async function saveSchedule(spotId: string, startDate: string, rules: z.infer<typeof ruleBody>[], by: string, db?: any) {
  await checkRules(rules)
  await query('DELETE FROM cf_patterns WHERE spot_id = $1 AND start_date >= $2', [spotId, startDate], db)
  // Stopping still needs a rule from that date, or the earlier schedule would carry on: 0 kg every day.
  const stopped = !rules.length
  if (stopped) rules = [{ kind: 'DAILY', days: [], everyN: 1, anchorDate: null, kg: 0 }]
  for (const r of rules) {
    await query(
      `INSERT INTO cf_patterns (spot_id, start_date, kind, days, every_n, anchor_date, kg) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [spotId, startDate, r.kind, r.days, r.everyN, r.kind === 'EVERY_N' ? r.anchorDate ?? startDate : null, r.kg],
      db,
    )
  }
  const summary = !stopped ? `New schedule: ${rules.map((r) => describeRule({ kind: r.kind, days: r.days, every_n: r.everyN, kg: r.kg })).join(' + ')}` : 'Stopped'
  const late = !!(await one('SELECT 1 FROM cf_locks WHERE date >= $1 LIMIT 1', [startDate], db))
  await query('INSERT INTO cf_changes (spot_id, date_from, summary, late, by_name) VALUES ($1,$2,$3,$4,$5)', [spotId, startDate, summary, late, by], db)
}

adminCommunityRouter.post('/community/spots', async (req, res) => {
  const b = parse(spotBody, req.body)
  if (await one('SELECT 1 FROM cf_spots WHERE lower(name) = lower($1)', [b.name])) throw conflict('A feeding spot with this name already exists')
  if (!(await one('SELECT 1 FROM cf_items WHERE id = $1', [b.itemId]))) throw badRequest('Pick an item')
  if (b.routeId && !(await one('SELECT 1 FROM cf_routes WHERE id = $1', [b.routeId]))) throw badRequest('Pick a route')
  if (b.schedule) await assertMonthOpen(b.schedule.startDate)
  const id = await tx(async (db) => {
    let accountId = b.accountId
    if (!accountId || b.newAccount) {
      if (await one('SELECT 1 FROM cf_accounts WHERE lower(name) = lower($1)', [b.name], db)) throw conflict('A bill with this name already exists, so add the spot to it')
      accountId = (await one(`INSERT INTO cf_accounts (name, phone, opening_month) VALUES ($1, $2, $3) RETURNING id`, [b.name, b.phone, monthOf(b.schedule?.startDate ?? todayIST())], db))!.id
    } else if (!(await one('SELECT 1 FROM cf_accounts WHERE id = $1', [accountId], db))) throw badRequest('Pick the bill')
    const s = await one(
      `INSERT INTO cf_spots (account_id, name, area, phone, map_url, route_id, drop_order, item_id, price_paise, packet_sizes, packing_note, notes)
       VALUES ($1,$2,$3,$4,$5,$6, COALESCE((SELECT max(drop_order) + 1 FROM cf_spots WHERE route_id = $6), 1), $7,$8,$9,$10,$11) RETURNING id`,
      [accountId, b.name, b.area, b.phone, b.mapUrl, b.routeId, b.itemId, b.pricePaise, b.packetSizes, b.packingNote, b.notes],
      db,
    )
    if (b.schedule) await saveSchedule(s!.id, b.schedule.startDate, b.schedule.rules, who(req), db)
    return s!.id
  })
  ok(res, { id }, 201)
})

adminCommunityRouter.patch('/community/spots/:id', async (req, res) => {
  const b = sent(parse(spotBody.omit({ schedule: true, newAccount: true }).partial(), req.body), req.body)
  if (b.name && (await one('SELECT 1 FROM cf_spots WHERE lower(name) = lower($1) AND id <> $2', [b.name, req.params.id]))) throw conflict('A feeding spot with this name already exists')
  if (b.accountId && !(await one('SELECT 1 FROM cf_accounts WHERE id = $1', [b.accountId]))) throw badRequest('Pick the bill')
  if (b.routeId && !(await one('SELECT 1 FROM cf_routes WHERE id = $1', [b.routeId]))) throw badRequest('Pick a route')
  if (b.itemId && !(await one('SELECT 1 FROM cf_items WHERE id = $1', [b.itemId]))) throw badRequest('Pick an item')
  const moved = b.routeId !== undefined
  const was = await one('SELECT is_active, off_from FROM cf_spots WHERE id = $1', [req.params.id])
  if (!was) throw notFound('Feeding spot not found')
  const s = await tx(async (db) => {
    const row = await one(
      `UPDATE cf_spots SET account_id = COALESCE($2, account_id), name = COALESCE($3, name), area = COALESCE($4, area), phone = COALESCE($5, phone),
         map_url = COALESCE($6, map_url), route_id = CASE WHEN $7 THEN $8 ELSE route_id END,
         drop_order = CASE WHEN $7 AND route_id IS DISTINCT FROM $8 THEN COALESCE((SELECT max(drop_order) + 1 FROM cf_spots WHERE route_id = $8), 1) ELSE drop_order END,
         item_id = COALESCE($9, item_id), price_paise = COALESCE($10, price_paise), packet_sizes = COALESCE($11, packet_sizes),
         packing_note = COALESCE($12, packing_note), notes = COALESCE($13, notes), is_active = COALESCE($14, is_active),
         off_from = CASE WHEN $14 IS TRUE THEN NULL WHEN $14 IS FALSE AND is_active THEN $15::date ELSE off_from END
       WHERE id = $1 RETURNING id`,
      [req.params.id, b.accountId ?? null, b.name ?? null, b.area ?? null, b.phone ?? null, b.mapUrl ?? null, moved, b.routeId ?? null,
        b.itemId ?? null, b.pricePaise ?? null, b.packetSizes ?? null, b.packingNote ?? null, b.notes ?? null, b.isActive ?? null, todayIST()],
      db,
    )
    if (row && b.isActive === true && !was.is_active) await switchedBackOn([req.params.id], was.off_from ?? todayIST(), db)
    return row
  })
  if (!s) throw notFound('Feeding spot not found')
  noContent(res)
})

adminCommunityRouter.delete('/community/spots/:id', async (req, res) => {
  const used = await one(
    `SELECT 1 FROM cf_patterns WHERE spot_id = $1 AND kg > 0 UNION ALL SELECT 1 FROM cf_overrides WHERE spot_id = $1 AND kg > 0
     UNION ALL SELECT 1 FROM cf_deliveries WHERE spot_id = $1 AND delivered_at IS NOT NULL LIMIT 1`,
    [req.params.id],
  )
  if (used) throw conflict('This spot has deliveries on its calendar, so switch it off instead (its old bills stay correct).')
  await query('DELETE FROM cf_spots WHERE id = $1', [req.params.id])
  noContent(res)
})

adminCommunityRouter.put('/community/spots/:id/schedule', async (req, res) => {
  const b = parse(z.object({ startDate: date, rules: z.array(ruleBody).max(6) }), req.body)
  if (!(await one('SELECT 1 FROM cf_spots WHERE id = $1', [req.params.id]))) throw notFound('Feeding spot not found')
  await assertMonthOpen(b.startDate)
  await tx((db) => saveSchedule(req.params.id, b.startDate, b.rules, who(req), db))
  noContent(res)
})

// ================================================================ getting next month ready (owner)

/** Only next month can be got ready: this month has started, and later months follow from next month. */
const qNextMonth = (req: Request) => {
  const m = String(req.params.month ?? req.query.month ?? nextMonth())
  if (m !== nextMonth()) throw badRequest(`Only next month (${monthName(nextMonth())}) can be got ready here`)
  return m
}

adminCommunityRouter.get('/community/new-month', async (req, res) => {
  const { signs: _signs, ...c } = await newMonthCheck(qNextMonth(req))
  ok(res, c)
})

// Use the suggested schedule (or stop) from the 1st for the spots picked.
adminCommunityRouter.post('/community/new-month/:month/apply', async (req, res) => {
  const m = qNextMonth(req)
  const b = parse(z.object({ spotIds: z.array(z.string()).min(1).max(1000) }), req.body)
  await assertMonthOpen(monthStart(m))
  const c = await newMonthCheck(m)
  const byId = new Map(c.look.map((x) => [x.spotId, x]))
  let applied = 0
  await tx(async (db) => {
    for (const spotId of b.spotIds) {
      const x = byId.get(spotId)
      if (!x?.suggestion) continue
      const rules = x.suggestion.rules.map((r) => ({ kind: r.kind, days: r.days, everyN: r.every_n, anchorDate: r.anchor_date, kg: r.kg }))
      await saveSchedule(spotId, c.start, rules, who(req), db)
      applied++
    }
  })
  ok(res, { applied })
})

// Keep what next month has now for one spot (it stops asking until something changes).
adminCommunityRouter.post('/community/new-month/:month/keep', async (req, res) => {
  const m = qNextMonth(req)
  const b = parse(z.object({ spotId: z.string() }), req.body)
  const c = await newMonthCheck(m)
  if (!c.signs[b.spotId]) throw notFound('Feeding spot not found')
  const state = await newMonthState(m)
  state.kept[b.spotId] = c.signs[b.spotId]
  await saveNewMonthState(state)
  noContent(res)
})

adminCommunityRouter.post('/community/new-month/:month/ready', async (req, res) => {
  const m = qNextMonth(req)
  const c = await newMonthCheck(m)
  if (c.look.length) throw conflict(`${c.look.length} customer${c.look.length === 1 ? ' still needs' : 's still need'} a look first`)
  const state = await newMonthState(m)
  state.readyAt = new Date().toISOString()
  await saveNewMonthState(state)
  noContent(res)
})

// ================================================================ calendar (owner)

adminCommunityRouter.get('/community/calendar', async (req, res) => {
  const m = qMonth(req)
  const from = monthStart(m)
  const to = monthEnd(m)
  const [spots, items, schedule, changes, locks, closed] = await Promise.all([
    loadSpots(),
    loadItems(),
    loadSchedule(from, to),
    query(`SELECT c.*, s.name AS spot FROM cf_changes c JOIN cf_spots s ON s.id = c.spot_id ORDER BY c.created_at DESC LIMIT 30`),
    query('SELECT date FROM cf_locks WHERE date BETWEEN $1 AND $2', [from, to]),
    one('SELECT 1 FROM cf_month_closes WHERE month = $1', [m]),
  ])
  const dates = datesBetween(from, to)
  const itemById = new Map(items.map((i) => [i.id, i]))
  const rows = spots.map((s) => {
    const days = dates.map((d) => {
      const v = schedule.kg(s.id, d)
      return schedule.overridden(s.id, d) ? { kg: v, o: 1 } : { kg: v }
    })
    return {
      spotId: s.id, name: s.name, account: s.account_name, area: s.area, route: s.route_name ?? '', item: itemById.get(s.item_id)?.short_name ?? '',
      itemId: s.item_id, isActive: s.is_active, days, kg: r2(days.reduce((n, x) => n + x.kg, 0)), deliveries: days.filter((x) => x.kg > 0).length,
    }
  })
  const dayTotals = dates.map((_, i) => r2(rows.reduce((n, r) => n + r.days[i].kg, 0)))
  const byItem = items.map((i) => ({ item: i.short_name, kg: r2(rows.filter((r) => r.itemId === i.id).reduce((n, r) => n + r.kg, 0)) })).filter((x) => x.kg)
  // From the 20th, and when looking at next month: how many customers next month still needs a look at.
  const showBanner = m === nextMonth() || (m === monthOf(todayIST()) && Number(todayIST().slice(8)) >= 20)
  ok(res, {
    month: m,
    newMonth: showBanner ? await newMonthBanner() : null,
    dates,
    closed: !!closed,
    locked: locks.map((l) => l.date),
    rows,
    dayTotals,
    byItem,
    totalKg: r2(dayTotals.reduce((n, v) => n + v, 0)),
    changes: changes.map((c) => ({ spot: c.spot, from: c.date_from, to: c.date_to, summary: c.summary, late: c.late, by: c.by_name, at: c.created_at })),
  })
})

// Change kg on one day or a range of days. kg null = back to the schedule.
adminCommunityRouter.put('/community/calendar', async (req, res) => {
  const b = parse(
    z.object({ spotIds: z.array(z.string()).min(1).max(300), from: date, to: date.optional(), kg: kg.nullable(), note: text(100).default('') }),
    req.body,
  )
  const to = b.to ?? b.from
  if (to < b.from) throw badRequest('The end date is before the start date')
  if (datesBetween(b.from, to).length > 92) throw badRequest('Change at most 3 months at a time')
  await assertMonthOpen(b.from, to)
  const schedule = await loadSchedule(b.from, to)
  const dates = datesBetween(b.from, to)
  const late = !!(await one('SELECT 1 FROM cf_locks WHERE date BETWEEN $1 AND $2 LIMIT 1', [b.from, to]))
  await tx(async (db) => {
    for (const spotId of b.spotIds) {
      if (!(await one('SELECT 1 FROM cf_spots WHERE id = $1', [spotId], db))) throw notFound('Feeding spot not found')
      const before = dates.map((d) => schedule.kg(spotId, d))
      if (b.kg == null) await query('DELETE FROM cf_overrides WHERE spot_id = $1 AND date BETWEEN $2 AND $3', [spotId, b.from, to], db)
      else {
        // Every day of the range in one statement (100 spots × a month was 3,000+ separate saves).
        await query(
          `INSERT INTO cf_overrides (spot_id, date, kg) SELECT $1, d::date, $4 FROM generate_series($2::date, $3::date, interval '1 day') d
           ON CONFLICT (spot_id, date) DO UPDATE SET kg = EXCLUDED.kg, updated_at = now()`,
          [spotId, b.from, to, b.kg],
          db,
        )
      }
      const was = [...new Set(before)].map((v) => `${v}`).join('/')
      const now = b.kg == null ? 'back to schedule' : `${b.kg} kg`
      const range = dates.length === 1 ? '' : ` (${dates.length} days)`
      await query(
        'INSERT INTO cf_changes (spot_id, date_from, date_to, summary, late, by_name) VALUES ($1,$2,$3,$4,$5,$6)',
        [spotId, b.from, to, `${was} → ${now}${range}${b.note ? ` · ${b.note}` : ''}`, late, who(req)],
        db,
      )
    }
  })
  noContent(res)
})

// ================================================================ bills and payments (owner)

adminCommunityRouter.get('/community/bills', async (req, res) => {
  const m = qMonth(req)
  const [b, reminder] = await Promise.all([billsForMonth(m), setting('reminder', { template: '' })])
  ok(res, {
    ...b,
    rows: b.rows.map((r) => ({ ...r, reminder: reminderText(reminder.template, r) })),
    totals: {
      billedPaise: b.rows.reduce((n, r) => n + (r.bill?.totalPaise ?? 0), 0),
      kg: r2(b.rows.reduce((n, r) => n + (r.bill?.kg ?? 0), 0)),
      broughtForwardPaise: b.rows.reduce((n, r) => n + r.broughtForwardPaise, 0),
      receivedPaise: b.rows.reduce((n, r) => n + r.receivedPaise, 0),
      outstandingPaise: b.rows.reduce((n, r) => n + Math.max(0, r.balancePaise), 0),
      payments: b.rows.reduce((n, r) => n + r.payments.length, 0),
    },
  })
})

const paymentBody = z.object({
  accountId: z.string(),
  month,
  paidOn: entryDate,
  amountPaise: signedPaise.refine((v) => v !== 0, 'Enter the amount'),
  method: text(30).default('UPI'),
  reference: text(100).default(''),
  notes: text(300).default(''),
})

adminCommunityRouter.post('/community/payments', async (req, res) => {
  const b = parse(paymentBody, req.body)
  if (!(await one('SELECT 1 FROM cf_accounts WHERE id = $1', [b.accountId]))) throw badRequest('Pick the bill')
  const p = await one(
    `INSERT INTO cf_payments (account_id, month, paid_on, amount_paise, method, reference, notes) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [b.accountId, b.month, b.paidOn, b.amountPaise, b.method, b.reference, b.notes],
  )
  ok(res, paymentJson(p), 201)
})

adminCommunityRouter.patch('/community/payments/:id', async (req, res) => {
  const b = sent(parse(paymentBody.omit({ accountId: true }).partial(), req.body), req.body)
  const p = await one(
    `UPDATE cf_payments SET month = COALESCE($2, month), paid_on = COALESCE($3, paid_on), amount_paise = COALESCE($4, amount_paise),
       method = COALESCE($5, method), reference = COALESCE($6, reference), notes = COALESCE($7, notes) WHERE id = $1 RETURNING *`,
    [req.params.id, b.month ?? null, b.paidOn ?? null, b.amountPaise ?? null, b.method ?? null, b.reference ?? null, b.notes ?? null],
  )
  if (!p) throw notFound('Payment not found')
  ok(res, paymentJson(p))
})

adminCommunityRouter.delete('/community/payments/:id', async (req, res) => {
  await query('DELETE FROM cf_payments WHERE id = $1', [req.params.id])
  noContent(res)
})

// Close a month: its bills are frozen (price or calendar edits no longer change them).
adminCommunityRouter.post('/community/months/:month/close', async (req, res) => {
  const m = parse(month, req.params.month)
  if (m >= monthOf(todayIST())) throw badRequest('A month can be closed once it is over')
  const [accounts, spots, items] = await Promise.all([query('SELECT * FROM cf_accounts'), loadSpots(), loadItems()])
  const bills = await liveBills(m, accounts, spots, items)
  await tx(async (db) => {
    if (await one('SELECT 1 FROM cf_month_closes WHERE month = $1', [m], db)) throw conflict('This month is already closed')
    for (const b of bills.values()) {
      await query(
        `INSERT INTO cf_bills (account_id, month, kg, days, food_paise, delivery_paise, gst_paise, total_paise, lines) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [b.accountId, m, b.kg, b.days, b.foodPaise, b.deliveryPaise, b.gstPaise, b.totalPaise, JSON.stringify(b.lines)],
        db,
      )
    }
    await query('INSERT INTO cf_month_closes (month, by_name) VALUES ($1, $2)', [m, who(req)], db)
  })
  noContent(res)
})

adminCommunityRouter.delete('/community/months/:month/close', async (req, res) => {
  const m = parse(month, req.params.month)
  await tx(async (db) => {
    await query('DELETE FROM cf_bills WHERE month = $1', [m], db)
    await query('DELETE FROM cf_month_closes WHERE month = $1', [m], db)
  })
  noContent(res)
})

// ================================================================ recipes, costs and settings (owner)

adminCommunityRouter.get('/community/recipes', async (_req, res) => {
  const [items, ingredients, vessels, otherCosts, reminder] = await Promise.all([
    loadItems(),
    loadIngredients(),
    setting('vessels', { count: 3, capacityKg: 160 }),
    setting('otherCosts', { packagingPaise: 50, fuelPaise: 150, miscPaise: 250 }),
    setting('reminder', { template: '' }),
  ])
  const cost = new Map(ingredients.map((g) => [g.id, g.cost_paise]))
  ok(res, {
    items: items.map((i) => ({
      id: i.id, code: i.code, name: i.name, shortName: i.short_name, chickenNote: i.chicken_note, baseKg: i.base_kg, pricePaise: i.price_paise,
      piecesPerKg: i.pieces_per_kg, isActive: i.is_active, batchKg: i.batch_kg, cookNote: i.cook_note,
      recipe: i.recipe.map((l) => ({ ingredientId: l.ingredient_id, qty: l.qty })),
      costPerKgPaise: Math.round(i.recipe.reduce((n, l) => n + l.qty * (cost.get(l.ingredient_id) ?? 0), 0) / i.base_kg),
    })),
    ingredients: ingredients.map((g) => ({ id: g.id, name: g.name, unit: g.unit, costPaise: g.cost_paise, buyDays: g.buy_days, trackStock: g.track_stock, isActive: g.is_active })),
    settings: { vessels, otherCosts, reminder },
  })
})

adminCommunityRouter.patch('/community/items/:id', async (req, res) => {
  const b = parse(
    z.object({
      name: text(100).min(1), shortName: text(30).min(1), chickenNote: text(60), baseKg: z.coerce.number().positive().max(1000),
      pricePaise: paise, piecesPerKg: z.coerce.number().min(0).max(200), isActive: z.boolean(),
      batchKg: z.coerce.number().positive().max(1000).nullable(), cookNote: text(1000),
      recipe: z.array(z.object({ ingredientId: z.string(), qty: z.coerce.number().min(0).max(10000) })).max(30),
    }).partial(),
    req.body,
  )
  if (b.recipe?.length) {
    const ids = [...new Set(b.recipe.map((l) => l.ingredientId))]
    const found = await query('SELECT id FROM cf_ingredients WHERE id = ANY($1::text[])', [ids])
    if (found.length !== ids.length) throw badRequest('An ingredient in this recipe no longer exists. Reload the page and try again.')
  }
  await tx(async (db) => {
    const i = await one(
      `UPDATE cf_items SET name = COALESCE($2, name), short_name = COALESCE($3, short_name), chicken_note = COALESCE($4, chicken_note),
         base_kg = COALESCE($5, base_kg), price_paise = COALESCE($6, price_paise), pieces_per_kg = COALESCE($7, pieces_per_kg), is_active = COALESCE($8, is_active),
         batch_kg = CASE WHEN $9 THEN $10::numeric ELSE batch_kg END, cook_note = COALESCE($11, cook_note)
       WHERE id = $1 RETURNING id`,
      [req.params.id, b.name ?? null, b.shortName ?? null, b.chickenNote ?? null, b.baseKg ?? null, b.pricePaise ?? null, b.piecesPerKg ?? null, b.isActive ?? null,
        b.batchKg !== undefined, b.batchKg ?? null, b.cookNote ?? null],
      db,
    )
    if (!i) throw notFound('Item not found')
    if (b.recipe) {
      await query('DELETE FROM cf_recipe_lines WHERE item_id = $1', [i.id], db)
      for (const l of b.recipe) await query('INSERT INTO cf_recipe_lines (item_id, ingredient_id, qty) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [i.id, l.ingredientId, l.qty], db)
    }
  })
  noContent(res)
})

const ingredientBody = z.object({
  name: text(60).min(1, 'Name the ingredient'),
  unit: z.enum(['kg', 'L', 'tbsp', 'pcs']).default('kg'),
  costPaise: paise.default(0),
  buyDays: z.coerce.number().int().min(0).max(60).default(0),
  trackStock: z.boolean().default(true),
  isActive: z.boolean().optional(),
})
adminCommunityRouter.post('/community/ingredients', async (req, res) => {
  const b = parse(ingredientBody, req.body)
  if (await one('SELECT 1 FROM cf_ingredients WHERE lower(name) = lower($1)', [b.name])) throw conflict('This ingredient already exists')
  const g = await one(
    `INSERT INTO cf_ingredients (name, unit, cost_paise, buy_days, track_stock, sort) VALUES ($1,$2,$3,$4,$5, COALESCE((SELECT max(sort) + 1 FROM cf_ingredients), 0)) RETURNING id`,
    [b.name, b.unit, b.costPaise, b.buyDays, b.trackStock],
  )
  ok(res, { id: g!.id }, 201)
})
adminCommunityRouter.patch('/community/ingredients/:id', async (req, res) => {
  const b = sent(parse(ingredientBody.partial(), req.body), req.body)
  if (b.name && (await one('SELECT 1 FROM cf_ingredients WHERE lower(name) = lower($1) AND id <> $2', [b.name, req.params.id]))) throw conflict('This ingredient already exists')
  const g = await one(
    `UPDATE cf_ingredients SET name = COALESCE($2, name), unit = COALESCE($3, unit), cost_paise = COALESCE($4, cost_paise), buy_days = COALESCE($5, buy_days),
       track_stock = COALESCE($6, track_stock), is_active = COALESCE($7, is_active) WHERE id = $1 RETURNING id`,
    [req.params.id, b.name ?? null, b.unit ?? null, b.costPaise ?? null, b.buyDays ?? null, b.trackStock ?? null, b.isActive ?? null],
  )
  if (!g) throw notFound('Ingredient not found')
  noContent(res)
})

const settingsBody = z.object({
  vessels: z.object({ count: z.coerce.number().int().min(1).max(20), capacityKg: z.coerce.number().positive().max(2000) }).optional(),
  otherCosts: z.object({ packagingPaise: paise, fuelPaise: paise, miscPaise: paise }).optional(),
  reminder: z.object({ template: text(3000).min(10, 'Write the reminder message') }).optional(),
})
adminCommunityRouter.put('/community/settings', async (req, res) => {
  const b = parse(settingsBody, req.body)
  for (const [key, value] of Object.entries(b)) {
    if (value) await query('INSERT INTO cf_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [key, JSON.stringify(value)])
  }
  noContent(res)
})

// ================================================================ purchasing and stock (owner)

adminCommunityRouter.get('/community/purchasing', async (req, res) => {
  const m = qMonth(req)
  const [stock, purchases, ingredients] = await Promise.all([
    stockAndNeeds(),
    query(
      `SELECT p.*, g.name AS ingredient, g.unit FROM cf_purchases p JOIN cf_ingredients g ON g.id = p.ingredient_id
        WHERE p.bought_on BETWEEN $1 AND $2 ORDER BY p.bought_on DESC, p.created_at DESC`,
      [monthStart(m), monthEnd(m)],
    ),
    loadIngredients(),
  ])
  ok(res, {
    month: m,
    stock,
    ingredients: ingredients.filter((g) => g.is_active).map((g) => ({ id: g.id, name: g.name, unit: g.unit, costPaise: g.cost_paise })),
    suppliers: (await query(`SELECT DISTINCT supplier FROM cf_purchases WHERE supplier <> '' ORDER BY supplier`)).map((r) => r.supplier),
    purchases: purchases.map((p) => ({
      id: p.id, boughtOn: p.bought_on, supplier: p.supplier, ingredientId: p.ingredient_id, ingredient: p.ingredient, unit: p.unit, qty: Number(p.qty),
      ratePaise: p.rate_paise, totalPaise: p.total_paise, isPaid: p.is_paid, paidOn: p.paid_on, method: p.method, notes: p.notes,
    })),
    spentPaise: purchases.reduce((n, p) => n + p.total_paise, 0),
    unpaidPaise: purchases.filter((p) => !p.is_paid).reduce((n, p) => n + p.total_paise, 0),
  })
})

const purchaseBody = z.object({
  boughtOn: entryDate,
  supplier: text(100).default(''),
  ingredientId: z.string(),
  qty: z.coerce.number().positive('Enter the quantity').max(100000),
  ratePaise: paise.default(0),
  totalPaise: paise.optional(),
  isPaid: z.boolean().default(false),
  paidOn: entryDate.nullable().optional(),
  method: text(30).default(''),
  notes: text(300).default(''),
})
adminCommunityRouter.post('/community/purchases', async (req, res) => {
  const b = parse(purchaseBody, req.body)
  if (!(await one('SELECT 1 FROM cf_ingredients WHERE id = $1', [b.ingredientId]))) throw badRequest('Pick the ingredient')
  const total = b.totalPaise ?? Math.round(b.qty * b.ratePaise)
  if (total > MAX_PAISE) throw badRequest(TOO_BIG)
  const p = await one(
    `INSERT INTO cf_purchases (bought_on, supplier, ingredient_id, qty, rate_paise, total_paise, is_paid, paid_on, method, notes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
    [b.boughtOn, b.supplier, b.ingredientId, r3(b.qty), b.ratePaise, total, b.isPaid, b.isPaid ? b.paidOn ?? b.boughtOn : null, b.method, b.notes],
  )
  ok(res, { id: p!.id }, 201)
})
adminCommunityRouter.patch('/community/purchases/:id', async (req, res) => {
  const b = sent(parse(purchaseBody.partial(), req.body), req.body)
  const was = await one('SELECT qty, rate_paise FROM cf_purchases WHERE id = $1', [req.params.id])
  if (!was) throw notFound('Purchase not found')
  if (b.ingredientId && !(await one('SELECT 1 FROM cf_ingredients WHERE id = $1', [b.ingredientId]))) throw badRequest('Pick the ingredient')
  // Quantity × rate again only when one of them changed: a total typed by hand stays as it was otherwise.
  const qty = b.qty == null ? Number(was.qty) : r3(b.qty)
  const rate = b.ratePaise ?? was.rate_paise
  const changed = qty !== Number(was.qty) || rate !== was.rate_paise
  const total = b.totalPaise ?? (changed ? Math.round(qty * rate) : null)
  if (total != null && total > MAX_PAISE) throw badRequest(TOO_BIG)
  const p = await one(
    `UPDATE cf_purchases SET bought_on = COALESCE($2, bought_on), supplier = COALESCE($3, supplier), ingredient_id = COALESCE($4, ingredient_id),
       qty = COALESCE($5, qty), rate_paise = COALESCE($6, rate_paise), total_paise = COALESCE($7, total_paise), is_paid = COALESCE($8, is_paid),
       paid_on = CASE WHEN $8 IS NULL THEN paid_on WHEN $8 THEN COALESCE($9, paid_on, CURRENT_DATE) ELSE NULL END,
       method = COALESCE($10, method), notes = COALESCE($11, notes) WHERE id = $1 RETURNING id`,
    [req.params.id, b.boughtOn ?? null, b.supplier ?? null, b.ingredientId ?? null, b.qty == null ? null : r3(b.qty), b.ratePaise ?? null,
      total, b.isPaid ?? null, b.paidOn ?? null, b.method ?? null, b.notes ?? null],
  )
  if (!p) throw notFound('Purchase not found')
  noContent(res)
})
adminCommunityRouter.delete('/community/purchases/:id', async (req, res) => {
  await query('DELETE FROM cf_purchases WHERE id = $1', [req.params.id])
  noContent(res)
})
adminCommunityRouter.post('/community/stock-counts', async (req, res) => {
  const b = parse(z.object({ countedOn: entryDate, counts: z.array(z.object({ ingredientId: z.string(), qty: z.coerce.number().min(0).max(1000000) })).min(1) }), req.body)
  for (const c of b.counts) {
    await query(
      `INSERT INTO cf_stock_counts (ingredient_id, counted_on, qty) SELECT id, $2, $3 FROM cf_ingredients WHERE id = $1
       ON CONFLICT (ingredient_id, counted_on) DO UPDATE SET qty = EXCLUDED.qty`,
      [c.ingredientId, b.countedOn, r3(c.qty)],
    )
  }
  noContent(res)
})

// ================================================================ staff and payroll (owner)

adminCommunityRouter.get('/community/payroll', async (req, res) => ok(res, await payroll(qMonth(req))))

const staffBody = z.object({
  name: text(80).min(1, 'Enter their name'),
  role: text(80).default(''),
  phone: text(20).default(''),
  salaryPaise: paise,
  joinedOn: date,
  leftOn: date.nullable().optional(),
  // Their app login: days fill in by themselves when it does work. null = no login, the owner marks days.
  userId: z.string().max(80).nullable().optional(),
})
/** Checks the login exists and isn't a customer, and isn't already someone else's on the payroll. */
async function checkStaffLogin(userId: string | null | undefined, staffId: string | null) {
  if (!userId) return
  const u = await one(`SELECT id FROM users WHERE id = $1 AND role IN ('ADMIN', 'STAFF')`, [userId])
  if (!u) throw badRequest('Pick one of the staff logins')
  const taken = await one('SELECT name FROM cf_staff WHERE user_id = $1 AND id IS DISTINCT FROM $2', [userId, staffId])
  if (taken) throw conflict(`That login is already linked to ${taken.name}`)
}
adminCommunityRouter.post('/community/staff', async (req, res) => {
  const b = parse(staffBody, req.body)
  await checkStaffLogin(b.userId, null)
  const s = await one(
    `INSERT INTO cf_staff (name, role, phone, salary_paise, joined_on, left_on, user_id, linked_on, sort)
     VALUES ($1,$2,$3,$4,$5,$6,$7, CASE WHEN $7::text IS NULL THEN NULL ELSE GREATEST($5::date, $8::date) END, COALESCE((SELECT max(sort) + 1 FROM cf_staff), 0)) RETURNING id`,
    [b.name, b.role, b.phone, b.salaryPaise, b.joinedOn, b.leftOn ?? null, b.userId || null, todayIST()],
  )
  ok(res, { id: s!.id }, 201)
})
/** Logins the owner can link to payroll people (owners and staff, not customers), and who each is linked to. */
adminCommunityRouter.get('/community/staff-logins', async (_req, res) => {
  const rows = await query(
    `SELECT u.id, u.name, u.email, u.role, u.staff_access, u.is_active, s.id AS staff_id, s.name AS staff_name
     FROM users u LEFT JOIN cf_staff s ON s.user_id = u.id WHERE u.role IN ('ADMIN', 'STAFF') ORDER BY u.role DESC, lower(u.name)`,
  )
  ok(res, rows.map((r) => ({ id: r.id, name: r.name, email: r.email, role: r.role, access: r.staff_access, active: r.is_active, staffId: r.staff_id, staffName: r.staff_name })))
})
/** One person's day: what their login did (from the app) and the owner's mark, for the day pop-up. */
adminCommunityRouter.get('/community/payroll/day', async (req, res) => {
  const d = parse(date, req.query.date)
  const s = await one('SELECT id, name, user_id, linked_on FROM cf_staff WHERE id = $1', [String(req.query.staffId ?? '')])
  if (!s) throw notFound('Staff member not found')
  const mark = await one('SELECT status FROM cf_attendance WHERE staff_id = $1 AND date = $2', [s.id, d])
  const work = s.user_id ? ((await workBetween([s.user_id], d, d)).get(s.user_id)?.get(d) ?? []) : []
  const kinds = work.map((w) => w.kind)
  ok(res, {
    staffId: s.id, name: s.name, date: d, linked: !!s.user_id, linkedOn: s.linked_on, mark: mark?.status ?? null,
    auto: dayState({ linked: linkedOn(s, d), date: d, today: todayIST(), kinds }),
    state: dayState({ linked: linkedOn(s, d), date: d, today: todayIST(), mark: mark?.status, kinds }),
    work,
  })
})
adminCommunityRouter.patch('/community/staff/:id', async (req, res) => {
  const b = sent(parse(staffBody.partial(), req.body), req.body)
  await checkStaffLogin(b.userId, req.params.id)
  const s = await one(
    `UPDATE cf_staff SET name = COALESCE($2, name), role = COALESCE($3, role), phone = COALESCE($4, phone), salary_paise = COALESCE($5, salary_paise),
       joined_on = COALESCE($6, joined_on), left_on = CASE WHEN $7 THEN $8 ELSE left_on END,
       linked_on = CASE WHEN NOT $9 THEN linked_on WHEN $10::text IS NULL THEN NULL WHEN user_id IS NULL THEN $11::date ELSE linked_on END,
       user_id = CASE WHEN $9 THEN $10 ELSE user_id END WHERE id = $1 RETURNING id`,
    [req.params.id, b.name ?? null, b.role ?? null, b.phone ?? null, b.salaryPaise ?? null, b.joinedOn ?? null, b.leftOn !== undefined, b.leftOn ?? null,
      b.userId !== undefined, b.userId || null, todayIST()],
  )
  if (!s) throw notFound('Staff member not found')
  noContent(res)
})
adminCommunityRouter.delete('/community/staff/:id', async (req, res) => {
  if (await one('SELECT 1 FROM cf_staff_payments WHERE staff_id = $1 LIMIT 1', [req.params.id])) throw conflict('They have pay recorded, so set the day they left instead')
  await query('DELETE FROM cf_staff WHERE id = $1', [req.params.id])
  noContent(res)
})
adminCommunityRouter.put('/community/attendance', async (req, res) => {
  // P worked, H half day, O day off, A absent; AUTO = take the owner's mark away (back to what the app shows).
  const b = parse(z.object({ staffId: z.string(), date, status: z.enum(['P', 'A', 'H', 'O', 'AUTO']) }), req.body)
  const s = await one('SELECT user_id FROM cf_staff WHERE id = $1', [b.staffId])
  if (!s) throw notFound('Staff member not found')
  // Without a login a blank day already counts as worked, so "worked" needs no mark.
  if (b.status === 'AUTO' || (b.status === 'P' && !s.user_id)) await query('DELETE FROM cf_attendance WHERE staff_id = $1 AND date = $2', [b.staffId, b.date])
  else {
    await query(
      `INSERT INTO cf_attendance (staff_id, date, status) SELECT id, $2, $3 FROM cf_staff WHERE id = $1 ON CONFLICT (staff_id, date) DO UPDATE SET status = EXCLUDED.status`,
      [b.staffId, b.date, b.status],
    )
  }
  noContent(res)
})
/** The owner's final pay for a person's month (null = use the app's figure again). */
adminCommunityRouter.put('/community/final-pay', async (req, res) => {
  const b = parse(z.object({ staffId: z.string(), month, amountPaise: paise.nullable(), notes: text(200).default('') }), req.body)
  if (!(await one('SELECT 1 FROM cf_staff WHERE id = $1', [b.staffId]))) throw badRequest('Pick the staff member')
  if (b.amountPaise === null) await query('DELETE FROM cf_staff_final_pay WHERE staff_id = $1 AND month = $2', [b.staffId, b.month])
  else {
    await query(
      `INSERT INTO cf_staff_final_pay (staff_id, month, amount_paise, notes) VALUES ($1,$2,$3,$4)
       ON CONFLICT (staff_id, month) DO UPDATE SET amount_paise = EXCLUDED.amount_paise, notes = EXCLUDED.notes, set_at = now()`,
      [b.staffId, b.month, b.amountPaise, b.notes],
    )
  }
  noContent(res)
})
adminCommunityRouter.post('/community/staff-payments', async (req, res) => {
  const b = parse(
    z.object({ staffId: z.string(), month, paidOn: entryDate, amountPaise: paise.refine((v) => v > 0, 'Enter the amount'), kind: z.enum(['ADVANCE', 'SALARY']).default('SALARY'), notes: text(200).default('') }),
    req.body,
  )
  if (!(await one('SELECT 1 FROM cf_staff WHERE id = $1', [b.staffId]))) throw badRequest('Pick the staff member')
  await query('INSERT INTO cf_staff_payments (staff_id, month, paid_on, amount_paise, kind, notes) VALUES ($1,$2,$3,$4,$5,$6)', [b.staffId, b.month, b.paidOn, b.amountPaise, b.kind, b.notes])
  noContent(res)
})
adminCommunityRouter.delete('/community/staff-payments/:id', async (req, res) => {
  await query('DELETE FROM cf_staff_payments WHERE id = $1', [req.params.id])
  noContent(res)
})

// ================================================================ dashboard (owner)

adminCommunityRouter.get('/community/dashboard', async (req, res) => {
  const m = qMonth(req)
  const months = Array.from({ length: 6 }, (_, i) => addMonths(m, i - 5))
  const [items, ingredients, spots, accounts, otherCosts, payments, closes, frozen] = await Promise.all([
    loadItems(),
    loadIngredients(),
    loadSpots(),
    query('SELECT * FROM cf_accounts'),
    setting('otherCosts', { packagingPaise: 50, fuelPaise: 150, miscPaise: 250 }),
    query('SELECT month, sum(amount_paise) AS paid FROM cf_payments WHERE month BETWEEN $1 AND $2 GROUP BY month', [months[0], m]),
    query('SELECT month FROM cf_month_closes WHERE month BETWEEN $1 AND $2', [months[0], m]),
    query('SELECT * FROM cf_bills WHERE month BETWEEN $1 AND $2', [months[0], m]),
  ])
  const closed = new Set(closes.map((c) => c.month))
  const schedule = await loadSchedule(monthStart(months[0]), monthEnd(m))
  const trend = []
  let current: Map<string, any> | null = null
  for (const mm of months) {
    // A closed month shows its frozen bills, the same as Bills & payments (later price or calendar edits don't change it).
    const bills = closed.has(mm)
      ? new Map(frozen.filter((b) => b.month === mm).map((b) => [b.account_id as string, frozenBill(b)]))
      : await liveBills(mm, accounts, spots, items, schedule)
    const kgByItem = new Map<string, number>()
    for (const d of datesBetween(monthStart(mm), monthEnd(mm))) {
      for (const [itemId, v] of dayUse(d, spots, schedule, items).byItem) kgByItem.set(itemId, (kgByItem.get(itemId) ?? 0) + v)
    }
    trend.push({
      month: mm,
      kg: r2([...kgByItem.values()].reduce((n, v) => n + v, 0)),
      byItem: items.map((i) => ({ item: i.short_name, kg: r2(kgByItem.get(i.id) ?? 0) })),
      billedPaise: [...bills.values()].reduce((n, b) => n + b.totalPaise, 0),
      receivedPaise: Number(payments.find((p) => p.month === mm)?.paid ?? 0),
    })
    if (mm === m) current = bills
  }
  const dates = datesBetween(monthStart(m), monthEnd(m))
  const daily = dates.map((d) => ({ date: d, kg: r2([...dayUse(d, spots, schedule, items).byItem.values()].reduce((n, v) => n + v, 0)) }))
  const pay = await payroll(m)
  const monthKg = trend[trend.length - 1].kg
  const labourPerKg = monthKg ? pay.totalPaise / monthKg : 0
  const otherPerKg = Number(otherCosts.packagingPaise) + Number(otherCosts.fuelPaise) + Number(otherCosts.miscPaise)
  const costOf = new Map(ingredients.map((g) => [g.id, g.cost_paise]))
  // Food sales per item this month, from the bills' lines.
  const salesByItem = new Map<string, number>()
  for (const b of current!.values()) for (const l of b.lines) salesByItem.set(l.item, (salesByItem.get(l.item) ?? 0) + l.foodPaise)
  const thisMonth = trend[trend.length - 1]
  const economics = items.map((i) => {
    const kgI = thisMonth.byItem.find((x) => x.item === i.short_name)?.kg ?? 0
    const ingredientPerKg = i.recipe.reduce((n, l) => n + l.qty * (costOf.get(l.ingredient_id) ?? 0), 0) / i.base_kg
    const costPerKg = ingredientPerKg + labourPerKg + otherPerKg
    const sales = salesByItem.get(i.name) ?? 0
    const avgPrice = kgI ? sales / kgI : i.price_paise
    return {
      item: i.short_name, kg: kgI, ingredientPerKgPaise: Math.round(ingredientPerKg), costPerKgPaise: Math.round(costPerKg), avgPricePaise: Math.round(avgPrice),
      salesPaise: sales, profitPaise: Math.round(sales - costPerKg * kgI), marginPct: avgPrice ? Math.round(((avgPrice - costPerKg) / avgPrice) * 1000) / 10 : 0,
    }
  })
  const salesPaise = economics.reduce((n, e) => n + e.salesPaise, 0)
  const ingredientsPaise = Math.round(economics.reduce((n, e) => n + (e.ingredientPerKgPaise + otherPerKg) * e.kg, 0))
  const accountKg = new Map<string, number>()
  for (const b of current!.values()) accountKg.set(b.accountId, b.kg)
  const top = accounts
    .map((a) => ({ name: a.name, kg: accountKg.get(a.id) ?? 0 }))
    .filter((x) => x.kg)
    .sort((a, b) => b.kg - a.kg)
    .slice(0, 8)
  const today = todayIST()
  const soFar = daily.filter((d) => d.date <= today)
  ok(res, {
    month: m,
    trend,
    daily,
    stats: {
      kg: monthKg,
      kgSoFar: r2(soFar.reduce((n, d) => n + d.kg, 0)),
      avgPerDay: dates.length ? r2(monthKg / dates.length) : 0,
      peak: daily.reduce((p, d) => (d.kg > p.kg ? d : p), { date: '', kg: 0 }),
      activeSpots: spots.filter((s) => s.is_active && dates.some((d) => schedule.kg(s.id, d) > 0)).length,
      bills: [...current!.values()].filter((b) => b.totalPaise > 0).length,
      prevKg: trend[trend.length - 2]?.kg ?? 0,
      billedPaise: thisMonth.billedPaise,
      receivedPaise: thisMonth.receivedPaise,
    },
    economics,
    pnl: { salesPaise, ingredientsPaise, payrollPaise: pay.totalPaise, profitPaise: salesPaise - ingredientsPaise - pay.totalPaise },
    labourPerKgPaise: Math.round(labourPerKg),
    otherPerKgPaise: otherPerKg,
    top,
  })
})

// ================================================================ import from the Google Sheet (owner)

const ITEM_CODE = (name: string) => {
  const n = name.toLowerCase()
  if (/^veg/.test(n)) return 'VEG'
  if (/2\s*x/.test(n)) return 'EXTRA2'
  if (n.includes('extra')) return 'EXTRA'
  if (n.includes('basic')) return 'BASIC'
  return 'CLASSIC'
}
const packetSizesOf = (text: string) => [...text.matchAll(/(\d+(?:\.\d+)?)\s*kg/gi)].map((m) => Number(m[1])).filter((n) => n > 0 && n <= 50)

adminCommunityRouter.post('/community/import', async (req, res) => {
  const b = parse(
    z.object({
      month,
      rows: z.array(z.object({
        name: text(100).min(1), billTo: text(100).default(''), area: text(100).default(''), phone: text(20).default(''), item: text(60).default(''), route: text(60).default(''),
        packing: text(200).default(''), pricePaise: paise.default(0), mapUrl: text(500).default('').transform((v) => (isWebLink(v) ? v : '')), notes: text(500).default(''), days: z.array(z.number().min(0).max(5000).nullable()).max(31),
      })).max(1000).default([]),
      staff: z.array(z.object({
        name: text(80).min(1), role: text(80).default(''), salaryPaise: paise.default(0), days: z.array(z.enum(['P', 'A', 'H', ''])).max(31).default([]),
      })).max(200).default([]),
      balances: z.array(z.object({ name: text(100).min(1), amountPaise: signedPaise })).max(1000).default([]),
      payments: z.array(z.object({ name: text(100).min(1), paidOn: date, amountPaise: signedPaise.refine((v) => v !== 0), method: text(30).default('UPI'), reference: text(100).default(''), notes: text(300).default('') })).max(5000).default([]),
    }),
    req.body,
  )
  await assertMonthOpen(monthStart(b.month))
  const dim = daysInMonth(b.month)
  const items = await loadItems()
  const itemByCode = new Map(items.map((i) => [i.code, i]))
  const summary = { staff: 0, absences: 0, spotsAdded: 0, spotsUpdated: 0, schedules: 0, dayChanges: 0, routes: 0, balances: 0, payments: 0, skippedPayments: 0, unknown: [] as string[], otherBill: [] as string[] }
  await tx(async (db) => {
    const routeId = async (name: string) => {
      if (!name) return null
      const r = await one('SELECT id FROM cf_routes WHERE lower(name) = lower($1)', [name], db)
      if (r) return r.id
      summary.routes++
      return (await one(`INSERT INTO cf_routes (name, sort) VALUES ($1, COALESCE((SELECT max(sort) + 1 FROM cf_routes), 0)) RETURNING id`, [name], db))!.id
    }
    const orderIn = new Map<string, number>()
    for (const row of b.rows) {
      const item = itemByCode.get(ITEM_CODE(row.item)) ?? items[0]
      const rid = await routeId(row.route)
      const order = (orderIn.get(rid ?? '') ?? 0) + 1
      orderIn.set(rid ?? '', order)
      let spot = await one('SELECT * FROM cf_spots WHERE lower(name) = lower($1)', [row.name], db)
      const sizes = packetSizesOf(row.packing)
      if (!spot) {
        let account = await one('SELECT id FROM cf_accounts WHERE lower(name) = lower($1)', [row.billTo || row.name], db)
        account ??= await one(`INSERT INTO cf_accounts (name, phone, opening_month) VALUES ($1,$2,$3) RETURNING id`, [row.billTo || row.name, row.phone, b.month], db)
        spot = await one(
          `INSERT INTO cf_spots (account_id, name, area, phone, map_url, route_id, drop_order, item_id, price_paise, packet_sizes, packing_note, notes)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
          [account!.id, row.name, row.area, row.phone, row.mapUrl, rid, order, item.id, row.pricePaise, sizes, row.packing, row.notes],
          db,
        )
        summary.spotsAdded++
      } else {
        // Never moved here: payments and balances have to move with it, which Merge does.
        const bill = await one('SELECT name FROM cf_accounts WHERE id = $1', [spot.account_id], db)
        if (row.billTo && bill!.name.toLowerCase() !== row.billTo.toLowerCase()) summary.otherBill.push(`${row.name} (sheet: ${row.billTo}, app: ${bill!.name})`)
        await query(
          `UPDATE cf_spots SET area = $2, phone = COALESCE(NULLIF($3, ''), phone), map_url = COALESCE(NULLIF($4, ''), map_url), route_id = $5, drop_order = $6,
             item_id = $7, price_paise = $8, packet_sizes = $9, packing_note = $10, notes = COALESCE(NULLIF($11, ''), notes) WHERE id = $1`,
          [spot.id, row.area, row.phone, row.mapUrl, rid, order, item.id, row.pricePaise, sizes, row.packing, row.notes],
          db,
        )
        summary.spotsUpdated++
      }
      const values = Array.from({ length: dim }, (_, i) => r2(row.days[i] ?? 0))
      const hasRules = await one('SELECT 1 FROM cf_patterns WHERE spot_id = $1 LIMIT 1', [spot!.id], db)
      if (!hasRules) {
        const rules = inferRules(b.month, values)
        for (const r of rules) {
          await query(
            `INSERT INTO cf_patterns (spot_id, start_date, kind, days, every_n, anchor_date, kg) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
            [spot!.id, r.start_date, r.kind, r.days, r.every_n, r.anchor_date, r.kg],
            db,
          )
        }
        if (rules.length) {
          summary.schedules++
          await query('INSERT INTO cf_changes (spot_id, date_from, summary, by_name) VALUES ($1,$2,$3,$4)', [
            spot!.id, monthStart(b.month), `From the sheet: ${rules.map(describeRule).join(' + ')}`, who(req),
          ], db)
        }
      }
      // Match the month exactly: overrides wherever the sheet differs from the schedule.
      await query('DELETE FROM cf_overrides WHERE spot_id = $1 AND date BETWEEN $2 AND $3', [spot!.id, monthStart(b.month), monthEnd(b.month)], db)
      const rules = (await query('SELECT * FROM cf_patterns WHERE spot_id = $1', [spot!.id], db)).map((r) => ({
        ...r, kg: Number(r.kg), days: (r.days ?? []).map(Number), every_n: Number(r.every_n),
      })) as Rule[]
      for (const [i, d] of datesBetween(monthStart(b.month), monthEnd(b.month)).entries()) {
        if (scheduledKg(rules, d) !== values[i]) {
          await query('INSERT INTO cf_overrides (spot_id, date, kg) VALUES ($1,$2,$3)', [spot!.id, d, values[i]], db)
          summary.dayChanges++
        }
      }
    }
    const accountOf = async (name: string) =>
      (await one('SELECT id FROM cf_accounts WHERE lower(name) = lower($1)', [name], db))?.id ??
      (await one('SELECT account_id AS id FROM cf_spots WHERE lower(name) = lower($1)', [name], db))?.id
    // Two rows of the sheet can belong to one bill (its spots), so their balances add up.
    const opening = new Map<string, number>()
    for (const bal of b.balances) {
      const id = await accountOf(bal.name)
      if (!id) { summary.unknown.push(bal.name); continue }
      opening.set(id, (opening.get(id) ?? 0) + bal.amountPaise)
      summary.balances++
    }
    for (const [id, amountPaise] of opening) {
      await query('UPDATE cf_accounts SET opening_month = $2, opening_balance_paise = $3 WHERE id = $1', [id, b.month, amountPaise], db)
    }
    for (const p of b.payments) {
      const id = await accountOf(p.name)
      if (!id) { summary.unknown.push(p.name); continue }
      const dup = await one('SELECT 1 FROM cf_payments WHERE account_id = $1 AND month = $2 AND paid_on = $3 AND amount_paise = $4', [id, b.month, p.paidOn, p.amountPaise], db)
      if (dup) { summary.skippedPayments++; continue }
      await query(
        'INSERT INTO cf_payments (account_id, month, paid_on, amount_paise, method, reference, notes) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [id, b.month, p.paidOn, p.amountPaise, p.method || 'UPI', p.reference, p.notes],
        db,
      )
      summary.payments++
    }
    // Staff Payroll tab: staff by name, salary and role; absences (A) and half days (H). Blank days count as present,
    // but someone with no marks at all this month is treated as not working (left before the month).
    const days = datesBetween(monthStart(b.month), monthEnd(b.month))
    for (const st of b.staff) {
      const worked = st.days.some((d) => d !== '')
      let row = await one('SELECT id FROM cf_staff WHERE lower(name) = lower($1)', [st.name], db)
      if (row) await query('UPDATE cf_staff SET role = COALESCE(NULLIF($2, \'\'), role), salary_paise = $3 WHERE id = $1', [row.id, st.role, st.salaryPaise], db)
      else {
        row = await one(
          `INSERT INTO cf_staff (name, role, salary_paise, joined_on, left_on, sort) VALUES ($1,$2,$3,$4,$5, COALESCE((SELECT max(sort) + 1 FROM cf_staff), 0)) RETURNING id`,
          [st.name, st.role, st.salaryPaise, monthStart(b.month), worked ? null : addDays(monthStart(b.month), -1)],
          db,
        )
      }
      summary.staff++
      for (const [i, d] of days.entries()) {
        const mark = st.days[i] ?? ''
        if (mark === 'A' || mark === 'H') {
          await query(`INSERT INTO cf_attendance (staff_id, date, status) VALUES ($1,$2,$3) ON CONFLICT (staff_id, date) DO UPDATE SET status = EXCLUDED.status`, [row!.id, d, mark], db)
          summary.absences++
        } else if (mark === 'P') await query('DELETE FROM cf_attendance WHERE staff_id = $1 AND date = $2', [row!.id, d], db)
      }
    }
  })
  summary.unknown = [...new Set(summary.unknown)]
  ok(res, summary)
})

// Small helper for the calendar's quick-change box: the next days a spot is due.
adminCommunityRouter.get('/community/spots/:id/next', async (req, res) => {
  const from = todayIST()
  const schedule = await loadSchedule(from, addDays(from, 13))
  ok(res, datesBetween(from, addDays(from, 13)).map((d) => ({ date: d, kg: schedule.kg(req.params.id, d) })))
})
