import { randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { rename } from 'node:fs/promises'
import path from 'node:path'
import { Router } from 'express'
import multer from 'multer'
import { z } from 'zod'
import { canOpen, hashPassword, isSuperAdmin, requireUser } from '../auth.js'
import { config } from '../config.js'
import { checkUploadedImage } from '../imageType.js'
import { createAccountToken, OWNER_RESET_HOURS, resetUrl } from '../accountTokens.js'
import { one, query, tx } from '../db.js'
import { addDays, isValidDate, todayIST } from '../dates.js'
import { badRequest, conflict, forbidden, noContent, notFound, ok, parse } from '../http.js'
import { notify, notifyAdmins, rupeesText, shortDay } from '../notify.js'
import { rupeePrice } from '../money.js'
import { adminPincodesRouter } from './adminPincodes.js'
import { adminInvoicesRouter } from './adminInvoices.js'
import { adminGatewayRouter } from './adminGateway.js'
import { adminNotificationsRouter } from './adminNotifications.js'
import { adminOffersRouter } from './adminOffers.js'
import { adminOpsRouter } from './adminOps.js'
import { adminAccountsRouter } from './adminAccounts.js'
import { adminPurchasesRouter } from './adminPurchases.js'
import { adminStockRouter } from './adminStock.js'
import { adminCommunityRouter } from './adminCommunity.js'
import { adminRunnersRouter, noteDrop } from './adminRunners.js'
import { adminGate, adminStaffRouter, checkStaffPayment } from './adminStaff.js'
import { adminWorkRouter } from './adminWork.js'
import { workLog } from '../staffWork.js'
import { addCredit, rewardReferrer } from '../offers.js'
import { allergenList, nutritionSchema } from '../petFood.js'
import { fromPrice, readSizing, sizingSchema } from '../sizing.js'
import { addonsSchema, jsonList } from '../addons.js'
import { resumeDuePauses } from '../subscriptions.js'
import { adminPhotosRouter, checkCfRunnerShopStop, isCfRunnerOnly, requirePhoto } from './adminPhotos.js'
import { campaigns, imageUrl, mealPlans, orders, product, subscription } from '../serializers.js'
import { countsAsSaleSql, customerPhoneSql } from '../sqlBits.js'
import { pageMeta, productSeoSchema, seoSettings, seoSettingsSchema, slugSchema, uniqueSlug } from '../seo.js'

export const adminRouter = Router()
// Owners open everything; staff logins only the sections the owner gave them (see adminStaff.ts).
adminRouter.use(requireUser, adminGate, workLog)

// Who is signed in, and staff logins (owner only)
adminRouter.use(adminStaffRouter)

// Delivery areas / serviceable pincodes
adminRouter.use('/pincodes', adminPincodesRouter)
// Kitchen sheet, delivery run, payments, subscription calendar, sales, customer view, CSV export
adminRouter.use(adminOpsRouter)
// Coupons and referral settings
adminRouter.use(adminOffersRouter)
// Stock, purchasing and accounts (owner only)
adminRouter.use(adminStockRouter)
// Community dog food operations (separate from website orders).
adminRouter.use(adminCommunityRouter)
// Runner live location: runners send where they are, the owner sees the map.
adminRouter.use(adminRunnersRouter)
// Delivery photos (proof per stop, kept 30 days) and shared packed ticks.
adminRouter.use(adminPhotosRouter)
adminRouter.use(adminPurchasesRouter)
// Automatic attendance: a staff member's own days, and work ticks kept on the phone.
adminRouter.use(adminWorkRouter)
adminRouter.use(adminAccountsRouter)
// Invoices, invoice settings and the "Feed a community dog" price
adminRouter.use(adminInvoicesRouter)
// Online payment gateway keys and switch (super admin only)
adminRouter.use(adminGatewayRouter)
// The notification bell: every order and subscription update
adminRouter.use(adminNotificationsRouter)

const money = z.number().int('Amounts are whole paise').min(0)
const imagePath = z.string().trim().max(1000).nullable().optional()
/** A dish's photos in order; the first is the main one. */
const imageList = z
  .array(z.object({ url: z.string().trim().min(1).max(1000), alt: z.string().trim().max(300).default('') }).strict())
  .max(12, 'Up to 12 photos per dish')

/** Image links pointing at this API are stored as /storage/... so they survive a domain change. */
function storedImage(value: string | null | undefined) {
  if (!value) return null
  return value.startsWith(config.publicUrl) ? value.slice(config.publicUrl.length) : value
}

/** Photos to save (null = none), and the main image that goes with them. */
function storedImages(list: { url: string; alt: string }[] | null | undefined) {
  const images = (list ?? []).map((i) => ({ url: storedImage(i.url)!, alt: i.alt ?? '' }))
  return { images: images.length ? JSON.stringify(images) : null, main: images[0]?.url ?? null }
}

// ---- Dashboard ----

adminRouter.get('/stats', async (_req, res) => {
  const row = await one(`
    SELECT
      (SELECT COUNT(*) FROM users WHERE role = 'CUSTOMER')::int AS customers,
      (SELECT COUNT(*) FROM orders WHERE kind = 'FOOD')::int AS orders,
      (SELECT COUNT(*) FROM orders WHERE status = 'PENDING')::int AS pending_orders,
      (SELECT COUNT(*) FROM orders WHERE delivery_date = (now() AT TIME ZONE 'Asia/Kolkata')::date AND kind = 'FOOD' AND status <> 'CANCELLED')::int AS deliveries_today,
      ((SELECT COALESCE(SUM(o.total_amount - o.community_meals * o.community_meal_price), 0) FROM orders o WHERE ${countsAsSaleSql('o')})
        - (SELECT COALESCE(SUM(cc.amount), 0) FROM campaign_contributions cc JOIN orders o ON o.id = cc.order_id WHERE ${countsAsSaleSql('o')}))::bigint AS revenue,
      (SELECT COUNT(*) FROM subscriptions WHERE status = 'ACTIVE')::int AS active_subscriptions`)
  ok(res, {
    customers: row.customers,
    orders: row.orders,
    pendingOrders: row.pending_orders,
    deliveriesToday: row.deliveries_today,
    revenue: row.revenue,
    activeSubscriptions: row.active_subscriptions,
  })
})

// ---- Image upload ----

mkdirSync(path.join(config.uploadDir, 'uploads'), { recursive: true })
const upload = multer({
  storage: multer.diskStorage({
    destination: path.join(config.uploadDir, 'uploads'),
    // Saved without an extension first; it gets the one matching its real bytes once checked.
    filename: (_req, _file, cb) => cb(null, `${Date.now()}-${randomBytes(6).toString('hex')}.upload`),
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, /^image\/(jpeg|png|webp|avif|gif)$/.test(file.mimetype)),
})

const UPLOAD_HELP = 'Upload a JPG, PNG, WEBP, AVIF or GIF image (max 5 MB) in the "file" field.'

adminRouter.post('/uploads', upload.single('file'), async (req, res) => {
  if (!req.file) throw badRequest(UPLOAD_HELP)
  const ext = await checkUploadedImage(req.file.path)
  if (!ext) throw badRequest(`That file is not a real image. ${UPLOAD_HELP}`)
  const name = req.file.filename.replace(/\.upload$/, ext)
  await rename(req.file.path, path.join(path.dirname(req.file.path), name))
  const stored = `/storage/uploads/${name}`
  ok(res, { path: stored, url: imageUrl(stored) }, 201)
})

// ---- Products ----

const productSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(200),
  description: z.string().max(10000).default(''),
  price: rupeePrice(),
  imageUrl: imagePath,
  /** All photos in order (shown as a carousel). When sent, the first becomes imageUrl. */
  images: imageList.nullable().optional(),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().default(0),
  ingredients: z.array(z.string().trim().min(1).max(100)).max(40).default([]),
  allergens: allergenList.default([]),
  nutrition: nutritionSchema.default(null),
  benefits: z.string().max(2000).default(''),
  isCommunityMeal: z.boolean().default(false),
  dailyCapacity: z.number().int().min(1).max(100000).nullable().default(null),
  /** Sizes by dog weight, with prices and the recipe; null = one price for everyone. */
  sizing: sizingSchema.nullable().default(null),
  /** Add-on groups customers can pick (extra chicken...); null or [] = none. */
  addons: addonsSchema.nullable().default(null),
  /** Web address: nomnomtails.in/dish/<slug>. Empty = made from the name. */
  slug: z.union([slugSchema, z.literal('')]).optional(),
  /** What Google and link previews show for this dish. */
  seo: productSeoSchema.nullable().optional(),
})

/** A web address the owner typed, if no other dish uses it. */
async function freeSlug(slug: string, exceptId: string | null) {
  const taken = await one('SELECT name FROM products WHERE slug = $1 AND ($2::text IS NULL OR id <> $2)', [slug, exceptId])
  if (taken) throw conflict(`"${taken.name}" already uses this web address. Pick another.`, [{ path: 'slug', message: 'Already used by another dish' }])
  return slug
}

adminRouter.get('/products', async (_req, res) => {
  ok(res, (await query('SELECT * FROM products ORDER BY sort_order, created_at')).map((r) => product(r, { admin: true })))
})

adminRouter.post('/products', async (req, res) => {
  const p = parse(productSchema, req.body)
  const gallery = p.images?.length ? storedImages(p.images) : { images: null, main: storedImage(p.imageUrl) }
  const slug = p.slug ? await freeSlug(p.slug, null) : await uniqueSlug(p.name)
  const row = await one(
    `INSERT INTO products (name, description, price, image_url, images, is_active, sort_order, ingredients, allergens, nutrition, benefits, is_community_meal,
                           daily_capacity, sizing, addons, slug, seo)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING *`,
    [p.name, p.description, p.sizing ? fromPrice(p.sizing) : p.price, gallery.main, gallery.images, p.isActive, p.sortOrder, p.ingredients, p.allergens,
      p.nutrition, p.benefits, p.isCommunityMeal, p.dailyCapacity, p.sizing, jsonList(p.addons), slug, p.seo ? JSON.stringify(p.seo) : null],
  )
  ok(res, product(row, { admin: true }), 201)
})

adminRouter.patch('/products/:id', async (req, res) => {
  const current = await one('SELECT * FROM products WHERE id = $1', [req.params.id])
  if (!current) throw notFound('Product not found')
  // .partial() keeps the defaults, so drop keys the request didn't send before merging.
  const sent = parse(productSchema.partial(), req.body)
  const p = Object.fromEntries(Object.keys(req.body ?? {}).filter((k) => k in sent).map((k) => [k, (sent as any)[k]])) as typeof sent
  const sizing = p.sizing === undefined ? readSizing(current.sizing) : p.sizing
  // Photos: a new list replaces the gallery (its first photo is the main image). Older admin builds
  // send only imageUrl: that changes the main image and drops a gallery it no longer starts.
  // Web address: a new one must be free; empty makes one from the name; dishes without one get one.
  const slug = p.slug ? await freeSlug(p.slug, current.id) : p.slug === '' || !current.slug ? await uniqueSlug(p.name ?? current.name, current.id) : current.slug
  let gallery = { images: current.images == null ? null : JSON.stringify(current.images), main: current.image_url as string | null }
  if (p.images !== undefined) gallery = storedImages(p.images)
  else if (p.imageUrl !== undefined) {
    const main = storedImage(p.imageUrl)
    gallery = { images: main && main === current.image_url ? gallery.images : null, main }
  }
  const row = await one(
    `UPDATE products SET name=$2, description=$3, price=$4, image_url=$5, is_active=$6, sort_order=$7,
            ingredients=$8, allergens=$9, nutrition=$10, benefits=$11, is_community_meal=$12, daily_capacity=$13, sizing=$14, addons=$15,
            images=$16, slug=$17, seo=$18, updated_at=now()
      WHERE id = $1 RETURNING *`,
    [
      current.id,
      p.name ?? current.name,
      p.description ?? current.description,
      // A sized dish's menu price is always its cheapest day.
      sizing ? fromPrice(sizing) : (p.price ?? current.price),
      gallery.main,
      p.isActive ?? current.is_active,
      p.sortOrder ?? current.sort_order,
      p.ingredients ?? current.ingredients,
      p.allergens ?? current.allergens,
      p.nutrition === undefined ? current.nutrition : p.nutrition,
      p.benefits ?? current.benefits,
      p.isCommunityMeal ?? current.is_community_meal,
      p.dailyCapacity === undefined ? current.daily_capacity : p.dailyCapacity,
      sizing,
      jsonList(p.addons === undefined ? current.addons : p.addons),
      gallery.images,
      slug,
      p.seo === undefined ? (current.seo == null ? null : JSON.stringify(current.seo)) : p.seo ? JSON.stringify(p.seo) : null,
    ],
  )
  ok(res, product(row, { admin: true }))
})

/** Products that were ordered or are part of a meal plan are hidden instead of deleted, so history and plans stay intact. */
adminRouter.delete('/products/:id', async (req, res) => {
  const used = await one(
    `SELECT 1 FROM order_items WHERE product_id = $1 UNION ALL SELECT 1 FROM meal_plan_items WHERE product_id = $1
     UNION ALL SELECT 1 FROM subscriptions WHERE product_id = $1 LIMIT 1`,
    [req.params.id],
  )
  if (used) {
    await query('UPDATE products SET is_active = FALSE, updated_at = now() WHERE id = $1', [req.params.id])
  } else {
    const row = await one('DELETE FROM products WHERE id = $1 RETURNING id', [req.params.id])
    if (!row) throw notFound('Product not found')
  }
  noContent(res)
})

// ---- Meal plans ----

const mealPlanSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(200),
  description: z.string().max(20000).default(''),
  price: rupeePrice(),
  imageUrl: imagePath,
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().default(0),
  dishIds: z.array(z.string().min(1)).max(50).default([]),
})

async function setPlanDishes(planId: string, dishIds: string[], db: any) {
  await query('DELETE FROM meal_plan_items WHERE meal_plan_id = $1', [planId], db)
  const unique = [...new Set(dishIds)]
  if (unique.length) {
    const found = await query('SELECT id FROM products WHERE id = ANY($1)', [unique], db)
    if (found.length !== unique.length) throw badRequest('One of the chosen products does not exist.')
  }
  for (const [i, id] of unique.entries()) {
    await query('INSERT INTO meal_plan_items (meal_plan_id, product_id, sort_order) VALUES ($1, $2, $3)', [planId, id, i], db)
  }
}

adminRouter.get('/meal-plans', async (_req, res) => ok(res, await mealPlans('')))

adminRouter.post('/meal-plans', async (req, res) => {
  const m = parse(mealPlanSchema, req.body)
  const id = await tx(async (db) => {
    const row = await one(
      'INSERT INTO meal_plans (name, description, price, image_url, is_active, sort_order) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
      [m.name, m.description, m.price, storedImage(m.imageUrl), m.isActive, m.sortOrder],
      db,
    )
    await setPlanDishes(row.id, m.dishIds, db)
    return row.id
  })
  ok(res, (await mealPlans('WHERE id = $1', [id]))[0], 201)
})

adminRouter.patch('/meal-plans/:id', async (req, res) => {
  const current = await one('SELECT * FROM meal_plans WHERE id = $1', [req.params.id])
  if (!current) throw notFound('Meal plan not found')
  const m = parse(mealPlanSchema.partial(), req.body)
  await tx(async (db) => {
    await query(
      `UPDATE meal_plans SET name=$2, description=$3, price=$4, image_url=$5, is_active=$6, sort_order=$7, updated_at=now() WHERE id=$1`,
      [
        current.id,
        m.name ?? current.name,
        m.description ?? current.description,
        m.price ?? current.price,
        m.imageUrl === undefined ? current.image_url : storedImage(m.imageUrl),
        m.isActive ?? current.is_active,
        m.sortOrder ?? current.sort_order,
      ],
      db,
    )
    if (m.dishIds) await setPlanDishes(current.id, m.dishIds, db)
  })
  ok(res, (await mealPlans('WHERE id = $1', [current.id]))[0])
})

adminRouter.delete('/meal-plans/:id', async (req, res) => {
  const used = await one('SELECT 1 FROM subscriptions WHERE meal_plan_id = $1 LIMIT 1', [req.params.id])
  if (used) {
    await query('UPDATE meal_plans SET is_active = FALSE, updated_at = now() WHERE id = $1', [req.params.id])
  } else {
    const row = await one('DELETE FROM meal_plans WHERE id = $1 RETURNING id', [req.params.id])
    if (!row) throw notFound('Meal plan not found')
  }
  noContent(res)
})

// Delivery time slots are switched off, so there are no admin endpoints for them any more.
// The time_slots rows are kept in the database untouched.

// ---- Orders ----

const ORDER_STATUSES = ['PENDING', 'CONFIRMED', 'READY_FOR_DELIVERY', 'IN_DELIVERY', 'DELIVERED', 'CANCELLED'] as const
const statusMessages: Record<string, [string, string]> = {
  CONFIRMED: ['Order confirmed', 'Your order is confirmed and will be cooked fresh.'],
  READY_FOR_DELIVERY: ['Order is ready', 'Your order is packed and ready for delivery.'],
  IN_DELIVERY: ['On the way', 'Your order is out for delivery.'],
  DELIVERED: ['Delivered', 'Your order was delivered. Thank you for feeding with kindness!'],
  CANCELLED: ['Order cancelled', 'Your order was cancelled. Contact us if this is unexpected.'],
}

const SPONSORSHIP_STATUS_TITLES: Record<string, string> = {
  PENDING: 'Sponsorship reopened',
  DELIVERED: 'Sponsorship paid',
  CANCELLED: 'Sponsorship cancelled',
}

const ORDER_STATUS_TITLES: Record<string, string> = {
  PENDING: 'Order reopened',
  CONFIRMED: 'Order confirmed',
  READY_FOR_DELIVERY: 'Order ready',
  IN_DELIVERY: 'Out for delivery',
  DELIVERED: 'Order delivered',
  CANCELLED: 'Order cancelled',
}
/** What a sponsor is told: a sponsorship is never cooked or delivered to them, so it is only paid (done) or cancelled. */
const sponsorshipMessages: Record<string, [string, string]> = {
  DELIVERED: ['Thank you for feeding streeties!', 'Your payment is in. Your sponsored meals go to our feeders across North Bengaluru.'],
  CANCELLED: ['Sponsorship cancelled', 'Your meal sponsorship was cancelled. Contact us if this is unexpected.'],
}

/** New, or cancelled: not confirmed (so not cooked). Leaving these needs full payment. */
const isOpenStatus = (s: string) => s === 'PENDING' || s === 'CANCELLED'

adminRouter.get('/orders', async (req, res) => {
  const q = parse(
    z.object({
      status: z.enum(ORDER_STATUSES).optional(),
      /** FOOD or SPONSORSHIP (meals sponsored for streeties); both when left out. */
      kind: z.enum(['FOOD', 'SPONSORSHIP']).optional(),
      from: z.string().refine(isValidDate).optional(),
      to: z.string().refine(isValidDate).optional(),
      search: z.string().max(100).optional(),
      limit: z.coerce.number().int().min(1).max(500).default(100),
      offset: z.coerce.number().int().min(0).default(0),
    }),
    req.query,
  )
  const where: string[] = []
  const params: unknown[] = []
  if (q.status) where.push(`o.status = $${params.push(q.status)}`)
  if (q.kind) where.push(`o.kind = $${params.push(q.kind)}`)
  if (q.from) where.push(`o.delivery_date >= $${params.push(q.from)}`)
  if (q.to) where.push(`o.delivery_date <= $${params.push(q.to)}`)
  if (q.search) {
    const n = params.push(`%${q.search.toLowerCase()}%`)
    where.push(`(lower(u.name) LIKE $${n} OR lower(u.email) LIKE $${n} OR o.id LIKE $${n} OR COALESCE(u.phone,'') LIKE $${n} OR COALESCE(o.address->>'phone','') LIKE $${n})`)
  }
  const extra = `LIMIT $${params.push(q.limit)} OFFSET $${params.push(q.offset)}`
  ok(res, await orders(where.length ? `WHERE ${where.join(' AND ')}` : '', params, extra))
})

adminRouter.patch('/orders/:id', async (req, res) => {
  const body = parse(
    z.object({
      status: z.enum(ORDER_STATUSES).optional(),
      adminNote: z.string().max(2000).nullable().optional(),
      paidAmount: money.optional(),
      paymentMethod: z.enum(['CASH', 'ONLINE', 'UPI']).nullable().optional(),
    }),
    req.body,
  )
  await tx(async (db) => {
    // Lock the order so a kindness contribution added at the same moment can't change its total under us.
    const current = await one('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [req.params.id], db)
    if (!current) throw notFound('Order not found')
    // Delivery-only staff: mark on the way / delivered and record money collected, nothing else.
    if (!canOpen(req.user!, 'orders')) {
      if (body.adminNote !== undefined) throw forbidden('Only the Orders section can change notes.')
      if (body.status && !['IN_DELIVERY', 'DELIVERED'].includes(body.status)) throw forbidden('From the delivery run you can only mark On the way or Delivered.')
      if (current.status === 'CANCELLED') throw forbidden('This order was cancelled.')
    }
    // Community runners carry shop orders on their own route but never handle money (Dipak, 2026-12-15).
    if (isCfRunnerOnly(req)) {
      if (body.paidAmount !== undefined || body.paymentMethod !== undefined) throw forbidden("Runners don't record money. The office records payments.")
      await checkCfRunnerShopStop(req, 'order', current.id, current.delivery_date)
    }
    if (body.status === 'DELIVERED' && current.status !== 'DELIVERED') await requirePhoto(req, 'order', current.id, null)
    checkStaffPayment(req, current.paid_amount, body.paidAmount)
    let total = current.total_amount
    let creditUsed = current.credit_used
    // Cancelling gives back any credit the customer spent on the order; it then owes the full amount if reopened.
    if (body.status === 'CANCELLED' && current.status !== 'CANCELLED' && creditUsed > 0) {
      await addCredit(current.user_id, creditUsed, 'Order cancelled, credit returned', current.id, db)
      total += creditUsed
      creditUsed = 0
    }
    const paid = body.paidAmount ?? current.paid_amount
    // An extra zero typed by mistake would show money that never came in: record at most the order total.
    if (body.paidAmount !== undefined && body.paidAmount > total && body.paidAmount > current.paid_amount) {
      throw badRequest(`This order comes to ${rupeesText(total)}. The amount received can't be more than that.`, [{ path: 'paidAmount', message: 'More than the order total' }])
    }
    const paymentStatus = paid >= total ? 'SETTLED' : paid <= 0 ? 'UNSETTLED' : 'PARTIAL'
    const method = body.paymentMethod === undefined ? current.payment_method : body.paymentMethod
    const sponsorship = current.kind === 'SPONSORSHIP'
    let nextStatus: string = body.status ?? current.status
    // A sponsorship has no kitchen or delivery steps: confirming it (once paid) marks it done.
    if (sponsorship && ['CONFIRMED', 'READY_FOR_DELIVERY', 'IN_DELIVERY'].includes(nextStatus)) nextStatus = 'DELIVERED'
    // A new (or reopened) order is confirmed, cooked and delivered only once it's paid in full.
    if (nextStatus !== current.status && isOpenStatus(current.status) && !isOpenStatus(nextStatus) && paymentStatus !== 'SETTLED') {
      throw badRequest(`This order isn't paid yet. Record the full ${rupeesText(total)} first, or tap "Paid · confirm" once the money is in.`)
    }
    await query(
      `UPDATE orders SET status = $2, admin_note = $3, paid_amount = $4, payment_status = $5, payment_method = $6,
              total_amount = $7, credit_used = $8, updated_at = now()
        WHERE id = $1`,
      [current.id, nextStatus, body.adminNote === undefined ? current.admin_note : body.adminNote, paid, paymentStatus, method, total, creditUsed],
      db,
    )
    // Keep a dated record of every change in what was collected, for the payment tracker.
    if (paid !== current.paid_amount) {
      await query('INSERT INTO payments (order_id, amount, method, recorded_by) VALUES ($1, $2, $3, $4)', [current.id, paid - current.paid_amount, method, req.user!.id], db)
    }
    // Referral rewards are for a friend's first food order, not a sponsorship.
    if (!sponsorship && paymentStatus === 'SETTLED' && current.payment_status !== 'SETTLED' && nextStatus !== 'CANCELLED') {
      await rewardReferrer(current.user_id, current.id, db)
    }
    const messages = sponsorship ? sponsorshipMessages : statusMessages
    if (nextStatus !== current.status && messages[nextStatus]) {
      const [title, text] = messages[nextStatus]
      await notify(current.user_id, sponsorship ? `SPONSORSHIP_${nextStatus}` : `ORDER_${nextStatus}`, title, text, db)
    }
    // Tell the admin app about the change (status and/or money), whoever made it.
    const who = await one('SELECT name FROM users WHERE id = $1', [current.user_id], db)
    const label = sponsorship
      ? `#${current.id.slice(-6)} · ${current.community_meals} streetie meals sponsored`
      : `#${current.id.slice(-6)} for ${shortDay(current.delivery_date)}`
    const statusChanged = nextStatus !== current.status
    if (statusChanged || paid !== current.paid_amount) {
      const money = paid !== current.paid_amount ? `${rupeesText(paid)} of ${rupeesText(total)} received${method ? ` by ${method}` : ''}` : ''
      await notifyAdmins(
        {
          type: statusChanged ? `ORDER_${nextStatus}` : 'ORDER_PAYMENT',
          title: `${statusChanged ? (sponsorship ? SPONSORSHIP_STATUS_TITLES[nextStatus] : ORDER_STATUS_TITLES[nextStatus]) : 'Payment recorded'} · ${who?.name ?? 'Customer'}`,
          body: [label, money].filter(Boolean).join(' · '),
          area: sponsorship ? 'orders' : !statusChanged || ['IN_DELIVERY', 'DELIVERED'].includes(nextStatus) ? 'delivery' : 'orders',
          orderId: current.id,
          customerId: current.user_id,
          actorId: req.user!.id,
        },
        db,
      )
    }
    // A runner ticked this drop: note it (and where they were) for the owner's runner map.
    if (statusChanged && nextStatus === 'DELIVERED' && !sponsorship) await noteDrop(req.user!, who?.name ?? 'Customer', db)
    // Kindness contributions added to this order count once it is paid, and fail if it is cancelled.
    const contribution = nextStatus === 'CANCELLED' ? 'FAILED' : paymentStatus === 'SETTLED' ? 'SUCCESS' : 'PENDING'
    await query('UPDATE campaign_contributions SET status = $2 WHERE order_id = $1', [current.id, contribution], db)
  })
  ok(res, (await orders('WHERE o.id = $1', [req.params.id]))[0])
})

// ---- Subscriptions ----

const statusLabelText = (s: string) => ({ PENDING: 'awaiting payment', ACTIVE: 'active', PAUSED: 'paused', CANCELLED: 'cancelled', EXPIRED: 'ended' })[s] ?? s.toLowerCase()
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000)

adminRouter.get('/subscriptions', async (req, res) => {
  await resumeDuePauses()
  const status = typeof req.query.status === 'string' ? req.query.status : undefined
  const rows = await query(
    `SELECT s.*, COALESCE(s.plan_name, m.name) AS meal_plan_name, u.name AS user_name, u.email AS user_email,
            COALESCE(NULLIF(u.phone, ''), (SELECT a.phone FROM addresses a WHERE a.user_id = s.user_id ORDER BY a.updated_at DESC LIMIT 1)) AS user_phone,
            inv.number AS invoice_number, inv.sent_at AS invoice_sent_at
       FROM subscriptions s LEFT JOIN meal_plans m ON m.id = s.meal_plan_id JOIN users u ON u.id = s.user_id
       LEFT JOIN invoices inv ON inv.subscription_id = s.id
      ${status ? 'WHERE s.status = $1' : ''} ORDER BY s.created_at DESC LIMIT 500`,
    status ? [status] : [],
  )
  ok(res, rows.map(subscription))
})

adminRouter.patch('/subscriptions/:id', async (req, res) => {
  const body = parse(
    z.object({
      status: z.enum(['PENDING', 'ACTIVE', 'PAUSED', 'CANCELLED', 'EXPIRED']).optional(),
      endDate: z.string().refine(isValidDate).optional(),
      isAutoRenew: z.boolean().optional(),
      paidAmount: money.optional(),
      paymentMethod: z.enum(['CASH', 'ONLINE', 'UPI']).nullable().optional(),
    }),
    req.body,
  )
  const row = await tx(async (db) => {
    const current = await one('SELECT * FROM subscriptions WHERE id = $1 FOR UPDATE', [req.params.id], db)
    if (!current) throw notFound('Subscription not found')
    // Staff reach this only from the delivery run, to record money collected.
    if (req.user!.role !== 'ADMIN' && (body.status !== undefined || body.endDate !== undefined || body.isAutoRenew !== undefined)) {
      throw forbidden('Only the owner can change a subscription.')
    }
    checkStaffPayment(req, current.paid_amount, body.paidAmount)
    const paid = body.paidAmount ?? current.paid_amount
    if (body.paidAmount !== undefined && body.paidAmount > current.price && body.paidAmount > current.paid_amount) {
      throw badRequest(`This plan costs ${rupeesText(current.price)}. The amount received can't be more than that.`, [{ path: 'paidAmount', message: 'More than the plan price' }])
    }
    const method = body.paymentMethod === undefined ? current.payment_method : body.paymentMethod
    const paymentStatus = paid >= current.price ? 'SETTLED' : paid <= 0 ? 'UNSETTLED' : 'PARTIAL'
    // The owner recording the full amount on a new plan starts it, the same as "Paid · start plan".
    const autoStart = body.status === undefined && current.status === 'PENDING' && paymentStatus === 'SETTLED' && req.user!.role === 'ADMIN'
    const nextStatus = autoStart ? 'ACTIVE' : (body.status ?? current.status)
    let startDate = current.start_date
    let endDate = body.endDate ?? current.end_date
    // A new plan waits for payment, like an order: it starts only once it's paid in full.
    const activating = current.status === 'PENDING' && nextStatus === 'ACTIVE'
    if (activating) {
      if (paymentStatus !== 'SETTLED') {
        throw badRequest(`This plan isn't paid yet. Record the full ${rupeesText(current.price)} first, then start it.`)
      }
      // Paid after the chosen start day: move the whole plan so the customer still gets every day they paid for.
      const tomorrow = addDays(todayIST(), 1)
      if (startDate < tomorrow) {
        const late = daysBetween(startDate, tomorrow)
        startDate = tomorrow
        if (body.endDate === undefined) endDate = addDays(current.end_date, late)
      }
    }
    if (endDate < startDate) throw badRequest('The end date is before the start date.')
    const updated = await one(
      `UPDATE subscriptions SET status=$2, start_date=$3, end_date=$4, is_auto_renew=$5, paid_amount=$6, payment_status=$7, payment_method=$8, updated_at=now()
        WHERE id=$1 RETURNING *`,
      [current.id, nextStatus, startDate, endDate, body.isAutoRenew ?? current.is_auto_renew, paid, paymentStatus, method],
      db,
    )
    if (paid !== current.paid_amount) {
      await query('INSERT INTO payments (subscription_id, amount, method, recorded_by) VALUES ($1, $2, $3, $4)', [current.id, paid - current.paid_amount, method, req.user!.id], db)
    }
    if (nextStatus !== current.status || paid !== current.paid_amount) {
      const who = await one('SELECT name FROM users WHERE id = $1', [current.user_id], db)
      const statusChanged = nextStatus !== current.status
      await notifyAdmins(
        {
          type: statusChanged ? `SUBSCRIPTION_${nextStatus}` : 'SUBSCRIPTION_PAYMENT',
          title: `${statusChanged ? (activating ? 'Plan paid and started' : `Plan ${statusLabelText(nextStatus)}`) : 'Plan payment recorded'} · ${who?.name ?? 'Customer'}`,
          body: [
            current.plan_name ?? 'Meal plan',
            activating ? `from ${shortDay(startDate)} to ${shortDay(endDate)}` : '',
            paid !== current.paid_amount ? `${rupeesText(paid)} of ${rupeesText(current.price)} received` : '',
          ].filter(Boolean).join(' · '),
          area: statusChanged ? 'owner' : 'delivery',
          subscriptionId: current.id,
          customerId: current.user_id,
          actorId: req.user!.id,
        },
        db,
      )
    }
    return { current, updated: updated! }
  })
  const current = row.current
  const newStatus = row.updated.status
  if (newStatus !== current.status) {
    if (newStatus === 'ACTIVE' && current.status === 'PENDING') {
      const u = row.updated
      await notify(current.user_id, 'SUBSCRIPTION_ACTIVE', 'Payment received, plan confirmed', `Thank you! Your meal plan is confirmed. Fresh meals start on ${shortDay(u.start_date)} and run until ${shortDay(u.end_date)}.`)
    } else {
      await notify(current.user_id, `SUBSCRIPTION_${newStatus}`, 'Subscription updated', `Your subscription is now ${statusLabelText(newStatus)}.`)
    }
  }
  ok(res, subscription(row.updated))
})

// ---- Kindness campaigns ----

const campaignSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(200),
  description: z.string().max(5000).default(''),
  imageUrl: imagePath,
  costAmount: rupeePrice(),
  isActive: z.boolean().default(true),
})

adminRouter.get('/campaigns', async (_req, res) => ok(res, await campaigns('')))

adminRouter.post('/campaigns', async (req, res) => {
  const c = parse(campaignSchema, req.body)
  const row = await one('INSERT INTO campaigns (name, description, image_url, cost_amount, is_active) VALUES ($1,$2,$3,$4,$5) RETURNING id', [
    c.name,
    c.description,
    storedImage(c.imageUrl),
    c.costAmount,
    c.isActive,
  ])
  ok(res, (await campaigns('WHERE c.id = $1', [row.id]))[0], 201)
})

adminRouter.patch('/campaigns/:id', async (req, res) => {
  const current = await one('SELECT * FROM campaigns WHERE id = $1', [req.params.id])
  if (!current) throw notFound('Campaign not found')
  const c = parse(campaignSchema.partial(), req.body)
  await query('UPDATE campaigns SET name=$2, description=$3, image_url=$4, cost_amount=$5, is_active=$6, updated_at=now() WHERE id=$1', [
    current.id,
    c.name ?? current.name,
    c.description ?? current.description,
    c.imageUrl === undefined ? current.image_url : storedImage(c.imageUrl),
    c.costAmount ?? current.cost_amount,
    c.isActive ?? current.is_active,
  ])
  ok(res, (await campaigns('WHERE c.id = $1', [current.id]))[0])
})

adminRouter.delete('/campaigns/:id', async (req, res) => {
  await query('UPDATE campaigns SET is_active = FALSE, updated_at = now() WHERE id = $1', [req.params.id])
  noContent(res)
})

// ---- Customers and staff ----

adminRouter.get('/users', async (req, res) => {
  const search = typeof req.query.search === 'string' ? `%${req.query.search.toLowerCase()}%` : null
  const rows = await query(
    `SELECT u.id, u.name, u.email, ${customerPhoneSql('u')} AS phone, u.role, u.is_loyalty, u.is_active, u.created_at,
            (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id AND o.kind = 'FOOD')::int AS order_count,
            (SELECT COALESCE(SUM(total_amount),0) FROM orders o WHERE o.user_id = u.id AND ${countsAsSaleSql('o')})::bigint AS total_spent
       FROM users u
      ${search ? `WHERE lower(u.name) LIKE $1 OR lower(u.email) LIKE $1 OR COALESCE(${customerPhoneSql('u')}, '') LIKE $1` : ''}
      ORDER BY u.created_at DESC LIMIT 500`,
    search ? [search] : [],
  )
  ok(
    res,
    rows.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      phone: u.phone,
      role: u.role,
      isLoyalty: u.is_loyalty,
      isActive: u.is_active,
      createdAt: u.created_at,
      orderCount: u.order_count,
      totalSpent: u.total_spent,
    })),
  )
})

adminRouter.patch('/users/:id', async (req, res) => {
  const body = parse(
    z.object({
      role: z.enum(['CUSTOMER', 'ADMIN']).optional(),
      isLoyalty: z.boolean().optional(),
      isActive: z.boolean().optional(),
      adminNote: z.string().max(4000).optional(),
    }),
    req.body,
  )
  if (req.params.id === req.user!.id && (body.role === 'CUSTOMER' || body.isActive === false)) throw badRequest('You cannot remove your own admin access.')
  const target = await one('SELECT role, is_super_admin FROM users WHERE id = $1', [req.params.id])
  if (!target) throw notFound('User not found')
  // Who can sign in to the admin app is the super admin's call (on the Staff logins page).
  const changesAccess = (body.role !== undefined && body.role !== target.role) || (body.isActive !== undefined && target.role !== 'CUSTOMER')
  if (changesAccess && !isSuperAdmin(req.user)) throw forbidden('Only the super admin can change logins and access.')
  if (target.is_super_admin && (body.role === 'CUSTOMER' || body.isActive === false)) throw forbidden("The super admin's own access can't be changed or switched off.")
  const row = await one(
    `UPDATE users SET role = COALESCE($2, role), is_loyalty = COALESCE($3, is_loyalty), is_active = COALESCE($4, is_active),
            admin_note = COALESCE($5, admin_note), updated_at = now()
      WHERE id = $1 RETURNING id, role, is_loyalty, is_active, admin_note`,
    [req.params.id, body.role ?? null, body.isLoyalty ?? null, body.isActive ?? null, body.adminNote ?? null],
  )
  if (!row) throw notFound('User not found')
  ok(res, { id: row.id, role: row.role, isLoyalty: row.is_loyalty, isActive: row.is_active, adminNote: row.admin_note })
})

/** Creates a staff account, or a customer on their behalf (e.g. a phone order). */
adminRouter.post('/users', async (req, res) => {
  const body = parse(
    z.object({
      name: z.string().trim().min(1).max(100),
      email: z.string().trim().toLowerCase().email(),
      password: z.string().min(8).max(200),
      role: z.enum(['CUSTOMER', 'ADMIN']).default('CUSTOMER'),
    }),
    req.body,
  )
  if (body.role === 'ADMIN' && !isSuperAdmin(req.user)) throw forbidden('Only the super admin can add owner logins.')
  const taken = await one('SELECT id FROM users WHERE lower(email) = $1', [body.email])
  if (taken) throw conflict('An account with this email already exists.')
  const row = await one('INSERT INTO users (name, email, password_hash, role) VALUES ($1,$2,$3,$4) RETURNING id, name, email, role', [
    body.name,
    body.email,
    await hashPassword(body.password),
    body.role,
  ])
  ok(res, row, 201)
})

/**
 * A one-time password reset link (24 hours) for the owner to send the customer on WhatsApp, for when
 * email isn't set up or didn't arrive. Owner logins only; links for owner or staff logins need the super admin.
 */
adminRouter.post('/users/:id/reset-link', async (req, res) => {
  const target = await one('SELECT id, name, email, phone, role, is_active FROM users WHERE id = $1', [req.params.id])
  if (!target) throw notFound('User not found')
  if (!target.is_active) throw badRequest('This account is switched off. Switch it on first.')
  if (target.role !== 'CUSTOMER' && !isSuperAdmin(req.user)) throw forbidden('Only the super admin can make reset links for owner and staff logins.')
  const token = await tx((db) => createAccountToken(target, 'RESET', OWNER_RESET_HOURS * 3_600_000, req.user!.id, db))
  ok(res, { url: resetUrl(token), hours: OWNER_RESET_HOURS, name: target.name, phone: target.phone }, 201)
})

// ---- Notifications to customers ----

adminRouter.post('/notifications', async (req, res) => {
  const body = parse(
    z.object({
      title: z.string().trim().min(1).max(120),
      body: z.string().trim().min(1).max(1000),
      userId: z.string().optional(), // leave out to send to every customer
    }),
    req.body,
  )
  const rows = await query(
    `INSERT INTO notifications (user_id, type, title, body)
     SELECT id, 'ANNOUNCEMENT', $1, $2 FROM users WHERE ${body.userId ? 'id = $3' : "role = 'CUSTOMER'"} RETURNING id`,
    body.userId ? [body.title, body.body, body.userId] : [body.title, body.body],
  )
  ok(res, { sent: rows.length }, 201)
})

// ---- SEO & sharing ----

adminRouter.get('/seo-settings', async (_req, res) => {
  ok(res, await seoSettings())
})

adminRouter.put('/seo-settings', async (req, res) => {
  const value = parse(seoSettingsSchema, req.body)
  await query(
    `INSERT INTO settings (key, value) VALUES ('seo', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [JSON.stringify(value)],
  )
  ok(res, value)
})

/** What a page would show in Google and link previews, for the previews in admin. */
adminRouter.get('/seo-preview', async (req, res) => {
  ok(res, await pageMeta(req.query.path))
})
