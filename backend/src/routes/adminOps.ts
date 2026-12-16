import { Router, type Response } from 'express'
import { z } from 'zod'
import { one, query } from '../db.js'
import { addDays, deliversOn, isValidDate, todayIST, weekdayOf } from '../dates.js'
import { notFound, ok, parse } from '../http.js'
import { notify } from '../notify.js'
import { latestAddresses, planDishes, subscriptionDeliveriesOn } from '../schedule.js'
import { orders, pet, subscription } from '../serializers.js'
import { countsAsSaleSql, customerPhoneSql, readyToCookSql } from '../sqlBits.js'
import { resumeDuePauses } from '../subscriptions.js'
import { checkCfRunnerShopStop, photosOn, requirePhoto } from './adminPhotos.js'
import { noteDrop } from './adminRunners.js'
import { ingredientGrams, PART_LABELS, readSizing, type RecipePart, type Sizing } from '../sizing.js'
import { addonGrams, addonsText, type ResolvedAddon } from '../addons.js'
import { renderDeliveryPdf, renderKitchenPdf } from '../sheetsPdf.js'

/**
 * Day-to-day running of the business: kitchen sheet, delivery run, payment tracker, subscription
 * calendar, sales, customer view and CSV export. Mounted inside adminRouter (admin sign-in required).
 */
export const adminOpsRouter = Router()

const dateOr = (v: unknown, fallback: string) => (typeof v === 'string' && isValidDate(v) ? v : fallback)
/** SQL for the India calendar day of a timestamp column. */
const istDay = (col: string) => `(${col} AT TIME ZONE 'Asia/Kolkata')::date`

/** What a subscription delivery holds; for a sized dish also the grams, so it's packed right. */
const planLine = (s: any) =>
  s.portion
    ? `${s.meal_plan_name} · ${(s.portion.daysPerDelivery ?? 1) > 1 ? `${s.portion.daysPerDelivery} days × ` : ''}${s.portion.mealsPerDay} × ${Math.round(s.portion.mealGrams)} g`
    : s.meal_plan_name

const customerOf = (r: any) => ({ id: r.user_id, name: r.user_name, email: r.user_email, phone: r.user_phone })

// ---- 1. Kitchen sheet: what to cook for one delivery date ----

adminOpsRouter.get('/kitchen', async (req, res) => {
  ok(res, await kitchenSheet(dateOr(req.query.date, addDays(todayIST(), 1))))
})

/** The kitchen sheet as an A4 PDF, to share on WhatsApp or save. */
adminOpsRouter.get('/kitchen.pdf', async (req, res) => {
  const k = await kitchenSheet(dateOr(req.query.date, addDays(todayIST(), 1)))
  sendPdf(res, await renderKitchenPdf(k), `kitchen-sheet-${k.date}.pdf`)
})

function sendPdf(res: Response, pdf: Buffer, name: string) {
  res.setHeader('Content-Type', 'application/pdf')
  res.setHeader('Content-Disposition', `inline; filename="${name}"`)
  res.setHeader('Cache-Control', 'no-store')
  res.send(pdf)
}

/** Everything to cook and pack for one delivery date. */
export async function kitchenSheet(date: string) {
  await resumeDuePauses()
  const [dishes, orderRows, subs] = await Promise.all([
    query(
      // Sized dishes (trial days) are listed per size, since each size is cooked to its own weight, and
      // dishes with add-ons per add-on choice ("Chicken Bowl · Extra chicken").
      `SELECT CASE WHEN oi.portion IS NULL AND oi.addons IS NULL THEN COALESCE(p.name, oi.name) ELSE oi.name END AS name,
              SUM(oi.quantity)::int AS quantity, COUNT(DISTINCT o.id)::int AS orders, MAX(p.daily_capacity) AS daily_capacity
         FROM order_items oi JOIN orders o ON o.id = oi.order_id LEFT JOIN products p ON p.id = oi.product_id
        WHERE o.delivery_date = $1 AND ${readyToCookSql('o')}
        GROUP BY COALESCE(oi.product_id, oi.name), 1
        ORDER BY quantity DESC, name`,
      [date],
    ),
    orders(`WHERE o.delivery_date = $1 AND o.kind = 'FOOD' AND ${readyToCookSql('o')}`, [date]),
    subscriptionDeliveriesOn(date),
  ])
  const dishesByPlan = await planDishes([...new Set(subs.map((s) => s.meal_plan_id))])
  const plans = new Map<string, { name: string; deliveries: number; dishes: string[] }>()
  for (const s of subs) {
    // Daily subscriptions to a sized dish are grouped by dish, size and style.
    const key = s.meal_plan_id ?? `dish:${s.plan_name}`
    const dishes = s.meal_plan_id ? (dishesByPlan.get(s.meal_plan_id) ?? []) : s.portion ? [s.portion.label] : []
    const p = plans.get(key) ?? { name: s.meal_plan_name, deliveries: 0, dishes }
    p.deliveries++
    plans.set(key, p)
  }
  const [cooking, extras] = await Promise.all([sizedCooking(date, subs), addonPrep(date, subs)])
  // Pets with allergies among the customers we cook for, so the kitchen can double-check.
  const customerIds = [...new Set([...orderRows.map((o) => o.customer.id), ...subs.map((s) => s.user_id)])]
  const allergyRows = customerIds.length
    ? await query(
        `SELECT p.*, u.name AS owner FROM pets p JOIN users u ON u.id = p.user_id
          WHERE p.user_id = ANY($1) AND cardinality(p.allergies) > 0 ORDER BY u.name, p.name`,
        [customerIds],
      )
    : []
  return {
    date,
    weekday: weekdayOf(date),
    dishes: dishes.map((d) => ({ name: d.name, quantity: d.quantity, orders: d.orders, dailyCapacity: d.daily_capacity })),
    plans: [...plans.values()].sort((a, b) => b.deliveries - a.deliveries),
    /** Dishes priced by dog weight: meals per size and raw ingredients to weigh out. */
    sized: cooking.portions,
    ingredients: cooking.ingredients,
    /** The same raw ingredients split into the gravy recipe (with its water) and the rice recipe. */
    ingredientParts: cooking.ingredientParts,
    /** Per order / subscription delivery: the dog's size and grams of each ingredient to weigh. */
    batches: cooking.batches,
    /** Add-ons customers picked (extra chicken...): how many and the grams of each ingredient to add. */
    addons: extras.addons,
    addonIngredients: extras.ingredients,
    totals: { orders: orderRows.length, portions: dishes.reduce((n, d) => n + d.quantity, 0), subscriptionDeliveries: subs.length },
    packing: [
      ...orderRows.map((o) => ({
        kind: 'order',
        id: o.id,
        customer: o.customer.name,
        pincode: o.address?.pin ?? '',
        items: o.items.map((i: any) => `${i.quantity} × ${(i.dish ?? i.product).name}`),
        note: o.adminNote ?? '',
      })),
      ...subs.map((s) => ({
        kind: 'subscription',
        id: s.id,
        customer: s.user_name,
        pincode: '',
        items: [planLine(s)],
        note: '',
      })),
    ],
    allergies: allergyRows.map((p) => ({ owner: p.owner, pet: p.name, allergies: p.allergies as string[] })),
  }
}

/** Groups recipe lines into the gravy recipe and the rice recipe (empty parts left out). */
function recipeParts<T extends { part: RecipePart }>(lines: T[]) {
  return (['GRAVY', 'RICE'] as RecipePart[])
    .map((part) => ({ part, label: PART_LABELS[part], lines: lines.filter((l) => l.part === part) }))
    .filter((g) => g.lines.length > 0)
}

/**
 * For dishes priced by dog weight: how many meals of each size and style to cook (trial orders plus
 * daily subscriptions), and the raw ingredients that takes, from each dish's recipe percentages.
 */
export async function sizedCooking(date: string, subs: any[]) {
  const trialLines = await query(
    `SELECT oi.product_id, oi.quantity, oi.portion, o.id AS order_id, o.user_id, u.name AS customer, o.address->>'pin' AS pin
       FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN users u ON u.id = o.user_id
      WHERE o.delivery_date = $1 AND ${readyToCookSql('o')} AND oi.portion IS NOT NULL
      ORDER BY u.name`,
    [date],
  )
  const servings = [
    ...trialLines.map((l) => ({
      kind: 'order' as const, id: l.order_id as string, userId: l.user_id as string, customer: l.customer as string,
      productId: l.product_id as string | null, portion: l.portion, days: l.quantity, trial: true,
    })),
    ...subs.filter((s) => s.product_id && s.portion).map((s) => ({
      kind: 'subscription' as const, id: s.id as string, userId: s.user_id as string, customer: s.user_name as string,
      productId: s.product_id as string, portion: s.portion, days: s.portion.daysPerDelivery ?? 1, trial: false,
    })),
  ]
  if (servings.length === 0) return { portions: [], ingredients: [], ingredientParts: [], batches: [] }
  // The customer's dogs that fit each size, so staff can label the bag ("Bruno, 18 kg").
  const pets = await query('SELECT user_id, name, weight_kg FROM pets WHERE user_id = ANY($1) ORDER BY created_at', [
    [...new Set(servings.map((x) => x.userId))],
  ])
  const batches: any[] = []
  const products = await query('SELECT id, name, sizing FROM products WHERE id = ANY($1)', [[...new Set(servings.map((x) => x.productId).filter(Boolean))]])
  const byId = new Map(products.map((p) => [p.id, p]))
  const portions = new Map<string, { dish: string; size: string; style: string; addons: string; mealGrams: number; meals: number; totalGrams: number }>()
  const ingredients = new Map<string, { name: string; grams: number; part: RecipePart; unit: 'g' | 'ml'; water?: true; derived?: true; makes?: true; stockName?: string }>()
  for (const sv of servings) {
    const p = sv.productId ? byId.get(sv.productId) : undefined
    const meals = (sv.portion.mealsPerDay ?? 1) * sv.days
    const extras: ResolvedAddon[] = sv.portion.addons ?? []
    const key = `${p?.name}|${sv.portion.sizeId}|${sv.portion.style}|${extras.map((a) => a.id).sort()}`
    const row = portions.get(key) ?? {
      dish: p?.name ?? 'Removed dish',
      size: `${sv.portion.sizeName} (up to ${sv.portion.maxWeightKg} kg)`,
      style: sv.portion.styleLabel,
      addons: addonsText(extras),
      mealGrams: Math.round(sv.portion.mealGrams),
      meals: 0,
      totalGrams: 0,
    }
    row.meals += meals
    row.totalGrams += sv.portion.mealGrams * meals
    portions.set(key, row)
    const sizing: Sizing | null = p ? readSizing(p.sizing) : null
    const own = sizing ? ingredientGrams(sizing, sv.portion, meals) : []
    for (const ing of own) {
      const key = `${ing.part}|${ing.ingredient}`
      const row = ingredients.get(key) ?? { name: ing.ingredient, grams: 0, part: ing.part, unit: ing.unit, ...(ing.water ? { water: true as const } : {}), ...(ing.derived ? { derived: true as const } : {}), ...(ing.makes ? { makes: true as const } : {}), ...(ing.stockName ? { stockName: ing.stockName } : {}) }
      row.grams += ing.grams
      ingredients.set(key, row)
    }
    // One recipe card per order or subscription delivery: what to weigh out for this bag.
    const lower = sizing ? Math.max(0, ...sizing.sizes.filter((z) => z.maxWeightKg < sv.portion.maxWeightKg).map((z) => z.maxWeightKg)) : 0
    const dogs = pets
      .filter((d) => d.user_id === sv.userId && Number(d.weight_kg) <= sv.portion.maxWeightKg && Number(d.weight_kg) > lower)
      .map((d) => `${d.name} (${Number(d.weight_kg)} kg)`)
    batches.push({
      kind: sv.kind,
      id: sv.id,
      customer: sv.customer,
      dogs,
      dish: p?.name ?? 'Removed dish',
      trial: sv.trial,
      size: `${sv.portion.sizeName} (up to ${sv.portion.maxWeightKg} kg)`,
      style: sv.portion.styleLabel,
      meals,
      mealGrams: Math.round(sv.portion.mealGrams),
      ingredients: own.map((i) => ({ name: i.ingredient, part: i.part, unit: i.unit, ...(i.makes ? { makes: true } : {}), perMeal: Math.round((i.grams / meals) * 10) / 10, total: Math.round(i.grams) })),
      /** The same lines as two recipes cooked apart: gravy (with its water), then rice. */
      parts: recipeParts(own.map((i) => ({ name: i.ingredient, part: i.part, unit: i.unit, ...(i.makes ? { makes: true } : {}), perMeal: Math.round((i.grams / meals) * 10) / 10, total: Math.round(i.grams) }))),
      hasRecipe: own.length > 0,
      /** Add-ons for this bag, with the grams to add on top of the recipe. */
      addons: extras.map((a) => ({ name: a.name, ingredient: a.ingredient, perMeal: a.grams ?? null, total: a.grams ? Math.round(a.grams * meals) : null })),
    })
  }
  return {
    portions: [...portions.values()]
      .map((r) => ({ ...r, totalGrams: Math.round(r.totalGrams) }))
      .sort((a, b) => a.dish.localeCompare(b.dish) || a.mealGrams - b.mealGrams),
    ingredients: [...ingredients.values()].map((i) => ({ ...i, grams: Math.round(i.grams) })),
    ingredientParts: recipeParts([...ingredients.values()].map((i) => ({ ...i, grams: Math.round(i.grams) }))),
    batches: batches.sort((a, b) => a.dish.localeCompare(b.dish) || a.mealGrams - b.mealGrams || a.customer.localeCompare(b.customer)),
  }
}

/**
 * Add-ons picked on the day's orders and sized-dish deliveries: how many portions (or meals) of each,
 * and the grams of each ingredient they add, for the kitchen sheet and the stock count.
 */
export async function addonPrep(date: string, subs: any[]) {
  const lines = await query(
    `SELECT oi.quantity, oi.portion, oi.addons, COALESCE(p.name, oi.name) AS dish
       FROM order_items oi JOIN orders o ON o.id = oi.order_id LEFT JOIN products p ON p.id = oi.product_id
      WHERE o.delivery_date = $1 AND ${readyToCookSql('o')} AND (oi.addons IS NOT NULL OR oi.portion ? 'addons')`,
    [date],
  )
  const servings: { dish: string; addons: ResolvedAddon[]; units: number; perMeal: boolean }[] = [
    ...lines.map((l) =>
      l.portion
        ? { dish: l.dish, addons: l.portion.addons ?? [], units: (l.portion.mealsPerDay ?? 1) * l.quantity, perMeal: true }
        : { dish: l.dish, addons: l.addons ?? [], units: l.quantity, perMeal: false },
    ),
    ...subs
      .filter((s) => s.product_id && s.portion?.addons?.length)
      .map((s) => ({ dish: String(s.plan_name ?? s.meal_plan_name).split(' · ')[0], addons: s.portion.addons, units: (s.portion.mealsPerDay ?? 1) * (s.portion.daysPerDelivery ?? 1), perMeal: true })),
  ]
  const byAddon = new Map<string, { name: string; dish: string; count: number; perMeal: boolean; ingredient: string | null; grams: number }>()
  const ingredients = new Map<string, number>()
  for (const sv of servings) {
    for (const a of sv.addons) {
      const key = `${sv.dish}|${a.id}|${sv.perMeal}`
      const row = byAddon.get(key) ?? { name: a.name, dish: sv.dish, count: 0, perMeal: sv.perMeal, ingredient: a.grams ? a.ingredient || a.name : null, grams: 0 }
      row.count += sv.units
      row.grams += (a.grams ?? 0) * sv.units
      byAddon.set(key, row)
    }
    for (const g of addonGrams(sv.addons, sv.units)) ingredients.set(g.ingredient, (ingredients.get(g.ingredient) ?? 0) + g.grams)
  }
  return {
    addons: [...byAddon.values()].map((r) => ({ ...r, grams: Math.round(r.grams) })).sort((a, b) => a.dish.localeCompare(b.dish) || a.name.localeCompare(b.name)),
    ingredients: [...ingredients.entries()].map(([name, grams]) => ({ name, grams: Math.round(grams) })),
  }
}

// ---- 2. Delivery run: today's stops grouped by zone ----

adminOpsRouter.get('/deliveries', async (req, res) => {
  ok(res, await deliveryRun(dateOr(req.query.date, todayIST())))
})

/** The delivery run as an A4 PDF, to share with the rider on WhatsApp or save. */
adminOpsRouter.get('/deliveries.pdf', async (req, res) => {
  const d = await deliveryRun(dateOr(req.query.date, todayIST()))
  sendPdf(res, await renderDeliveryPdf(d), `delivery-run-${d.date}.pdf`)
})

/** One day's stops grouped by zone, with what each customer still owes. */
export async function deliveryRun(date: string) {
  await resumeDuePauses()
  const [orderRows, subs, zones, marks] = await Promise.all([
    orders(`WHERE o.delivery_date = $1 AND o.kind = 'FOOD' AND ${readyToCookSql('o')}`, [date]),
    subscriptionDeliveriesOn(date),
    query('SELECT pincode, area_name, zone FROM serviceable_pincodes'),
    query('SELECT subscription_id, status FROM subscription_deliveries WHERE delivery_date = $1', [date]),
  ])
  const addresses = await latestAddresses([...new Set(subs.map((s) => s.user_id))])
  const byPin = new Map(zones.map((z) => [z.pincode, z]))
  const stops = [
    ...orderRows.map((o) => ({
      kind: 'order' as const,
      id: o.id,
      customer: o.customer,
      address: o.address,
      items: o.items.map((i: any) => ({ name: (i.dish ?? i.product).name, quantity: i.quantity })),
      status: o.status,
      totalAmount: o.settlement.totalAmount,
      paidAmount: o.settlement.paidAmount,
      amountDue: Math.max(0, o.settlement.totalAmount - o.settlement.paidAmount),
      paymentMethod: o.settlement.method,
      note: o.adminNote ?? '',
    })),
    ...subs.map((s) => {
      const paid = s.paid_amount ?? 0
      return {
        kind: 'subscription' as const,
        id: s.id,
        customer: customerOf(s),
        address: addresses.get(s.user_id) ?? null,
        items: [{ name: planLine(s), quantity: 1 }],
        status: marks.find((m) => m.subscription_id === s.id)?.status ?? 'SCHEDULED',
        totalAmount: s.price,
        paidAmount: paid,
        amountDue: Math.max(0, s.price - paid),
        paymentMethod: s.payment_method,
        note: '',
      }
    }),
  ].map((stop) => {
    const pin = String(stop.address?.pin ?? '')
    const area = byPin.get(pin)
    return { ...stop, pincode: pin, area: area?.area_name ?? '', zone: area?.zone ?? 'Other areas' }
  })
  const photos = await photosOn(date, orderRows.map((o) => o.id))
  for (const s of stops) Object.assign(s, { photo: photos.get(`${s.kind}|${s.id}`) ?? null })
  stops.sort((a, b) => a.zone.localeCompare(b.zone) || a.pincode.localeCompare(b.pincode) || a.customer.name.localeCompare(b.customer.name))
  const groups: { zone: string; stops: typeof stops }[] = []
  for (const s of stops) {
    const g = groups.find((x) => x.zone === s.zone)
    if (g) g.stops.push(s)
    else groups.push({ zone: s.zone, stops: [s] })
  }
  const done = stops.filter((s) => s.status === 'DELIVERED').length
  return { date, groups, totals: { stops: stops.length, delivered: done, toCollect: stops.reduce((n, s) => n + s.amountDue, 0) } }
}

/** Marks a subscription's delivery on a date as on the way, delivered or missed (null clears the mark). */
adminOpsRouter.put('/subscription-deliveries/:id/:date', async (req, res) => {
  const body = parse(z.object({ status: z.enum(['IN_DELIVERY', 'DELIVERED', 'MISSED']).nullable() }), req.body)
  const date = req.params.date
  if (!isValidDate(date)) throw notFound('Use a date like 2026-12-01')
  const sub = await one('SELECT id, user_id FROM subscriptions WHERE id = $1', [req.params.id])
  if (!sub) throw notFound('Subscription not found')
  const before = await one('SELECT status FROM subscription_deliveries WHERE subscription_id = $1 AND delivery_date = $2', [sub.id, date])
  await checkCfRunnerShopStop(req, 'subscription', sub.id, date)
  if (body.status === 'DELIVERED' && before?.status !== 'DELIVERED') await requirePhoto(req, 'subscription', sub.id, date)
  if (body.status === null) {
    await query('DELETE FROM subscription_deliveries WHERE subscription_id = $1 AND delivery_date = $2', [sub.id, date])
  } else {
    await query(
      `INSERT INTO subscription_deliveries (subscription_id, delivery_date, status) VALUES ($1, $2, $3)
       ON CONFLICT (subscription_id, delivery_date) DO UPDATE SET status = EXCLUDED.status, updated_at = now()`,
      [sub.id, date, body.status],
    )
    if (before?.status !== body.status && body.status !== 'MISSED') {
      const [title, text] =
        body.status === 'IN_DELIVERY'
          ? ['On the way', "Today's meal from your subscription is out for delivery."]
          : ['Delivered', "Today's meal from your subscription was delivered. Enjoy!"]
      await notify(sub.user_id, `SUBSCRIPTION_${body.status}`, title, text)
    }
    if (before?.status !== 'DELIVERED' && body.status === 'DELIVERED' && date === todayIST()) {
      const u = await one('SELECT name FROM users WHERE id = $1', [sub.user_id])
      await noteDrop(req.user!, u?.name ?? 'Customer')
    }
  }
  ok(res, { subscriptionId: sub.id, date, status: body.status ?? 'SCHEDULED' })
})

// ---- 4. Payment tracker ----

adminOpsRouter.get('/payments', async (req, res) => {
  const today = todayIST()
  const to = dateOr(req.query.to, today)
  const from = dateOr(req.query.from, addDays(to, -6))
  const [byMethod, byDay, recent, pendingOrders, pendingSubs] = await Promise.all([
    query(
      `SELECT COALESCE(method, 'UNKNOWN') AS method, SUM(amount)::bigint AS amount FROM payments
        WHERE ${istDay('received_at')} BETWEEN $1 AND $2 GROUP BY 1 ORDER BY 2 DESC`,
      [from, to],
    ),
    query(
      `SELECT ${istDay('received_at')} AS day, SUM(amount)::bigint AS amount FROM payments
        WHERE ${istDay('received_at')} BETWEEN $1 AND $2 GROUP BY 1 ORDER BY 1`,
      [from, to],
    ),
    query(
      `SELECT pay.*, u.name AS customer, r.name AS recorded_by_name,
              o.delivery_date, COALESCE(s.plan_name, m.name) AS plan_name
         FROM payments pay
         LEFT JOIN orders o ON o.id = pay.order_id
         LEFT JOIN subscriptions s ON s.id = pay.subscription_id
         LEFT JOIN meal_plans m ON m.id = s.meal_plan_id
         LEFT JOIN users u ON u.id = COALESCE(o.user_id, s.user_id)
         LEFT JOIN users r ON r.id = pay.recorded_by
        WHERE ${istDay('pay.received_at')} BETWEEN $1 AND $2
        ORDER BY pay.received_at DESC LIMIT 100`,
      [from, to],
    ),
    query(
      `SELECT o.id, o.kind, o.community_meals, o.delivery_date, o.status, o.total_amount, o.paid_amount, o.user_id, u.name AS user_name, u.email AS user_email,
              COALESCE(NULLIF(u.phone, ''), o.address->>'phone') AS user_phone
         FROM orders o JOIN users u ON u.id = o.user_id
        WHERE o.status <> 'CANCELLED' AND o.paid_amount < o.total_amount
        ORDER BY o.delivery_date, u.name LIMIT 300`,
    ),
    query(
      `SELECT s.id, s.start_date, s.end_date, s.status, s.price, s.paid_amount, s.user_id, COALESCE(s.plan_name, m.name) AS plan_name,
              u.name AS user_name, u.email AS user_email,
              COALESCE(NULLIF(u.phone, ''), (SELECT a.phone FROM addresses a WHERE a.user_id = s.user_id ORDER BY a.updated_at DESC LIMIT 1)) AS user_phone
         FROM subscriptions s JOIN users u ON u.id = s.user_id LEFT JOIN meal_plans m ON m.id = s.meal_plan_id
        WHERE s.status IN ('PENDING', 'ACTIVE', 'PAUSED') AND s.paid_amount < s.price
        ORDER BY s.start_date LIMIT 300`,
    ),
  ])
  const pending = [
    ...pendingOrders.map((o) => ({
      kind: 'order' as const,
      id: o.id,
      customer: customerOf(o),
      label: o.kind === 'SPONSORSHIP' ? `${o.community_meals} streetie meals sponsored` : `Order for ${o.delivery_date}`,
      sponsorship: o.kind === 'SPONSORSHIP',
      date: o.delivery_date,
      status: o.status,
      totalAmount: o.total_amount,
      paidAmount: o.paid_amount,
      due: o.total_amount - o.paid_amount,
      // Delivered, or its delivery day has passed (a sponsorship: placed before today): the money should already be in.
      overdue: o.status === 'DELIVERED' || o.delivery_date < today,
    })),
    ...pendingSubs.map((s) => ({
      kind: 'subscription' as const,
      id: s.id,
      customer: customerOf(s),
      label: `${s.plan_name} subscription`,
      date: s.start_date,
      status: s.status,
      totalAmount: s.price,
      paidAmount: s.paid_amount,
      due: s.price - s.paid_amount,
      overdue: s.start_date < today,
    })),
  ].sort((a, b) => Number(b.overdue) - Number(a.overdue) || a.date.localeCompare(b.date))
  const days: { date: string; amount: number }[] = []
  for (let d = from; d <= to && days.length < 92; d = addDays(d, 1)) {
    days.push({ date: d, amount: byDay.find((r) => r.day === d)?.amount ?? 0 })
  }
  ok(res, {
    from,
    to,
    collected: { total: byMethod.reduce((n, r) => n + r.amount, 0), byMethod: byMethod.map((r) => ({ method: r.method, amount: r.amount })) },
    byDay: days,
    pending,
    pendingTotal: pending.reduce((n, p) => n + p.due, 0),
    overdueTotal: pending.filter((p) => p.overdue).reduce((n, p) => n + p.due, 0),
    recent: recent.map((p) => ({
      id: p.id,
      amount: p.amount,
      method: p.method,
      receivedAt: p.received_at,
      customer: p.customer,
      for: p.order_id ? `Order for ${p.delivery_date}` : `${p.plan_name} subscription`,
      recordedBy: p.recorded_by_name,
    })),
  })
})

/** Sends the customer an in-app reminder about what they owe for an order or subscription. */
adminOpsRouter.post('/payments/remind', async (req, res) => {
  const body = parse(z.object({ kind: z.enum(['order', 'subscription']), id: z.string().min(1) }), req.body)
  const row =
    body.kind === 'order'
      ? await one('SELECT user_id, total_amount - paid_amount AS due, delivery_date AS d, kind, community_meals FROM orders WHERE id = $1', [body.id])
      : await one('SELECT user_id, price - paid_amount AS due, start_date AS d FROM subscriptions WHERE id = $1', [body.id])
  if (!row) throw notFound('Not found')
  if (row.due <= 0) return ok(res, { sent: false, reason: 'Nothing is due.' })
  const amount = `₹${(row.due / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
  const what =
    body.kind !== 'order' ? 'your meal plan subscription' : row.kind === 'SPONSORSHIP' ? `the ${row.community_meals} streetie meals you sponsored` : `your order for ${row.d}`
  await notify(row.user_id, 'PAYMENT_REMINDER', 'Payment reminder', `${amount} is still due for ${what}. You can pay by cash or UPI. Thank you!`)
  ok(res, { sent: true })
})

// ---- 5. Subscription calendar ----

adminOpsRouter.get('/subscription-calendar', async (req, res) => {
  await resumeDuePauses()
  const today = todayIST()
  const from = dateOr(req.query.from, today)
  const days = Math.min(42, Math.max(1, Number(req.query.days) || 14))
  const until = addDays(from, days)
  const rows = await query(
    `SELECT s.*, COALESCE(s.plan_name, m.name) AS meal_plan_name, u.name AS user_name, u.email AS user_email, ${customerPhoneSql('u')} AS user_phone
       FROM subscriptions s LEFT JOIN meal_plans m ON m.id = s.meal_plan_id JOIN users u ON u.id = s.user_id
      WHERE s.status IN ('ACTIVE', 'PAUSED') AND s.end_date >= $1 AND s.start_date < $2 ORDER BY u.name`,
    [from, until],
  )
  const calendar = []
  for (let d = from; d < until; d = addDays(d, 1)) {
    const entry = { date: d, weekday: weekdayOf(d), deliveries: [] as any[], skipped: [] as any[], paused: [] as any[], starting: [] as any[], ending: [] as any[] }
    for (const s of rows) {
      const who = { subscriptionId: s.id, customer: s.user_name, phone: s.user_phone, plan: s.meal_plan_name }
      if (s.start_date === d) entry.starting.push(who)
      if (s.end_date === d) entry.ending.push({ ...who, isAutoRenew: s.is_auto_renew })
      if (!deliversOn(s.delivery_day, d) || d < s.start_date || d > s.end_date) continue
      if ((s.skipped_dates ?? []).includes(d)) entry.skipped.push(who)
      else if (s.paused_from && s.paused_from <= d && (!s.paused_until || d < s.paused_until)) entry.paused.push(who)
      else entry.deliveries.push(who)
    }
    calendar.push(entry)
  }
  // Plans ending in the next 3 weeks (renewals or follow-ups), and ones that ended lately without a new one.
  const [ending, lapsed] = await Promise.all([
    query(
      `SELECT s.*, COALESCE(s.plan_name, m.name) AS meal_plan_name, u.name AS user_name, u.email AS user_email, ${customerPhoneSql('u')} AS user_phone
         FROM subscriptions s LEFT JOIN meal_plans m ON m.id = s.meal_plan_id JOIN users u ON u.id = s.user_id
        WHERE s.status IN ('ACTIVE', 'PAUSED') AND s.end_date BETWEEN $1 AND $2 ORDER BY s.end_date`,
      [today, addDays(today, 21)],
    ),
    query(
      `SELECT s.*, COALESCE(s.plan_name, m.name) AS meal_plan_name, u.name AS user_name, u.email AS user_email, ${customerPhoneSql('u')} AS user_phone
         FROM subscriptions s LEFT JOIN meal_plans m ON m.id = s.meal_plan_id JOIN users u ON u.id = s.user_id
        WHERE s.status NOT IN ('CANCELLED', 'PENDING') AND s.end_date BETWEEN $1 AND $2
          AND NOT EXISTS (SELECT 1 FROM subscriptions n WHERE n.user_id = s.user_id AND n.id <> s.id AND n.end_date > s.end_date AND n.status <> 'CANCELLED')
        ORDER BY s.end_date DESC`,
      [addDays(today, -30), addDays(today, -1)],
    ),
  ])
  const daysLeft = (d: string) => Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000)
  ok(res, {
    from,
    days,
    calendar,
    ending: ending.map((s) => ({ ...subscription(s), daysLeft: daysLeft(s.end_date) })),
    lapsed: lapsed.map((s) => ({ ...subscription(s), daysAgo: -daysLeft(s.end_date) })),
    counts: {
      active: rows.filter((s) => s.status === 'ACTIVE').length,
      paused: rows.filter((s) => s.status === 'PAUSED').length,
      deliveriesInRange: calendar.reduce((n, c) => n + c.deliveries.length, 0),
    },
  })
})

// ---- 6. Customer view ----

adminOpsRouter.get('/users/:id', async (req, res) => {
  const u = await one(
    `SELECT u.*, r.name AS referred_by_name FROM users u LEFT JOIN users r ON r.id = u.referred_by WHERE u.id = $1`,
    [req.params.id],
  )
  if (!u) throw notFound('Customer not found')
  const [pets, addresses, orderList, subs, referred, credit] = await Promise.all([
    query('SELECT * FROM pets WHERE user_id = $1 ORDER BY created_at', [u.id]),
    query('SELECT * FROM addresses WHERE user_id = $1 ORDER BY updated_at DESC', [u.id]),
    orders('WHERE o.user_id = $1', [u.id], 'LIMIT 100'),
    query(
      `SELECT s.*, COALESCE(s.plan_name, m.name) AS meal_plan_name FROM subscriptions s LEFT JOIN meal_plans m ON m.id = s.meal_plan_id
        WHERE s.user_id = $1 ORDER BY s.created_at DESC`,
      [u.id],
    ),
    query('SELECT id, name, referral_rewarded_at FROM users WHERE referred_by = $1 ORDER BY created_at DESC', [u.id]),
    query('SELECT amount, reason, created_at FROM credit_ledger WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20', [u.id]),
  ])
  const live = orderList.filter((o) => o.status !== 'CANCELLED')
  // Meal sponsorships are listed and count in spent/due, but are not food orders.
  const food = live.filter((o) => o.kind === 'FOOD')
  const dates = food.map((o) => o.deliveryDate as string).sort()
  ok(res, {
    id: u.id,
    name: u.name,
    email: u.email,
    phone: u.phone || addresses[0]?.phone || null,
    role: u.role,
    isActive: u.is_active,
    isLoyalty: u.is_loyalty,
    createdAt: u.created_at,
    adminNote: u.admin_note ?? '',
    referralCode: u.referral_code,
    referredBy: u.referred_by ? { id: u.referred_by, name: u.referred_by_name } : null,
    creditBalance: u.credit_balance ?? 0,
    creditHistory: credit.map((c) => ({ amount: c.amount, reason: c.reason, createdAt: c.created_at })),
    referrals: referred.map((r) => ({ id: r.id, name: r.name, rewarded: !!r.referral_rewarded_at })),
    pets: pets.map(pet),
    allergies: [...new Set(pets.flatMap((p) => p.allergies ?? []))],
    addresses: addresses.map((a) => ({ id: a.id, type: a.type, fullName: a.full_name, phone: a.phone, line1: a.line1, line2: a.line2, city: a.city, pin: a.pin })),
    orders: orderList,
    subscriptions: subs.map(subscription),
    stats: {
      orders: food.length,
      sponsorships: live.length - food.length,
      // Spent counts what was confirmed or paid for, not new bookings nobody has paid for yet.
      spent: live.filter((o) => o.status !== 'PENDING' || o.settlement.paidAmount > 0 || o.settlement.status === 'SETTLED').reduce((n, o) => n + o.settlement.totalAmount, 0),
      due:
        live.reduce((n, o) => n + Math.max(0, o.settlement.totalAmount - o.settlement.paidAmount), 0) +
        subs.filter((s) => s.status !== 'CANCELLED').reduce((n, s) => n + Math.max(0, s.price - (s.paid_amount ?? 0)), 0),
      firstOrder: dates[0] ?? null,
      lastOrder: dates.at(-1) ?? null,
    },
  })
})

// ---- 7. Sales dashboard ----

adminOpsRouter.get('/sales', async (req, res) => {
  const days = Math.min(365, Math.max(7, Number(req.query.days) || 30))
  const today = todayIST()
  const from = addDays(today, -(days - 1))
  const prevFrom = addDays(from, -days)
  // Revenue = what customers pay for food: order totals (not cancelled) minus community dog meals and kindness contributions added to them.
  const revenueSql = `o.total_amount - o.community_meals * o.community_meal_price - COALESCE((SELECT SUM(cc.amount) FROM campaign_contributions cc WHERE cc.order_id = o.id), 0)`
  const [daily, subsDaily, prev, top, areas, buyers, newCustomers] = await Promise.all([
    query(
      `SELECT ${istDay('o.created_at')} AS day, COUNT(*)::int AS orders, SUM(${revenueSql})::bigint AS revenue
         FROM orders o WHERE o.kind = 'FOOD' AND ${countsAsSaleSql('o')} AND ${istDay('o.created_at')} >= $1 GROUP BY 1`,
      [from],
    ),
    query(
      `SELECT ${istDay('s.created_at')} AS day, COUNT(*)::int AS subs, SUM(s.price)::bigint AS revenue
         FROM subscriptions s WHERE ${countsAsSaleSql('s')} AND ${istDay('s.created_at')} >= $1 GROUP BY 1`,
      [from],
    ),
    one(
      `SELECT COALESCE(SUM(${revenueSql}), 0)::bigint AS revenue, COUNT(*)::int AS orders
         FROM orders o WHERE o.kind = 'FOOD' AND ${countsAsSaleSql('o')} AND ${istDay('o.created_at')} >= $1 AND ${istDay('o.created_at')} < $2`,
      [prevFrom, from],
    ),
    query(
      `SELECT COALESCE(p.name, oi.name) AS name, SUM(oi.quantity)::int AS quantity, SUM(oi.price * oi.quantity)::bigint AS revenue
         FROM order_items oi JOIN orders o ON o.id = oi.order_id LEFT JOIN products p ON p.id = oi.product_id
        WHERE ${countsAsSaleSql('o')} AND ${istDay('o.created_at')} >= $1
        GROUP BY COALESCE(oi.product_id, oi.name), COALESCE(p.name, oi.name) ORDER BY revenue DESC LIMIT 10`,
      [from],
    ),
    query(
      `SELECT o.address->>'pin' AS pincode, COALESCE(sp.area_name, 'Unknown area') AS area, COALESCE(sp.zone, 'Other areas') AS zone,
              COUNT(*)::int AS orders, SUM(${revenueSql})::bigint AS revenue
         FROM orders o LEFT JOIN serviceable_pincodes sp ON sp.pincode = o.address->>'pin'
        WHERE o.kind = 'FOOD' AND ${countsAsSaleSql('o')} AND ${istDay('o.created_at')} >= $1
        GROUP BY 1, 2, 3 ORDER BY revenue DESC LIMIT 25`,
      [from],
    ),
    one(
      `WITH b AS (SELECT DISTINCT o.user_id FROM orders o WHERE o.kind = 'FOOD' AND ${countsAsSaleSql('o')} AND ${istDay('o.created_at')} >= $1)
       SELECT COUNT(*)::int AS buyers,
              COUNT(*) FILTER (WHERE (SELECT COUNT(*) FROM orders o WHERE o.user_id = b.user_id AND o.kind = 'FOOD' AND ${countsAsSaleSql('o')}) >= 2)::int AS repeat
         FROM b`,
      [from],
    ),
    one(`SELECT COUNT(*)::int AS n FROM users WHERE role = 'CUSTOMER' AND ${istDay('created_at')} >= $1`, [from]),
  ])
  const series = []
  for (let d = from; d <= today; d = addDays(d, 1)) {
    const o = daily.find((r) => r.day === d)
    const s = subsDaily.find((r) => r.day === d)
    series.push({ date: d, orders: o?.orders ?? 0, revenue: o?.revenue ?? 0, subscriptions: s?.subs ?? 0, subscriptionRevenue: s?.revenue ?? 0 })
  }
  // Weeks start on Monday.
  const weeks: { weekStart: string; orders: number; revenue: number; subscriptionRevenue: number }[] = []
  for (const d of series) {
    const offset = (['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'] as string[]).indexOf(weekdayOf(d.date))
    const weekStart = addDays(d.date, -offset)
    const w = weeks.find((x) => x.weekStart === weekStart) ?? weeks[weeks.push({ weekStart, orders: 0, revenue: 0, subscriptionRevenue: 0 }) - 1]
    w.orders += d.orders
    w.revenue += d.revenue
    w.subscriptionRevenue += d.subscriptionRevenue
  }
  const revenue = series.reduce((n, d) => n + d.revenue, 0)
  const orderCount = series.reduce((n, d) => n + d.orders, 0)
  ok(res, {
    from,
    to: today,
    days,
    totals: {
      revenue,
      orders: orderCount,
      averageOrder: orderCount ? Math.round(revenue / orderCount) : 0,
      subscriptionRevenue: series.reduce((n, d) => n + d.subscriptionRevenue, 0),
      newSubscriptions: series.reduce((n, d) => n + d.subscriptions, 0),
      previousRevenue: prev?.revenue ?? 0,
      previousOrders: prev?.orders ?? 0,
      buyers: buyers?.buyers ?? 0,
      repeatBuyers: buyers?.repeat ?? 0,
      repeatRate: buyers?.buyers ? Math.round((100 * buyers.repeat) / buyers.buyers) : 0,
      newCustomers: newCustomers?.n ?? 0,
    },
    daily: series,
    weekly: weeks,
    topDishes: top,
    areas,
  })
})

// ---- 10. CSV export ----

/** One CSV cell. Text that a spreadsheet would run as a formula gets a leading apostrophe. */
export function cell(v: unknown) {
  if (v === null || v === undefined) return ''
  if (typeof v === 'number') return String(v)
  let s = String(v)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function sendCsv(res: Response, name: string, header: string[], rows: unknown[][]) {
  const body = [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`)
  res.send('﻿' + body + '\r\n') // BOM so Excel reads ₹ and names correctly
}

export const rupeeCell = (paise: number | null | undefined) => (paise == null ? '' : Number((paise / 100).toFixed(2)))

adminOpsRouter.get('/export/orders.csv', async (req, res) => {
  const to = dateOr(req.query.to, addDays(todayIST(), 30))
  const from = dateOr(req.query.from, addDays(todayIST(), -30))
  const list = await orders('WHERE o.delivery_date BETWEEN $1 AND $2', [from, to], 'LIMIT 20000')
  const zones = new Map((await query('SELECT pincode, area_name FROM serviceable_pincodes')).map((z) => [z.pincode, z.area_name]))
  list.sort((a, b) => String(a.deliveryDate).localeCompare(String(b.deliveryDate)))
  sendCsv(
    res,
    `orders-${from}-to-${to}.csv`,
    ['Order ID', 'Placed at', 'Delivery date', 'Status', 'Customer', 'Phone', 'Email', 'Pincode', 'Area', 'Items',
      'Items total (₹)', 'Discount (₹)', 'Coupon', 'Credit used (₹)', 'Community dog meals', 'Kindness (₹)', 'Total to pay (₹)', 'Paid (₹)', 'Payment status', 'Payment method', 'Invoice no.'],
    list.map((o) => {
      const items = o.items.reduce((n: number, i: any) => n + (i.dish ?? i.product).price * i.quantity, 0)
      const kindness = o.contributions.reduce((n: number, c: any) => n + c.amount, 0) + (o.communityMeals?.amount ?? 0)
      return [
        o.id,
        new Date(o.createdAt).toISOString(),
        o.deliveryDate,
        o.status,
        o.customer.name,
        o.customer.phone ?? o.address?.phone ?? '',
        o.customer.email,
        o.address?.pin ?? '',
        zones.get(o.address?.pin) ?? '',
        o.items.map((i: any) => `${i.quantity} x ${(i.dish ?? i.product).name}`).join('; '),
        rupeeCell(items),
        rupeeCell(o.discount?.amount ?? 0),
        o.discount?.couponCode ?? '',
        rupeeCell(o.creditUsed),
        o.communityMeals?.count ?? 0,
        rupeeCell(kindness),
        rupeeCell(o.settlement.totalAmount),
        rupeeCell(o.settlement.paidAmount),
        o.settlement.status,
        o.settlement.method ?? '',
        o.invoice?.number ?? '',
      ]
    }),
  )
})

adminOpsRouter.get('/export/payments.csv', async (req, res) => {
  const to = dateOr(req.query.to, todayIST())
  const from = dateOr(req.query.from, addDays(to, -30))
  const rows = await query(
    `SELECT pay.*, u.name AS customer, ${customerPhoneSql('u')} AS phone, r.name AS recorded_by_name, o.delivery_date, COALESCE(s.plan_name, m.name) AS plan_name
       FROM payments pay
       LEFT JOIN orders o ON o.id = pay.order_id
       LEFT JOIN subscriptions s ON s.id = pay.subscription_id
       LEFT JOIN meal_plans m ON m.id = s.meal_plan_id
       LEFT JOIN users u ON u.id = COALESCE(o.user_id, s.user_id)
       LEFT JOIN users r ON r.id = pay.recorded_by
      WHERE ${istDay('pay.received_at')} BETWEEN $1 AND $2 ORDER BY pay.received_at`,
    [from, to],
  )
  sendCsv(
    res,
    `payments-${from}-to-${to}.csv`,
    ['Received at', 'Date (IST)', 'Amount (₹)', 'Method', 'For', 'Order or subscription ID', 'Customer', 'Phone', 'Recorded by'],
    rows.map((p) => [
      new Date(p.received_at).toISOString(),
      todayIST(new Date(p.received_at).getTime()),
      rupeeCell(p.amount),
      p.method ?? '',
      p.order_id ? `Order for ${p.delivery_date}` : `${p.plan_name} subscription`,
      p.order_id ?? p.subscription_id,
      p.customer ?? '',
      p.phone ?? '',
      p.recorded_by_name ?? '',
    ]),
  )
})

adminOpsRouter.get('/export/customers.csv', async (_req, res) => {
  const rows = await query(
    `SELECT u.*, ${customerPhoneSql('u')} AS phone,
            (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id AND o.kind = 'FOOD' AND ${countsAsSaleSql('o')})::int AS order_count,
            (SELECT COALESCE(SUM(total_amount), 0) FROM orders o WHERE o.user_id = u.id AND ${countsAsSaleSql('o')})::bigint AS spent,
            (SELECT string_agg(p.name || COALESCE(' (allergies: ' || NULLIF(array_to_string(p.allergies, ', '), '') || ')', ''), '; ')
               FROM pets p WHERE p.user_id = u.id) AS pets
       FROM users u WHERE u.role = 'CUSTOMER' ORDER BY u.created_at`,
  )
  sendCsv(
    res,
    `customers-${todayIST()}.csv`,
    ['Name', 'Email', 'Phone', 'Joined', 'Orders', 'Spent (₹)', 'Credit (₹)', 'Pets', 'Notes'],
    rows.map((u) => [u.name, u.email, u.phone ?? '', todayIST(new Date(u.created_at).getTime()), u.order_count, rupeeCell(u.spent), rupeeCell(u.credit_balance), u.pets ?? '', u.admin_note ?? '']),
  )
})
