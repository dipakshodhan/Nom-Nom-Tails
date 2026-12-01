import { randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { Router } from 'express'
import multer from 'multer'
import { z } from 'zod'
import { hashPassword, requireAdmin, requireUser } from '../auth.js'
import { config } from '../config.js'
import { one, query, tx } from '../db.js'
import { isValidDate } from '../dates.js'
import { badRequest, conflict, noContent, notFound, ok, parse } from '../http.js'
import { notify } from '../notify.js'
import { adminPincodesRouter } from './adminPincodes.js'
import { campaigns, imageUrl, mealPlans, orders, product, subscription, timeSlot } from '../serializers.js'

export const adminRouter = Router()
adminRouter.use(requireUser, requireAdmin)

// Delivery areas / serviceable pincodes
adminRouter.use('/pincodes', adminPincodesRouter)

const money = z.number().int('Amounts are whole paise').min(0)
const imagePath = z.string().trim().max(1000).nullable().optional()

/** Image links pointing at this API are stored as /storage/... so they survive a domain change. */
function storedImage(value: string | null | undefined) {
  if (!value) return null
  return value.startsWith(config.publicUrl) ? value.slice(config.publicUrl.length) : value
}

// ---- Dashboard ----

adminRouter.get('/stats', async (_req, res) => {
  const row = await one(`
    SELECT
      (SELECT COUNT(*) FROM users WHERE role = 'CUSTOMER')::int AS customers,
      (SELECT COUNT(*) FROM orders)::int AS orders,
      (SELECT COUNT(*) FROM orders WHERE status = 'PENDING')::int AS pending_orders,
      (SELECT COUNT(*) FROM orders WHERE delivery_date = (now() AT TIME ZONE 'Asia/Kolkata')::date AND status <> 'CANCELLED')::int AS deliveries_today,
      ((SELECT COALESCE(SUM(total_amount), 0) FROM orders WHERE status <> 'CANCELLED')
        - (SELECT COALESCE(SUM(cc.amount), 0) FROM campaign_contributions cc JOIN orders o ON o.id = cc.order_id WHERE o.status <> 'CANCELLED'))::bigint AS revenue,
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
    filename: (_req, file, cb) => {
      const ext = (path.extname(file.originalname) || '.jpg').toLowerCase().replace(/[^.a-z0-9]/g, '')
      cb(null, `${Date.now()}-${randomBytes(6).toString('hex')}${ext}`)
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, /^image\/(jpeg|png|webp|avif|gif)$/.test(file.mimetype)),
})

adminRouter.post('/uploads', upload.single('file'), (req, res) => {
  if (!req.file) throw badRequest('Upload a JPG, PNG, WEBP, AVIF or GIF image (max 5 MB) in the "file" field.')
  const stored = `/storage/uploads/${req.file.filename}`
  ok(res, { path: stored, url: imageUrl(stored) }, 201)
})

// ---- Products ----

const productSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(200),
  description: z.string().max(10000).default(''),
  price: money,
  imageUrl: imagePath,
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().default(0),
})

adminRouter.get('/products', async (_req, res) => {
  ok(res, (await query('SELECT * FROM products ORDER BY sort_order, created_at')).map(product))
})

adminRouter.post('/products', async (req, res) => {
  const p = parse(productSchema, req.body)
  const row = await one(
    'INSERT INTO products (name, description, price, image_url, is_active, sort_order) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
    [p.name, p.description, p.price, storedImage(p.imageUrl), p.isActive, p.sortOrder],
  )
  ok(res, product(row), 201)
})

adminRouter.patch('/products/:id', async (req, res) => {
  const current = await one('SELECT * FROM products WHERE id = $1', [req.params.id])
  if (!current) throw notFound('Product not found')
  const p = parse(productSchema.partial(), req.body)
  const row = await one(
    `UPDATE products SET name=$2, description=$3, price=$4, image_url=$5, is_active=$6, sort_order=$7, updated_at=now()
      WHERE id = $1 RETURNING *`,
    [
      current.id,
      p.name ?? current.name,
      p.description ?? current.description,
      p.price ?? current.price,
      p.imageUrl === undefined ? current.image_url : storedImage(p.imageUrl),
      p.isActive ?? current.is_active,
      p.sortOrder ?? current.sort_order,
    ],
  )
  ok(res, product(row))
})

/** Products that were ordered or are part of a meal plan are hidden instead of deleted, so history and plans stay intact. */
adminRouter.delete('/products/:id', async (req, res) => {
  const used = await one(
    'SELECT 1 FROM order_items WHERE product_id = $1 UNION ALL SELECT 1 FROM meal_plan_items WHERE product_id = $1 LIMIT 1',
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
  price: money,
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

// ---- Delivery time slots ----

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour time like 07:30')
const slotSchema = z.object({
  day: z.enum(['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY']),
  startTime: time,
  endTime: time,
  isActive: z.boolean().default(true),
})

adminRouter.get('/timeslots', async (_req, res) => {
  const rows = await query(
    `SELECT * FROM time_slots ORDER BY array_position(ARRAY['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY'], day), start_time`,
  )
  ok(res, rows.map(timeSlot))
})

adminRouter.post('/timeslots', async (req, res) => {
  const s = parse(slotSchema, req.body)
  if (s.endTime <= s.startTime) throw badRequest('The end time must be after the start time.')
  const row = await one('INSERT INTO time_slots (day, start_time, end_time, is_active) VALUES ($1,$2,$3,$4) RETURNING *', [
    s.day,
    s.startTime,
    s.endTime,
    s.isActive,
  ])
  ok(res, timeSlot(row), 201)
})

adminRouter.patch('/timeslots/:id', async (req, res) => {
  const current = await one('SELECT * FROM time_slots WHERE id = $1', [req.params.id])
  if (!current) throw notFound('Time slot not found')
  const s = parse(slotSchema.partial(), req.body)
  const next = {
    day: s.day ?? current.day,
    start: s.startTime ?? current.start_time,
    end: s.endTime ?? current.end_time,
    active: s.isActive ?? current.is_active,
  }
  if (next.end <= next.start) throw badRequest('The end time must be after the start time.')
  const row = await one('UPDATE time_slots SET day=$2, start_time=$3, end_time=$4, is_active=$5 WHERE id=$1 RETURNING *', [
    current.id,
    next.day,
    next.start,
    next.end,
    next.active,
  ])
  ok(res, timeSlot(row))
})

adminRouter.delete('/timeslots/:id', async (req, res) => {
  const row = await one('DELETE FROM time_slots WHERE id = $1 RETURNING id', [req.params.id])
  if (!row) throw notFound('Time slot not found')
  noContent(res)
})

// ---- Orders ----

const ORDER_STATUSES = ['PENDING', 'CONFIRMED', 'READY_FOR_DELIVERY', 'IN_DELIVERY', 'DELIVERED', 'CANCELLED'] as const
const statusMessages: Record<string, [string, string]> = {
  CONFIRMED: ['Order confirmed', 'Your order is confirmed and will be cooked fresh.'],
  READY_FOR_DELIVERY: ['Order is ready', 'Your order is packed and ready for delivery.'],
  IN_DELIVERY: ['On the way', 'Your order is out for delivery.'],
  DELIVERED: ['Delivered', 'Your order was delivered. Thank you for feeding with kindness!'],
  CANCELLED: ['Order cancelled', 'Your order was cancelled. Contact us if this is unexpected.'],
}

adminRouter.get('/orders', async (req, res) => {
  const q = parse(
    z.object({
      status: z.enum(ORDER_STATUSES).optional(),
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
  if (q.from) where.push(`o.delivery_date >= $${params.push(q.from)}`)
  if (q.to) where.push(`o.delivery_date <= $${params.push(q.to)}`)
  if (q.search) {
    const n = params.push(`%${q.search.toLowerCase()}%`)
    where.push(`(lower(u.name) LIKE $${n} OR lower(u.email) LIKE $${n} OR o.id LIKE $${n} OR COALESCE(u.phone,'') LIKE $${n})`)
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
  const current = await one('SELECT * FROM orders WHERE id = $1', [req.params.id])
  if (!current) throw notFound('Order not found')
  const paid = body.paidAmount ?? current.paid_amount
  const paymentStatus = paid <= 0 ? 'UNSETTLED' : paid >= current.total_amount ? 'SETTLED' : 'PARTIAL'
  await tx(async (db) => {
    await query(
      `UPDATE orders SET status = $2, admin_note = $3, paid_amount = $4, payment_status = $5, payment_method = $6, updated_at = now()
        WHERE id = $1`,
      [
        current.id,
        body.status ?? current.status,
        body.adminNote === undefined ? current.admin_note : body.adminNote,
        paid,
        paymentStatus,
        body.paymentMethod === undefined ? current.payment_method : body.paymentMethod,
      ],
      db,
    )
    if (body.status && body.status !== current.status && statusMessages[body.status]) {
      const [title, text] = statusMessages[body.status]
      await notify(current.user_id, `ORDER_${body.status}`, title, text, db)
    }
    // Kindness contributions added to this order count once it is paid, and fail if it is cancelled.
    const nextStatus = body.status ?? current.status
    const contribution = nextStatus === 'CANCELLED' ? 'FAILED' : paymentStatus === 'SETTLED' ? 'SUCCESS' : 'PENDING'
    await query('UPDATE campaign_contributions SET status = $2 WHERE order_id = $1', [current.id, contribution], db)
  })
  ok(res, (await orders('WHERE o.id = $1', [current.id]))[0])
})

// ---- Subscriptions ----

adminRouter.get('/subscriptions', async (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status : undefined
  const rows = await query(
    `SELECT s.*, m.name AS meal_plan_name, u.name AS user_name, u.email AS user_email, u.phone AS user_phone
       FROM subscriptions s JOIN meal_plans m ON m.id = s.meal_plan_id JOIN users u ON u.id = s.user_id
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
    }),
    req.body,
  )
  const current = await one('SELECT * FROM subscriptions WHERE id = $1', [req.params.id])
  if (!current) throw notFound('Subscription not found')
  const row = await one(
    'UPDATE subscriptions SET status=$2, end_date=$3, is_auto_renew=$4, updated_at=now() WHERE id=$1 RETURNING *',
    [current.id, body.status ?? current.status, body.endDate ?? current.end_date, body.isAutoRenew ?? current.is_auto_renew],
  )
  if (body.status && body.status !== current.status) {
    await notify(current.user_id, `SUBSCRIPTION_${body.status}`, 'Subscription updated', `Your subscription is now ${body.status.toLowerCase()}.`)
  }
  ok(res, subscription(row))
})

// ---- Kindness campaigns ----

const campaignSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(200),
  description: z.string().max(5000).default(''),
  imageUrl: imagePath,
  costAmount: money,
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
    `SELECT u.id, u.name, u.email, u.phone, u.role, u.is_loyalty, u.is_active, u.created_at,
            (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id)::int AS order_count,
            (SELECT COALESCE(SUM(total_amount),0) FROM orders o WHERE o.user_id = u.id AND o.status <> 'CANCELLED')::bigint AS total_spent
       FROM users u
      ${search ? 'WHERE lower(u.name) LIKE $1 OR lower(u.email) LIKE $1 OR COALESCE(u.phone, \'\') LIKE $1' : ''}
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
    z.object({ role: z.enum(['CUSTOMER', 'ADMIN']).optional(), isLoyalty: z.boolean().optional(), isActive: z.boolean().optional() }),
    req.body,
  )
  if (req.params.id === req.user!.id && (body.role === 'CUSTOMER' || body.isActive === false)) throw badRequest('You cannot remove your own admin access.')
  const row = await one(
    `UPDATE users SET role = COALESCE($2, role), is_loyalty = COALESCE($3, is_loyalty), is_active = COALESCE($4, is_active), updated_at = now()
      WHERE id = $1 RETURNING id, role, is_loyalty, is_active`,
    [req.params.id, body.role ?? null, body.isLoyalty ?? null, body.isActive ?? null],
  )
  if (!row) throw notFound('User not found')
  ok(res, { id: row.id, role: row.role, isLoyalty: row.is_loyalty, isActive: row.is_active })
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
