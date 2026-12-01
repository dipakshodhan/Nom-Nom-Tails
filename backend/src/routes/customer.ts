import { Router } from 'express'
import { z } from 'zod'
import { requireUser } from '../auth.js'
import { one, query, tx } from '../db.js'
import { isValidDate, monthsBetween, todayIST } from '../dates.js'
import { badRequest, notFound, ok, parse } from '../http.js'
import { notify } from '../notify.js'
import { assertDeliverable } from '../pincodes.js'
import { campaigns, orders, subscription, timeSlot } from '../serializers.js'

export const customerRouter = Router()
customerRouter.use(requireUser)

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
  ok(res, await orders('WHERE o.user_id = $1', [req.user!.id]))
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
          }),
        )
        .min(1, 'Your cart is empty')
        .max(50),
      deliveryDate: date,
      addressId: z.string().min(1, 'Choose a delivery address'),
      timeSlotId: z.string().optional(), // ignored: slots are switched off
    }),
    req.body,
  )
  const userId = req.user!.id
  if (body.deliveryDate < todayIST()) throw badRequest('The delivery date is in the past.', [{ path: 'deliveryDate', message: 'Pick a future date' }])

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
      return { p, kind: i.dishId ? 'dish' : 'product', quantity: i.quantity }
    })
    const total = lines.reduce((sum, l) => sum + l.p.price * l.quantity, 0)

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
      `INSERT INTO orders (user_id, delivery_date, address_id, address, total_amount)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [userId, body.deliveryDate, addr.id, addressCopy, total],
      db,
    )
    for (const l of lines) {
      await query(
        `INSERT INTO order_items (order_id, product_id, kind, name, description, price, image_url, quantity)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [order!.id, l.p.id, l.kind, l.p.name, l.p.description, l.p.price, l.p.image_url, l.quantity],
        db,
      )
    }
    const when = new Date(`${body.deliveryDate}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
    await notify(userId, 'ORDER_PLACED', 'Order placed', `We've received your order for ${when}.`, db)
    return (await orders('WHERE o.id = $1', [order!.id], '', db))[0]
  })
  ok(res, created, 201)
})

// ---- Subscriptions ----

customerRouter.get('/subscriptions', async (req, res) => {
  const rows = await query(
    `SELECT s.*, m.name AS meal_plan_name FROM subscriptions s JOIN meal_plans m ON m.id = s.meal_plan_id
      WHERE s.user_id = $1 ORDER BY s.created_at DESC`,
    [req.user!.id],
  )
  ok(res, rows.map(subscription))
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
  if (body.startDate < todayIST()) throw badRequest('The start date is in the past.')
  const plan = await one('SELECT * FROM meal_plans WHERE id = $1 AND is_active', [body.mealPlanId])
  if (!plan) throw notFound('This meal plan is no longer available.')
  let deliveryDay = body.deliveryDay ?? null
  if (!deliveryDay && body.timeSlotId) {
    deliveryDay = (await one('SELECT day FROM time_slots WHERE id = $1', [body.timeSlotId]))?.day ?? null
  }
  if (!deliveryDay) throw badRequest('Choose a delivery day.', [{ path: 'deliveryDay', message: 'Choose a delivery day' }])
  const row = await tx(async (db) => {
    const s = await one(
      `INSERT INTO subscriptions (user_id, meal_plan_id, delivery_day, start_date, end_date, is_auto_renew, price, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'ACTIVE') RETURNING *`,
      [req.user!.id, plan.id, deliveryDay, body.startDate, body.endDate, body.isAutoRenew, plan.price * monthsBetween(body.startDate, body.endDate)],
      db,
    )
    await notify(req.user!.id, 'SUBSCRIPTION_CREATED', 'Subscription started', `Your ${plan.name} subscription starts on ${body.startDate}.`, db)
    return s
  })
  ok(res, subscription({ ...row, meal_plan_name: plan.name }), 201)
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
    `SELECT id FROM orders WHERE user_id = $1 AND status <> 'CANCELLED' AND created_at > now() - interval '30 minutes'
      ORDER BY created_at DESC LIMIT 1`,
    [req.user!.id],
  )
  if (!order) throw badRequest('Add a contribution while placing an order.')
  const row = await tx(async (db) => {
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
    return inserted
  })
  ok(res, { id: row.id, campaignId: campaign.id, orderId: order.id, amount: row.amount, status: row.status, createdAt: row.created_at }, 201)
})
