import { rateLimit } from '../rateLimit.js'
import { Router } from 'express'
import { z } from 'zod'
import { requireUser } from '../auth.js'
import { one, query, tx, type Queryable } from '../db.js'
import { addDays, deliversOn, deliveryStep, isValidDate, monthsBetween, nextDeliveryDayIST, todayIST, weekdayDates, weekdayOf } from '../dates.js'
import { badRequest, HttpError, notFound, ok, parse } from '../http.js'
import { notify, notifyAdmins, rupeesText, shortDay } from '../notify.js'
import { roundRupee } from '../money.js'
import { addCredit, couponDiscount, rewardReferrer, welcomeDiscount, type Discount } from '../offers.js'
import { assertDeliverable } from '../pincodes.js'
import { communityMealSettings, MAX_COMMUNITY_MEALS } from '../community.js'
import { campaigns, orders, subscription, timeSlot } from '../serializers.js'
import { daysPerDelivery, offeredTerms, portionChoice, readSizing, resolvePortion, termPrice, TERMS, withAddons, type Portion, type Term } from '../sizing.js'
import { addonChoice, addonsPrice, jsonList, readAddons, resolveAddons, withAddonsName } from '../addons.js'
import { resumeDuePauses } from '../subscriptions.js'

export const customerRouter = Router()
customerRouter.use(requireUser)
/** New orders, sponsorships and plans: 30 an hour per customer is far above real use and stops floods of unpaid orders. */
const placing = rateLimit({ windowMs: 60 * 60 * 1000, max: 30, key: (req) => `u:${req.user!.id}`, message: 'You have placed a lot of orders in the last hour. Please wait a little, or message us on WhatsApp.' })
customerRouter.post(['/orders', '/sponsorships', '/subscriptions', '/subscriptions/dish', '/campaigns/:id/contributions'], placing)

/** Orders and new plans can start at most this many days ahead (same number in the website's Checkout.tsx). */
const MAX_DAYS_AHEAD = 60
const date = z.string().refine(isValidDate, 'Use a date like 2026-12-01')
const weekday = z.enum(['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'])

// Delivery time slots are switched off: customers pick only a delivery date (orders) or weekday
// (subscriptions). The current app no longer calls this. It stays, read-only, only so app builds
// from before the change can still check out; the timeSlotId they send is accepted and ignored.
customerRouter.get('/timeslots', async (_req, res) => {
  const rows = await query(
    `SELECT * FROM time_slots WHERE is_active
      ORDER BY array_position(ARRAY['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY'], day), start_time`,
  )
  ok(res, rows.map(timeSlot))
})

// ---- Orders ----

customerRouter.get('/orders', async (req, res) => {
  // Meal sponsorships have their own list (GET /sponsorships), so order history and reorder show only food.
  ok(res, await orders("WHERE o.user_id = $1 AND o.kind = 'FOOD'", [req.user!.id]))
})

/**
 * The customer cancels an order (or meal sponsorship) that is still waiting for payment and has
 * nothing paid on it. Once money has come in, cancelling (and any refund) stays with the owner.
 */
customerRouter.post('/orders/:id/cancel', async (req, res) => {
  const userId = req.user!.id
  await tx(async (db) => {
    const o = await one('SELECT * FROM orders WHERE id = $1 AND user_id = $2 FOR UPDATE', [req.params.id, userId], db)
    if (!o) throw notFound('Order not found')
    if (o.status === 'CANCELLED') return
    if (o.status !== 'PENDING' || o.paid_amount > 0) {
      throw badRequest('This order is already paid or on its way, so it can’t be cancelled here. Please message us on WhatsApp.')
    }
    // Any credit spent on it goes back to the customer.
    if (o.credit_used > 0) await addCredit(userId, o.credit_used, 'Order cancelled, credit returned', o.id, db)
    await query(
      `UPDATE orders SET status = 'CANCELLED', total_amount = total_amount + credit_used, credit_used = 0, updated_at = now() WHERE id = $1`,
      [o.id],
      db,
    )
    await query("UPDATE campaign_contributions SET status = 'FAILED' WHERE order_id = $1", [o.id], db)
    const sponsorship = o.kind === 'SPONSORSHIP'
    await notify(userId, sponsorship ? 'SPONSORSHIP_CANCELLED' : 'ORDER_CANCELLED', sponsorship ? 'Sponsorship cancelled' : 'Order cancelled', sponsorship ? 'You cancelled your meal sponsorship. Nothing is due.' : 'You cancelled your order. Nothing is due.', db)
    const who = await one('SELECT name FROM users WHERE id = $1', [userId], db)
    await notifyAdmins(
      {
        type: sponsorship ? 'SPONSORSHIP_CANCELLED' : 'ORDER_CANCELLED',
        title: `${sponsorship ? 'Sponsorship' : 'Order'} cancelled by ${who?.name ?? 'customer'}`,
        body: sponsorship ? `#${o.id.slice(-6)} · ${o.community_meals} streetie meals` : `#${o.id.slice(-6)} for ${shortDay(o.delivery_date)} · ${rupeesText(o.total_amount)}`,
        area: 'orders',
        orderId: o.id,
        customerId: userId,
        actorId: userId,
      },
      db,
    )
  })
  ok(res, (await orders('WHERE o.id = $1', [req.params.id]))[0])
})

// ---- Sponsor meals for streeties (no food order) ----

customerRouter.get('/sponsorships', async (req, res) => {
  ok(res, await orders("WHERE o.user_id = $1 AND o.kind = 'SPONSORSHIP'", [req.user!.id], 'LIMIT 50'))
})

/**
 * Sponsors meals for community dogs, with no food order. Kept as an order of kind SPONSORSHIP with no
 * items, so it gets the same invoice, payment flow and kindness meter as the checkout add-on. It waits
 * for payment (WhatsApp invoice or Pay online), then is done: nothing is cooked or delivered to the customer.
 */
customerRouter.post('/sponsorships', async (req, res) => {
  const body = parse(
    z.object({
      meals: z.number().int().min(1, 'Pick at least 1 meal').max(MAX_COMMUNITY_MEALS, `Up to ${MAX_COMMUNITY_MEALS} meals at a time`),
    }),
    req.body,
  )
  const settings = await communityMealSettings()
  if (!settings.enabled || settings.price <= 0) throw badRequest('Sponsoring meals is paused right now. Please message us on WhatsApp.')
  const userId = req.user!.id
  const created = await tx(async (db) => {
    const me = await one('SELECT name, phone FROM users WHERE id = $1', [userId], db)
    const total = body.meals * settings.price
    const order = await one(
      `INSERT INTO orders (user_id, kind, delivery_date, address, total_amount, payment_status, community_meals, community_meal_price)
       VALUES ($1, 'SPONSORSHIP', $2, $3, $4, 'UNSETTLED', $5, $6) RETURNING id`,
      [userId, todayIST(), { fullName: me?.name ?? '', phone: me?.phone ?? '' }, total, body.meals, settings.price],
      db,
    )
    const meals = `${body.meals} streetie meal${body.meals === 1 ? '' : 's'}`
    await notify(userId, 'SPONSORSHIP_PLACED', 'Thank you! Awaiting payment', `You're sponsoring ${meals} (${rupeesText(total)}). Pay to finish, and we'll send the meals to our feeders.`, db)
    await notifyAdmins(
      {
        type: 'SPONSORSHIP_PLACED',
        title: `Meals sponsored · ${me?.name ?? 'Customer'}`,
        body: `#${order!.id.slice(-6)} · ${meals} · ${rupeesText(total)} · send the invoice`,
        orderId: order!.id,
        customerId: userId,
        actorId: userId,
      },
      db,
    )
    return (await orders('WHERE o.id = $1', [order!.id], '', db))[0]
  })
  ok(res, created, 201)
})

customerRouter.post('/orders', async (req, res) => {
  const body = parse(
    z.object({
      items: z
        .array(
          z.object({
            dishId: z.string().min(1).optional(),
            productId: z.string().min(1).optional(),
            quantity: z.number().int().min(1).max(99),
            /** Size and style, for dishes priced by the dog's weight (ordered as a one-off trial day). */
            portion: portionChoice.optional(),
            /** Add-on option ids picked for this line (extra chicken...). */
            addons: addonChoice.optional(),
          }),
        )
        .min(1, 'Your cart is empty')
        .max(50),
      deliveryDate: date,
      addressId: z.string().min(1, 'Choose a delivery address'),
      timeSlotId: z.string().optional(), // ignored: slots are switched off
      couponCode: z.string().trim().max(40).optional(),
      /** Spend the customer's referral credit on this order. */
      useCredit: z.boolean().default(false),
      /** "Feed a community dog": how many community dog meals to add, at the price per meal in settings. */
      communityMeals: z.number().int().min(0).max(MAX_COMMUNITY_MEALS, `Up to ${MAX_COMMUNITY_MEALS} community meals per order`).default(0),
    }),
    req.body,
  )
  const userId = req.user!.id
  // Orders placed before midnight IST are delivered from the next day.
  if (body.deliveryDate < nextDeliveryDayIST()) {
    throw badRequest('Orders are delivered from tomorrow. Please pick tomorrow or a later date.', [{ path: 'deliveryDate', message: 'Pick tomorrow or later' }])
  }

  if (body.deliveryDate > addDays(todayIST(), MAX_DAYS_AHEAD)) {
    throw badRequest('Pick a delivery date within the next two months.', [{ path: 'deliveryDate', message: 'Pick an earlier date' }])
  }

  const created = await tx(async (db) => {
    const addr = await one('SELECT * FROM addresses WHERE id = $1 AND user_id = $2', [body.addressId, userId], db)
    if (!addr) throw badRequest('Choose a delivery address.', [{ path: 'addressId', message: 'Address not found' }])
    // Never accept an order outside our delivery area, even if the app's own check is bypassed.
    await assertDeliverable(addr.pin, db)

    const ids = body.items.map((i) => i.dishId ?? i.productId)
    if (ids.some((id) => !id)) throw badRequest('Each item needs a dishId or productId')
    const products = await query('SELECT * FROM products WHERE id = ANY($1) AND is_active', [ids], db)
    const byId = new Map(products.map((p) => [p.id, p]))
    const lines = body.items.map((i) => {
      const p = byId.get((i.dishId ?? i.productId)!)
      if (!p) throw badRequest('An item in your cart is no longer available. Please review your cart.')
      // Dishes priced by the dog's weight are sold one-off only as a single trial day; after that, by subscription.
      const sizing = readSizing(p.sizing)
      const addons = resolveAddons(readAddons(p.addons), i.addons, p.name, sizing ? i.portion?.sizeId : undefined)
      let portion: Portion | null = null
      if (sizing) {
        if (!sizing.trial) throw badRequest(`${p.name} is available by weekly or monthly subscription.`)
        if (i.quantity !== 1) throw badRequest(`The ${p.name} trial is one day of meals.`)
        portion = { ...withAddons(resolvePortion(sizing, i.portion, p.name), addons), trial: true }
      }
      // Add-ons cost extra per portion (per meal for a sized dish, already in its day price).
      const price = portion ? portion.dayPrice : p.price + addonsPrice(addons)
      return { p, kind: i.dishId ? 'dish' : 'product', quantity: i.quantity, portion, addons, price }
    })
    const trials = lines.filter((l) => l.portion)
    if (new Set(trials.map((l) => l.p.id)).size !== trials.length) throw badRequest('Each trial can be ordered once.')
    await checkCapacity(lines, body.deliveryDate, db)
    const subtotal = lines.reduce((sum, l) => sum + l.price * l.quantity, 0)
    // One delivery charge per order, the highest of its sized dishes' daily fees.
    const deliveryFee = Math.max(0, ...trials.map((l) => l.portion!.deliveryFeePerDay))

    // Lock the customer first, so two orders placed at once can't both get first-order discounts or spend the same credit.
    const me = await one('SELECT credit_balance FROM users WHERE id = $1 FOR UPDATE', [userId], db)
    for (const l of trials) await assertTrialAvailable(userId, l.p, db)
    // One discount per order: a coupon if one was entered, otherwise a referred friend's first-order gift.
    let discount: Discount | null = body.couponCode
      ? await couponDiscount(body.couponCode, userId, subtotal, db, true)
      : await welcomeDiscount(userId, subtotal, db)
    if (discount && discount.amount <= 0) discount = null
    const afterDiscount = subtotal - (discount?.amount ?? 0)
    const credit = body.useCredit ? Math.min(me!.credit_balance, afterDiscount + deliveryFee) : 0
    // Community dog meals are a gift on top: discounts and credit never cover them.
    const community = body.communityMeals > 0 ? await communityMealSettings(db) : null
    if (community && !community.enabled) throw badRequest('Feeding community dogs at checkout is paused right now.')
    const communityMeals = community ? body.communityMeals : 0
    const communityPrice = community ? community.price : 0
    const total = afterDiscount + deliveryFee - credit + communityMeals * communityPrice

    const addressCopy = {
      type: addr.type,
      fullName: addr.full_name,
      phone: addr.phone,
      line1: addr.line1,
      line2: addr.line2,
      city: addr.city,
      state: addr.state,
      pin: addr.pin,
      lat: addr.lat,
      lng: addr.lng,
    }
    const order = await one(
      `INSERT INTO orders (user_id, delivery_date, address_id, address, total_amount, coupon_code, discount_amount, discount_label,
                           credit_used, payment_status, delivery_fee, community_meals, community_meal_price)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
      [
        userId,
        body.deliveryDate,
        addr.id,
        addressCopy,
        total,
        discount?.couponCode ?? null,
        discount?.amount ?? 0,
        discount?.label ?? null,
        credit,
        total === 0 ? 'SETTLED' : 'UNSETTLED',
        deliveryFee,
        communityMeals,
        communityPrice,
      ],
      db,
    )
    if (credit > 0) await addCredit(userId, -credit, 'Used at checkout', order!.id, db)
    // Fully covered by discount and credit, so it's paid already: the friend who invited them earns their credit now.
    if (total === 0) await rewardReferrer(userId, order!.id, db)
    for (const l of lines) {
      // A trial line is named with its size, so order history, packing and delivery lists show it.
      // Add-ons are named too ("Chicken Bowl · Extra chicken"), so invoices and the kitchen see them.
      const name = l.portion ? `${l.p.name} · Trial day · ${l.portion.label}` : withAddonsName(l.p.name, l.addons)
      await query(
        `INSERT INTO order_items (order_id, product_id, kind, name, description, price, image_url, quantity, portion, addons)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [order!.id, l.p.id, l.kind, name, l.p.description, l.price, l.p.image_url, l.quantity, l.portion, jsonList(l.addons)],
        db,
      )
    }
    const when = new Date(`${body.deliveryDate}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
    await notify(userId, 'ORDER_PLACED', 'Order placed, awaiting payment', `We've received your order for ${when}. We'll WhatsApp you the invoice to pay, and confirm your order once it's paid.`, db)
    const who = await one('SELECT name FROM users WHERE id = $1', [userId], db)
    await notifyAdmins(
      {
        type: 'ORDER_PLACED',
        title: `New order · ${who?.name ?? 'Customer'}`,
        body: `#${order!.id.slice(-6)} for ${when} · ${rupeesText(total)} · ${lines.map((l) => `${l.quantity} × ${l.p.name}`).join(', ')}${total > 0 ? ' · send the invoice' : ' · already covered, confirm it'}`,
        orderId: order!.id,
        customerId: userId,
        actorId: userId,
      },
      db,
    )
    return (await orders('WHERE o.id = $1', [order!.id], '', db))[0]
  })
  ok(res, created, 201)
})

/**
 * One trial day per customer and dish: not if they've ordered it before (unless that order was
 * cancelled) or already subscribed to it.
 */
async function assertTrialAvailable(userId: string, p: any, db?: Queryable) {
  const used = await one(
    `SELECT 1 FROM order_items oi JOIN orders o ON o.id = oi.order_id
      WHERE o.user_id = $1 AND oi.product_id = $2 AND o.status <> 'CANCELLED' AND (oi.portion->>'trial')::boolean
     UNION ALL
     SELECT 1 FROM subscriptions WHERE user_id = $1 AND product_id = $2 AND status <> 'CANCELLED'
     LIMIT 1`,
    [userId, p.id],
    db,
  )
  if (used) {
    throw new HttpError(409, `You've already tried ${p.name}. Choose a weekly or monthly plan to keep it coming.`, [], 'TRIAL_USED')
  }
}

/** Dishes the customer can no longer order as a trial (already tried or subscribed). */
customerRouter.get('/trials', async (req, res) => {
  const rows = await query(
    `SELECT DISTINCT oi.product_id FROM order_items oi JOIN orders o ON o.id = oi.order_id
      WHERE o.user_id = $1 AND o.status <> 'CANCELLED' AND (oi.portion->>'trial')::boolean AND oi.product_id IS NOT NULL
     UNION
     SELECT product_id FROM subscriptions WHERE user_id = $1 AND product_id IS NOT NULL AND status <> 'CANCELLED'`,
    [req.user!.id],
  )
  ok(res, { usedProductIds: rows.map((r) => r.product_id) })
})

/**
 * Dishes with a daily capacity can only be booked up to it for one delivery date (cancelled orders
 * don't count). Locks those dishes so two customers can't take the last portions at the same moment.
 */
async function checkCapacity(lines: { p: any; quantity: number }[], deliveryDate: string, db: Queryable) {
  const wanted = new Map<string, { p: any; quantity: number }>()
  for (const l of lines) {
    if (l.p.daily_capacity == null) continue
    const w = wanted.get(l.p.id)
    wanted.set(l.p.id, { p: l.p, quantity: (w?.quantity ?? 0) + l.quantity })
  }
  if (wanted.size === 0) return
  const ids = [...wanted.keys()].sort()
  await query('SELECT id FROM products WHERE id = ANY($1) ORDER BY id FOR UPDATE', [ids], db)
  const booked = await query(
    `SELECT oi.product_id, SUM(oi.quantity)::int AS qty FROM order_items oi JOIN orders o ON o.id = oi.order_id
      WHERE o.delivery_date = $1 AND o.status <> 'CANCELLED' AND oi.product_id = ANY($2) GROUP BY oi.product_id`,
    [deliveryDate, ids],
    db,
  )
  const when = new Date(`${deliveryDate}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
  for (const { p, quantity } of wanted.values()) {
    const left = Math.max(0, p.daily_capacity - (booked.find((b) => b.product_id === p.id)?.qty ?? 0))
    if (quantity > left) {
      const message =
        left === 0 ? `${p.name} is fully booked for ${when}. Please pick another date.` : `Only ${left} × ${p.name} left for ${when}.`
      throw new HttpError(409, message, [{ path: 'deliveryDate', message }], 'SOLD_OUT')
    }
  }
}

// ---- Coupons ----

/** Checks a coupon code at checkout and says how much it takes off this subtotal. */
/** Checking codes one by one is cheap, so it is slowed down: 20 tries per customer in 10 minutes. */
const couponTries = rateLimit({ windowMs: 10 * 60 * 1000, max: 20, key: (req) => `c:${req.user!.id}`, message: 'Too many coupon tries. Please wait a few minutes.' })
customerRouter.post('/coupons/check', couponTries, async (req, res) => {
  const body = parse(z.object({ code: z.string().trim().min(1, 'Enter a coupon code').max(40), subtotal: z.number().int().min(0) }), req.body)
  const d = await couponDiscount(body.code, req.user!.id, body.subtotal)
  ok(res, { code: d.couponCode, discount: d.amount, label: d.label })
})

// ---- Subscriptions ----

customerRouter.get('/subscriptions', async (req, res) => {
  await resumeDuePauses()
  const rows = await query(
    `SELECT s.*, COALESCE(s.plan_name, m.name) AS meal_plan_name FROM subscriptions s LEFT JOIN meal_plans m ON m.id = s.meal_plan_id
      WHERE s.user_id = $1 ORDER BY s.created_at DESC`,
    [req.user!.id],
  )
  ok(res, rows.map(subscription))
})

/**
 * Weekly, monthly or quarterly subscription to a dish priced by the dog's weight: delivered every day from the
 * start date, priced from the dish's sizes (discount on the food only, delivery per day).
 */
customerRouter.post('/subscriptions/dish', async (req, res) => {
  const body = parse(
    z.object({
      dishId: z.string().min(1),
      portion: portionChoice,
      addons: addonChoice.optional(),
      term: z.enum(Object.keys(TERMS) as [Term, ...Term[]]),
      startDate: date,
      isAutoRenew: z.boolean().default(false),
    }),
    req.body,
  )
  const userId = req.user!.id
  if (body.startDate < nextDeliveryDayIST()) throw badRequest('Start from tomorrow or later.', [{ path: 'startDate', message: 'Pick a later date' }])
  if (body.startDate > addDays(todayIST(), MAX_DAYS_AHEAD)) throw badRequest('Pick a start date within the next two months.', [{ path: 'startDate', message: 'Pick an earlier date' }])
  const p = await one('SELECT * FROM products WHERE id = $1 AND is_active', [body.dishId])
  const sizing = p && readSizing(p.sizing)
  if (!p || !sizing) throw notFound('This dish is no longer available.')
  if (!offeredTerms(sizing).includes(body.term)) {
    throw badRequest(`The ${TERMS[body.term].label.toLowerCase()} plan isn't available for this dish right now.`, [{ path: 'term', message: 'Pick another plan' }])
  }
  const addons = resolveAddons(readAddons(p.addons), body.addons, p.name, body.portion.sizeId)
  const portion = withAddons(resolvePortion(sizing, body.portion, p.name), addons)
  const price = termPrice(sizing, portion, body.term)
  // Frozen dishes come once a week, on the start date's weekday, with a week of meals in each bag.
  const deliveryDay = sizing.weeklyDelivery ? weekdayOf(body.startDate) : 'DAILY'
  // Daily deliveries go to the customer's latest saved address, which has to be in our delivery area.
  const addr = await one('SELECT pin FROM addresses WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 1', [userId])
  if (!addr) throw new HttpError(400, 'Add your delivery address first, so we know where to bring the meals.', [{ path: 'address', message: 'Add an address' }], 'NO_ADDRESS')
  await assertDeliverable(addr.pin)
  const planName = withAddonsName(`${p.name} · ${portion.sizeName} · ${portion.styleLabel}`, addons)
  const endDate = addDays(body.startDate, price.days - 1)
  const result = await tx(async (db) => {
    const same = await sameNewPlan(
      userId,
      'product_id = $2 AND plan_name = $3 AND term = $4 AND start_date = $5 AND price = $6',
      [p.id, planName, body.term, body.startDate, price.total],
      db,
    )
    if (same) return { s: same, repeat: true }
    const s = await one(
      `INSERT INTO subscriptions (user_id, product_id, plan_name, term, portion, delivery_day, start_date, end_date, is_auto_renew, price, status)
       VALUES ($1, $2, $3, $4, $5, $10, $6, $7, $8, $9, 'PENDING') RETURNING *`,
      [userId, p.id, planName, body.term, { ...portion, ...price, daysPerDelivery: daysPerDelivery(sizing) }, body.startDate, endDate, body.isAutoRenew, price.total, deliveryDay],
      db,
    )
    const when = new Date(`${body.startDate}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
    await notify(userId, 'SUBSCRIPTION_CREATED', 'Plan booked, awaiting payment', `Your ${TERMS[body.term].label.toLowerCase()} ${p.name} from ${when} is booked. We'll WhatsApp you the details to pay, and confirm your plan once it's paid.`, db)
    await subscriptionBooked(s!, planName, userId, db)
    return { s, repeat: false }
  })
  ok(res, subscription(result.s), result.repeat ? 200 : 201)
})

customerRouter.post('/subscriptions', async (req, res) => {
  const body = parse(
    z.object({
      mealPlanId: z.string().min(1),
      deliveryDay: weekday.optional(),
      timeSlotId: z.string().optional(), // older app builds: only used to work out the weekday
      startDate: date,
      endDate: date,
      isAutoRenew: z.boolean().default(false),
    }),
    req.body,
  )
  if (body.endDate < body.startDate) throw badRequest('The end date is before the start date.')
  if (body.startDate < nextDeliveryDayIST()) throw badRequest('Start from tomorrow or later.', [{ path: 'startDate', message: 'Pick a later date' }])
  if (body.startDate > addDays(todayIST(), MAX_DAYS_AHEAD)) throw badRequest('Pick a start date within the next two months.', [{ path: 'startDate', message: 'Pick an earlier date' }])
  if (body.endDate > addDays(body.startDate, 366)) throw badRequest('A plan can run for up to 12 months.', [{ path: 'endDate', message: 'Pick an earlier end date' }])
  const plan = await one('SELECT * FROM meal_plans WHERE id = $1 AND is_active', [body.mealPlanId])
  if (!plan) throw notFound('This meal plan is no longer available.')
  let deliveryDay = body.deliveryDay ?? null
  if (!deliveryDay && body.timeSlotId) {
    deliveryDay = (await one('SELECT day FROM time_slots WHERE id = $1', [body.timeSlotId]))?.day ?? null
  }
  if (!deliveryDay) throw badRequest('Choose a delivery day.', [{ path: 'deliveryDay', message: 'Choose a delivery day' }])
  const result = await tx(async (db) => {
    const same = await sameNewPlan(
      req.user!.id,
      'meal_plan_id = $2 AND delivery_day = $3 AND start_date = $4 AND end_date = $5',
      [plan.id, deliveryDay, body.startDate, body.endDate],
      db,
    )
    if (same) return { s: same, repeat: true }
    const s = await one(
      `INSERT INTO subscriptions (user_id, meal_plan_id, delivery_day, start_date, end_date, is_auto_renew, price, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'PENDING') RETURNING *`,
      [req.user!.id, plan.id, deliveryDay, body.startDate, body.endDate, body.isAutoRenew, plan.price * monthsBetween(body.startDate, body.endDate)],
      db,
    )
    await notify(req.user!.id, 'SUBSCRIPTION_CREATED', 'Plan booked, awaiting payment', `Your ${plan.name} from ${shortDay(body.startDate)} is booked. We'll WhatsApp you the details to pay, and confirm your plan once it's paid.`, db)
    await subscriptionBooked(s!, plan.name, req.user!.id, db)
    return { s, repeat: false }
  })
  ok(res, subscription({ ...result.s, meal_plan_name: plan.name }), result.repeat ? 200 : 201)
})

/**
 * The same new plan booked again within a few minutes is a double tap (or a retried request), not a
 * second plan: hand back the first one instead of booking it twice. Locks the customer's bookings,
 * so two taps that arrive at the same moment can't both get through.
 */
async function sameNewPlan(userId: string, match: string, params: unknown[], db: Queryable) {
  await query('SELECT pg_advisory_xact_lock(hashtext($1))', [`plan:${userId}`], db)
  return one(
    `SELECT * FROM subscriptions WHERE user_id = $1 AND status = 'PENDING' AND created_at > now() - interval '10 minutes' AND ${match}
      ORDER BY created_at LIMIT 1`,
    [userId, ...params],
    db,
  )
}

/** The customer cancels a plan that is still waiting for payment with nothing paid. After that it's the owner's call. */
customerRouter.post('/subscriptions/:id/cancel', async (req, res) => {
  const userId = req.user!.id
  const row = await tx(async (db) => {
    const s = await one('SELECT * FROM subscriptions WHERE id = $1 AND user_id = $2 FOR UPDATE', [req.params.id, userId], db)
    if (!s) throw notFound('Subscription not found')
    if (s.status === 'CANCELLED') return s
    if (s.status !== 'PENDING' || s.paid_amount > 0) {
      throw badRequest('This plan is already paid, so it can’t be cancelled here. You can pause it, or message us on WhatsApp.')
    }
    const updated = await one("UPDATE subscriptions SET status = 'CANCELLED', updated_at = now() WHERE id = $1 RETURNING *", [s.id], db)
    const name = s.plan_name ?? (await one('SELECT name FROM meal_plans WHERE id = $1', [s.meal_plan_id], db))?.name ?? 'Meal plan'
    await notify(userId, 'SUBSCRIPTION_CANCELLED', 'Plan cancelled', 'You cancelled your meal plan. Nothing is due.', db)
    const who = await one('SELECT name FROM users WHERE id = $1', [userId], db)
    await notifyAdmins(
      {
        type: 'SUBSCRIPTION_CANCELLED',
        title: `Plan cancelled by ${who?.name ?? 'customer'}`,
        body: `${name} from ${shortDay(s.start_date)} · ${rupeesText(s.price)}`,
        area: 'owner',
        subscriptionId: s.id,
        customerId: userId,
        actorId: userId,
      },
      db,
    )
    return updated
  })
  const name = row.plan_name ?? (await one('SELECT name FROM meal_plans WHERE id = $1', [row.meal_plan_id]))?.name
  ok(res, subscription({ ...row, meal_plan_name: name }))
})

/** Tells the admin app a new plan is waiting for payment. */
async function subscriptionBooked(s: any, name: string, userId: string, db: Queryable) {
  const who = await one('SELECT name FROM users WHERE id = $1', [userId], db)
  await notifyAdmins(
    {
      type: 'SUBSCRIPTION_CREATED',
      title: `New plan · ${who?.name ?? 'Customer'}`,
      body: `${name} from ${shortDay(s.start_date)} · ${rupeesText(s.price)} · collect payment, then start it`,
      area: 'owner',
      subscriptionId: s.id,
      customerId: userId,
      actorId: userId,
    },
    db,
  )
}

/**
 * Self-serve controls: pause (until a date, or until resumed), resume, skip or un-skip one delivery,
 * change the meal plan or delivery day, and auto-renewal. Changes apply from tomorrow, because
 * today's meals are already cooked. Each missed delivery moves the end date a week later.
 */
customerRouter.patch('/subscriptions/:id', async (req, res) => {
  const body = parse(
    z.discriminatedUnion('action', [
      z.object({ action: z.literal('pause'), resumeOn: date.nullable().optional() }),
      z.object({ action: z.literal('resume') }),
      z.object({ action: z.literal('skip'), date }),
      z.object({ action: z.literal('unskip'), date }),
      z.object({ action: z.literal('change'), mealPlanId: z.string().min(1).optional(), deliveryDay: weekday.optional() }),
      z.object({ action: z.literal('autoRenew'), isAutoRenew: z.boolean() }),
    ]),
    req.body,
  )
  await resumeDuePauses()
  const result = await tx(async (db) => {
    const s = await one('SELECT * FROM subscriptions WHERE id = $1 AND user_id = $2 FOR UPDATE', [req.params.id, req.user!.id], db)
    if (!s) throw notFound('Subscription not found')
    // Cut-off is midnight IST: until 12 am, changes still reach tomorrow's delivery.
    const tomorrow = nextDeliveryDayIST()
    // An open-ended pause doesn't move the end date until it's resumed, so a paused subscription
    // stays changeable (resumable) even after its original end date.
    if (!['ACTIVE', 'PAUSED'].includes(s.status) || (s.status === 'ACTIVE' && s.end_date < tomorrow)) {
      throw badRequest('This subscription has ended, so it can no longer be changed.')
    }
    const skipped: string[] = s.skipped_dates ?? []
    // Deliveries in [from, to) that a pause misses, not counting ones already skipped.
    const missed = (from: string, to: string) =>
      weekdayDates(s.delivery_day, from, to).filter((d) => !skipped.includes(d)).length
    // Each missed delivery adds one delivery at the end: a day for daily plans, a week for weekly ones.
    const step = deliveryStep(s.delivery_day)
    const daily = s.delivery_day === 'DAILY'

    const set: Record<string, unknown> = {}
    let note = ''
    switch (body.action) {
      case 'pause': {
        if (s.status !== 'ACTIVE') throw badRequest('This subscription is already paused.')
        const until = body.resumeOn ?? null
        if (until && (until <= tomorrow || until > addDays(tomorrow, 90))) {
          throw badRequest('Pick a restart date between 2 days and 3 months from now.', [
            { path: 'resumeOn', message: 'Pick a later date' },
          ])
        }
        set.status = 'PAUSED'
        set.paused_from = tomorrow
        set.paused_until = until
        if (until) set.end_date = addDays(s.end_date, step * missed(tomorrow, until))
        note = until
          ? `Paused until ${until}. Your end date moves later to make up for the missed deliveries.`
          : 'Paused until you resume it.'
        break
      }
      case 'resume': {
        if (s.status !== 'PAUSED') throw badRequest('This subscription is not paused.')
        // A dated pause already extended the end date for the whole pause; correct it to the part used.
        const planned = s.paused_until ? missed(s.paused_from, s.paused_until) : 0
        const actual = tomorrow > s.paused_from ? missed(s.paused_from, tomorrow) : 0
        set.status = 'ACTIVE'
        set.paused_from = null
        set.paused_until = null
        set.end_date = addDays(s.end_date, step * (actual - planned))
        note = 'Resumed. Deliveries restart from tomorrow.'
        break
      }
      case 'skip': {
        if (s.status !== 'ACTIVE') throw badRequest('Resume this subscription before skipping a delivery.')
        if (body.date < tomorrow) throw badRequest("It's too late to skip that delivery. Changes for a day close at 12 am the night before.")
        if (!deliversOn(s.delivery_day, body.date)) throw badRequest('That date is not one of your delivery days.')
        if (body.date < s.start_date || body.date > s.end_date) throw badRequest('That date is outside your subscription.')
        if (skipped.includes(body.date)) throw badRequest('That delivery is already skipped.')
        if (skipped.filter((d) => d >= tomorrow).length >= 8) {
          throw badRequest('You can skip up to 8 upcoming deliveries. Try pausing instead.')
        }
        set.skipped_dates = [...skipped, body.date].sort()
        set.end_date = addDays(s.end_date, step)
        note = `Skipped the delivery on ${body.date}. We've added a ${daily ? 'day' : 'week'} at the end.`
        break
      }
      case 'unskip': {
        if (!skipped.includes(body.date)) throw badRequest('That delivery is not skipped.')
        if (body.date < tomorrow) throw badRequest("It's too late to bring back that delivery. Changes for a day close at 12 am the night before.")
        set.skipped_dates = skipped.filter((d) => d !== body.date)
        set.end_date = addDays(s.end_date, -step)
        note = `The delivery on ${body.date} is back on.`
        break
      }
      case 'change': {
        if (s.product_id) throw badRequest('To change the size or style of this plan, message us on WhatsApp and we will update it.')
        if (body.mealPlanId && body.mealPlanId !== s.meal_plan_id) {
          const plan = await one('SELECT * FROM meal_plans WHERE id = $1 AND is_active', [body.mealPlanId], db)
          if (!plan) throw notFound('That meal plan is no longer available.')
          const oldPlan = await one('SELECT price FROM meal_plans WHERE id = $1', [s.meal_plan_id], db)
          set.meal_plan_id = plan.id
          // Same term at the new plan's monthly rate; any difference is settled on delivery.
          set.price =
            oldPlan && oldPlan.price > 0
              ? roundRupee((s.price * plan.price) / oldPlan.price)
              : plan.price * monthsBetween(s.start_date, s.end_date)
          // A dearer plan after paying leaves money owed: the owner sees it as part paid and collects the rest.
          const paid = Number(s.paid_amount ?? 0)
          set.payment_status = paid >= (set.price as number) ? 'SETTLED' : paid <= 0 ? 'UNSETTLED' : 'PARTIAL'
          const owed = (set.price as number) - paid
          note = `Switched to ${plan.name} from your next delivery.${owed > 0 && s.payment_status === 'SETTLED' ? ` ${rupeesText(owed)} more to pay for the new plan.` : ''}`
        }
        if (body.deliveryDay && body.deliveryDay !== s.delivery_day) {
          if (s.status === 'PAUSED') throw badRequest('Resume this subscription before changing the delivery day.')
          // Upcoming skips were for the old weekday: drop them and the weeks they added.
          const upcoming = skipped.filter((d) => d >= tomorrow)
          set.delivery_day = body.deliveryDay
          set.skipped_dates = skipped.filter((d) => d < tomorrow)
          set.end_date = addDays(s.end_date, -7 * upcoming.length)
          const dayName = body.deliveryDay.charAt(0) + body.deliveryDay.slice(1).toLowerCase()
          note = `${note ? `${note} ` : ''}Deliveries move to ${dayName}s.`
        }
        if (!note) throw badRequest('Choose a different meal plan or delivery day.')
        break
      }
      case 'autoRenew':
        set.is_auto_renew = body.isAutoRenew
        note = body.isAutoRenew ? 'We’ll get in touch to renew when it ends.' : 'No renewal reminder.'
        break
    }

    const keys = Object.keys(set)
    const row = await one(
      `UPDATE subscriptions SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1 RETURNING *`,
      [s.id, ...keys.map((k) => set[k])],
      db,
    )
    const plan = row!.meal_plan_id ? await one('SELECT name FROM meal_plans WHERE id = $1', [row!.meal_plan_id], db) : null
    const name = row!.plan_name ?? plan?.name
    await notify(req.user!.id, 'SUBSCRIPTION_UPDATED', `${name ?? 'Subscription'} updated`, note, db)
    await notifyAdmins({ type: 'SUBSCRIPTION_UPDATED', title: `Plan changed by ${req.user!.name}`, body: `${name ?? 'Meal plan'} · ${note}`, area: 'owner', subscriptionId: s.id, customerId: req.user!.id, actorId: req.user!.id }, db)
    return { ...row, meal_plan_name: name }
  })
  ok(res, subscription(result))
})

// ---- Kindness campaigns ----

customerRouter.get('/campaigns', async (_req, res) => {
  ok(res, await campaigns('WHERE c.is_active'))
})

/**
 * Adds the campaign's amount to the customer's order that was just placed. It is collected with that
 * order, so it counts towards the campaign only once the order is paid (see admin order updates).
 */
customerRouter.post('/campaigns/:id/contributions', async (req, res) => {
  const campaign = await one('SELECT * FROM campaigns WHERE id = $1 AND is_active', [req.params.id])
  if (!campaign) throw notFound('Campaign not found')
  const order = await one(
    `SELECT id FROM orders WHERE user_id = $1 AND kind = 'FOOD' AND status <> 'CANCELLED' AND created_at > now() - interval '30 minutes'
      ORDER BY created_at DESC LIMIT 1`,
    [req.user!.id],
  )
  if (!order) throw badRequest('Add a contribution while placing an order.')
  const row = await tx(async (db) => {
    await query('SELECT id FROM orders WHERE id = $1 FOR UPDATE', [order.id], db)
    const inserted = await one(
      `INSERT INTO campaign_contributions (campaign_id, user_id, order_id, amount, status) VALUES ($1, $2, $3, $4, 'PENDING')
       ON CONFLICT (order_id, campaign_id) WHERE order_id IS NOT NULL DO NOTHING
       RETURNING id, amount, status, created_at`,
      [campaign.id, req.user!.id, order.id, campaign.cost_amount],
      db,
    )
    if (!inserted) {
      return one('SELECT id, amount, status, created_at FROM campaign_contributions WHERE order_id = $1 AND campaign_id = $2', [order.id, campaign.id], db)
    }
    // The contribution is collected with the order, so it becomes part of what the customer pays for it.
    await query(
      `UPDATE orders SET total_amount = total_amount + $2,
              payment_status = CASE WHEN paid_amount <= 0 THEN 'UNSETTLED' WHEN paid_amount >= total_amount + $2 THEN 'SETTLED' ELSE 'PARTIAL' END,
              updated_at = now()
        WHERE id = $1`,
      [order.id, inserted.amount],
      db,
    )
    await notifyAdmins(
      { type: 'ORDER_UPDATED', title: `Kindness added · ${req.user!.name}`, body: `#${order.id.slice(-6)} · ${campaign.name} +${rupeesText(inserted.amount)}, refresh the invoice if you sent it`, orderId: order.id, customerId: req.user!.id, actorId: req.user!.id },
      db,
    )
    return inserted
  })
  ok(res, { id: row.id, campaignId: campaign.id, orderId: order.id, amount: row.amount, status: row.status, createdAt: row.created_at }, 201)
})
