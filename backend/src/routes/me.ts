import { Router } from 'express'
import { z } from 'zod'
import { checkPassword, hashPassword, publicUser, requireUser, type AuthUser } from '../auth.js'
import { one, query, tx, type Queryable } from '../db.js'
import { badRequest, conflict, noContent, notFound, ok, parse } from '../http.js'
import { address, product } from '../serializers.js'

export const meRouter = Router()
meRouter.use(requireUser)

// ---- Profile ----

meRouter.get('/', (req, res) => ok(res, publicUser(req.user!)))

meRouter.patch('/', async (req, res) => {
  const body = parse(
    z.object({
      name: z.string().trim().min(1, 'Please enter your name').max(100).optional(),
      email: z.string().trim().toLowerCase().email('Enter a valid email address').optional(),
      phone: z
        .string()
        .regex(/^\+\d{11,14}$/, 'Enter a valid phone number (e.g. +911234567890)')
        .nullable()
        .optional(),
      currentPassword: z.string().optional(),
      newPassword: z.string().min(8, 'Password must be at least 8 characters').max(200).optional(),
    }),
    req.body,
  )
  const user = req.user!
  if (body.email && body.email !== user.email.toLowerCase()) {
    const taken = await one('SELECT id FROM users WHERE lower(email) = $1 AND id <> $2', [body.email, user.id])
    if (taken) throw conflict('That email is already used by another account.', [{ path: 'email', message: 'Email already registered' }])
  }
  let passwordHash = user.password_hash
  if (body.newPassword) {
    if (!body.currentPassword || !(await checkPassword(body.currentPassword, user.password_hash))) {
      throw badRequest('Current password is incorrect.', [{ path: 'currentPassword', message: 'Current password is incorrect' }])
    }
    passwordHash = await hashPassword(body.newPassword)
  }
  const updated = await one<AuthUser>(
    `UPDATE users SET name = $2, email = $3, phone = $4, password_hash = $5, updated_at = now() WHERE id = $1 RETURNING *`,
    [user.id, body.name ?? user.name, body.email ?? user.email, body.phone === undefined ? user.phone : body.phone, passwordHash],
  )
  ok(res, publicUser(updated!))
})

// ---- Cart ----
// The app sends either dishId or productId; both refer to rows in products.

const cartRef = z
  .object({ dishId: z.string().min(1).optional(), productId: z.string().min(1).optional() })
  .refine((v) => !!(v.dishId ?? v.productId), { message: 'dishId or productId is required' })

async function cartView(userId: string, db?: Queryable) {
  const rows = await query(
    `SELECT c.kind, c.quantity, p.* FROM cart_items c JOIN products p ON p.id = c.product_id
      WHERE c.user_id = $1 AND p.is_active ORDER BY c.created_at`,
    [userId],
    db,
  )
  return rows.map((r) => {
    const p = product(r)
    return r.kind === 'product' ? { product: p, quantity: r.quantity } : { dish: p, quantity: r.quantity }
  })
}

async function assertProduct(id: string, db?: Queryable) {
  const p = await one('SELECT id FROM products WHERE id = $1 AND is_active', [id], db)
  if (!p) throw notFound('This item is no longer available.')
}

meRouter.get('/cart', async (req, res) => ok(res, await cartView(req.user!.id)))

meRouter.post('/cart/items', async (req, res) => {
  const body = parse(cartRef.and(z.object({ quantity: z.number().int().min(0).max(99) })), req.body)
  const id = (body.dishId ?? body.productId)!
  const kind = body.dishId ? 'dish' : 'product'
  if (body.quantity === 0) {
    await query('DELETE FROM cart_items WHERE user_id = $1 AND product_id = $2', [req.user!.id, id])
  } else {
    await assertProduct(id)
    await query(
      `INSERT INTO cart_items (user_id, product_id, kind, quantity) VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, product_id) DO UPDATE SET quantity = EXCLUDED.quantity, kind = EXCLUDED.kind`,
      [req.user!.id, id, kind, body.quantity],
    )
  }
  ok(res, await cartView(req.user!.id))
})

meRouter.delete('/cart/items/:id', async (req, res) => {
  await query('DELETE FROM cart_items WHERE user_id = $1 AND product_id = $2', [req.user!.id, req.params.id])
  noContent(res)
})

meRouter.delete('/cart', async (req, res) => {
  await query('DELETE FROM cart_items WHERE user_id = $1', [req.user!.id])
  noContent(res)
})

/** Merges a signed-out cart into the saved one: quantities add up. Unknown items are skipped. */
meRouter.put('/cart/sync', async (req, res) => {
  const body = parse(
    z.object({ items: z.array(cartRef.and(z.object({ quantity: z.number().int().min(1).max(99) }))).max(100) }),
    req.body,
  )
  const view = await tx(async (db) => {
    for (const item of body.items) {
      const id = (item.dishId ?? item.productId)!
      const exists = await one('SELECT id FROM products WHERE id = $1 AND is_active', [id], db)
      if (!exists) continue
      await query(
        `INSERT INTO cart_items (user_id, product_id, kind, quantity) VALUES ($1, $2, $3, $4)
         ON CONFLICT (user_id, product_id) DO UPDATE SET quantity = LEAST(cart_items.quantity + EXCLUDED.quantity, 99)`,
        [req.user!.id, id, item.dishId ? 'dish' : 'product', item.quantity],
        db,
      )
    }
    return cartView(req.user!.id, db)
  })
  ok(res, view)
})

// ---- Addresses ----

const addressSchema = z.object({
  type: z.enum(['HOME', 'WORK', 'OTHER']).default('HOME'),
  fullName: z.string().trim().min(1, 'Enter the full name').max(100),
  phone: z.string().trim().min(6, 'Enter a valid phone number').max(20),
  line1: z.string().trim().min(1, 'Enter the address').max(200),
  line2: z.string().trim().max(200).nullable().optional(),
  city: z.string().trim().min(1, 'Enter the city').max(100),
  state: z.string().trim().min(1, 'Enter the state').max(100),
  pin: z.string().trim().regex(/^\d{6}$/, 'Enter a 6-digit PIN code'),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
})

meRouter.get('/addresses/current-location', async (req, res) => {
  const row = await one('SELECT * FROM current_locations WHERE user_id = $1', [req.user!.id])
  ok(res, row ? { lat: row.lat, lng: row.lng, displayName: row.display_name } : null)
})

meRouter.put('/addresses/current-location', async (req, res) => {
  const body = parse(
    z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), displayName: z.string().max(500) }),
    req.body,
  )
  await query(
    `INSERT INTO current_locations (user_id, lat, lng, display_name) VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id) DO UPDATE SET lat = $2, lng = $3, display_name = $4, updated_at = now()`,
    [req.user!.id, body.lat, body.lng, body.displayName],
  )
  ok(res, body)
})

meRouter.get('/addresses', async (req, res) => {
  const rows = await query('SELECT * FROM addresses WHERE user_id = $1 ORDER BY created_at', [req.user!.id])
  ok(res, rows.map(address))
})

meRouter.post('/addresses', async (req, res) => {
  const a = parse(addressSchema, req.body)
  const row = await one(
    `INSERT INTO addresses (user_id, type, full_name, phone, line1, line2, city, state, pin, lat, lng)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [req.user!.id, a.type, a.fullName, a.phone, a.line1, a.line2 || null, a.city, a.state, a.pin, a.lat ?? null, a.lng ?? null],
  )
  ok(res, address(row), 201)
})

meRouter.patch('/addresses/:id', async (req, res) => {
  const current = await one('SELECT * FROM addresses WHERE id = $1 AND user_id = $2', [req.params.id, req.user!.id])
  if (!current) throw notFound('Address not found')
  const merged = parse(addressSchema, { ...address(current), ...req.body })
  const row = await one(
    `UPDATE addresses SET type=$3, full_name=$4, phone=$5, line1=$6, line2=$7, city=$8, state=$9, pin=$10, lat=$11, lng=$12, updated_at=now()
      WHERE id = $1 AND user_id = $2 RETURNING *`,
    [
      req.params.id,
      req.user!.id,
      merged.type,
      merged.fullName,
      merged.phone,
      merged.line1,
      merged.line2 || null,
      merged.city,
      merged.state,
      merged.pin,
      merged.lat ?? null,
      merged.lng ?? null,
    ],
  )
  ok(res, address(row))
})

meRouter.delete('/addresses/:id', async (req, res) => {
  const row = await one('DELETE FROM addresses WHERE id = $1 AND user_id = $2 RETURNING id', [req.params.id, req.user!.id])
  if (!row) throw notFound('Address not found')
  noContent(res)
})
