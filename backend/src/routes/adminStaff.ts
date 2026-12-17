import type { NextFunction, Request, Response } from 'express'
import { Router } from 'express'
import { z } from 'zod'
import { hashPassword, isSuperAdmin, STAFF_AREAS, type StaffArea } from '../auth.js'
import { one, query } from '../db.js'
import { badRequest, conflict, forbidden, noContent, notFound, ok, parse } from '../http.js'

/**
 * Staff logins. The owner (role ADMIN) opens everything. A STAFF login opens only the sections the
 * owner ticked (orders, kitchen, delivery), and the server checks every admin API call against the
 * list below: anything not listed is owner-only, so a new admin endpoint is closed to staff by default.
 * Managing logins (owners and staff) is for the super admin only, see requireSuperAdmin.
 */
const STAFF_ROUTES: { method: string; path: RegExp; areas: StaffArea[] }[] = [
  // Who am I and what can I open (every staff login).
  { method: 'GET', path: /^\/me\/?$/, areas: [] },
  // The notification bell (each login sees only its own sections' updates, filtered in the handler).
  { method: 'GET', path: /^\/notifications\/?$/, areas: [] },
  { method: 'POST', path: /^\/notifications\/read\/?$/, areas: [] },
  // Their own attendance this month (no money) and work ticks kept on the phone (automatic attendance).
  { method: 'GET', path: /^\/work\/me\/?$/, areas: [] },
  { method: 'POST', path: /^\/work\/?$/, areas: [] },
  { method: 'GET', path: /^\/orders\/?$/, areas: ['orders'] },
  // Delivery staff may only mark on the way / delivered and record money collected (checked in the handler).
  { method: 'PATCH', path: /^\/orders\/[^/]+\/?$/, areas: ['orders', 'delivery', 'cf_delivery'] },
  { method: 'PATCH', path: /^\/subscriptions\/[^/]+\/?$/, areas: ['delivery'] },
  // Orders staff make and send invoices (the invoice settings stay owner-only).
  { method: 'GET', path: /^\/orders\/[^/]+\/invoice\/?$/, areas: ['orders'] },
  { method: 'POST', path: /^\/orders\/[^/]+\/invoice(\/sent)?\/?$/, areas: ['orders'] },
  { method: 'GET', path: /^\/kitchen(\.pdf)?\/?$/, areas: ['kitchen'] },
  { method: 'GET', path: /^\/deliveries(\.pdf)?\/?$/, areas: ['delivery'] },
  { method: 'PUT', path: /^\/subscription-deliveries\/[^/]+\/[^/]+\/?$/, areas: ['delivery', 'cf_delivery'] },
  // Community dog food: production sheet, packing sheet, and a runner's own drops (filtered in the handler).
  { method: 'GET', path: /^\/community\/production(\.pdf)?\/?$/, areas: ['cf_production'] },
  { method: 'POST', path: /^\/community\/production\/lock\/?$/, areas: ['cf_production'] },
  { method: 'GET', path: /^\/community\/packing(\.pdf)?\/?$/, areas: ['cf_packing', 'cf_delivery'] },
  { method: 'POST', path: /^\/community\/deliveries\/[^/]+\/[^/]+\/?$/, areas: ['cf_packing', 'cf_delivery'] },
  // Runners move stops up and down to match how they ride the route (only their own stops, checked in the handler).
  { method: 'PUT', path: /^\/community\/routes\/[^/]+\/order\/?$/, areas: ['cf_delivery', 'cf_packing'] },
  // Runner live location: a runner's phone sends where they are (only the owner sees the map, GET /runners).
  { method: 'POST', path: /^\/location(\/stop)?\/?$/, areas: ['delivery', 'cf_delivery'] },
  // Delivery photos (proof per stop) and shared packed ticks.
  { method: 'POST', path: /^\/delivery-photos\/?$/, areas: ['delivery', 'cf_delivery', 'cf_packing'] },
  { method: 'POST', path: /^\/delivery-photos\/[^/]+\/sent\/?$/, areas: ['delivery', 'cf_delivery', 'cf_packing'] },
  { method: 'GET', path: /^\/delivery-photos\/[^/]+\/?$/, areas: ['delivery', 'cf_delivery', 'cf_packing'] },
  { method: 'POST', path: /^\/community\/packed\/?$/, areas: ['cf_packing'] },
]

/**
 * Manager (Dipak, 2026-12-17): everything except orders and money. Purchasing, suppliers, stock, the kitchen
 * and delivery sheets, the runners map, and community food planning (calendar, new month, customers, routes,
 * buying, recipes). Not: orders, payments, sales, accounts, community bills/payments, payroll, dashboard, settings.
 * Kitchen, community production and packing come through MANAGER_IMPLIES in auth.ts.
 */
const MANAGER_ROUTES: { methods?: string[]; path: RegExp }[] = [
  { methods: ['GET'], path: /^\/(kitchen|deliveries)(\.pdf)?\/?$/ },
  { methods: ['GET'], path: /^\/runners\/?$/ },
  { path: /^\/(purchases|suppliers|supplier-payments|payables)(\/.*)?$/ },
  { path: /^\/stock(\/.*)?$/ },
  {
    path: /^\/community\/(calendar|new-month|feeders|spots|routes|routes-order|shop-stops|pins|purchasing|purchases|recipes|ingredients|items|kitchen|stock-counts|deliveries\/runner)(\/.*)?$/,
  },
]

const NO_ACCESS = "Your login doesn't include this section. Ask the owner if you need it."

/** Runs after requireUser on every /api/admin call. */
export function adminGate(req: Request, _res: Response, next: NextFunction) {
  const u = req.user!
  if (u.role === 'ADMIN') return next()
  if (u.role !== 'STAFF') throw forbidden('This account is not an admin.')
  const method = req.method === 'HEAD' ? 'GET' : req.method
  if (u.staff_access.includes('manager') && MANAGER_ROUTES.some((r) => (!r.methods || r.methods.includes(method)) && r.path.test(req.path))) return next()
  const route = STAFF_ROUTES.find((r) => r.method === method && r.path.test(req.path))
  if (!route) throw forbidden(NO_ACCESS)
  if (route.areas.length && !route.areas.some((a) => u.staff_access.includes(a))) throw forbidden(NO_ACCESS)
  next()
}

/** Staff can record money coming in, but only the owner can lower an amount already recorded. */
export function checkStaffPayment(req: Request, before: number, after: number | undefined) {
  if (req.user!.role === 'STAFF' && after !== undefined && after < before) {
    throw forbidden('Only the owner can lower a payment that was already recorded.')
  }
}

export const adminStaffRouter = Router()

/** Only the super admin manages logins: other owners and staff get a 403. */
export function requireSuperAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!isSuperAdmin(req.user)) throw forbidden('Only the super admin can change logins and access.')
  next()
}

/** The signed-in admin app user: name and which sections to show. */
adminStaffRouter.get('/me', (req, res) => {
  const u = req.user!
  const superAdmin = isSuperAdmin(u)
  ok(res, {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    isSuperAdmin: superAdmin,
    access: u.role === 'ADMIN' ? [...STAFF_AREAS, 'owner', ...(superAdmin ? ['super'] : [])] : u.staff_access,
  })
})

// ---- Login management (super admin only: not in STAFF_ROUTES, and requireSuperAdmin below) ----

const access = z
  .array(z.enum(STAFF_AREAS))
  .transform((a) => [...new Set(a)])
const password = z.string().min(8, 'Password must be at least 8 characters').max(200)
const phone = z.string().trim().max(20).nullable().optional()
/** OWNER = everything except managing logins; STAFF = only the ticked sections. */
const kind = z.enum(['OWNER', 'STAFF'])
const roleOf = (k: 'OWNER' | 'STAFF') => (k === 'OWNER' ? 'ADMIN' : 'STAFF')

const staffJson = (u: any) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  phone: u.phone,
  role: u.role,
  isSuperAdmin: !!u.is_super_admin,
  access: u.role === 'ADMIN' ? [...STAFF_AREAS] : u.staff_access,
  isActive: u.is_active,
  createdAt: u.created_at,
})

const STAFF_SELECT = 'SELECT u.* FROM users u'
const NEEDS_SECTION = 'Tick at least one section for a staff login'

adminStaffRouter.use('/staff', requireSuperAdmin)

/** A login's email must not belong to anyone else (a customer account included). */
async function emailFree(email: string, self?: string) {
  const taken = await one('SELECT id, role FROM users WHERE lower(email) = $1 AND id IS DISTINCT FROM $2', [email, self ?? null])
  if (taken) {
    throw conflict(
      taken.role === 'CUSTOMER'
        ? 'A customer account already uses this email. Use a different email for the staff login.'
        : 'A login with this email already exists.',
      [{ path: 'email', message: 'Email already in use' }],
    )
  }
}

adminStaffRouter.get('/staff', async (_req, res) => {
  const rows = await query(
    `${STAFF_SELECT} WHERE u.role IN ('ADMIN', 'STAFF') ORDER BY u.role, u.is_super_admin DESC, u.is_active DESC, lower(u.name)`,
  )
  ok(res, {
    owners: rows.filter((u) => u.role === 'ADMIN').map(staffJson),
    staff: rows.filter((u) => u.role === 'STAFF').map(staffJson),
  })
})

adminStaffRouter.post('/staff', async (req, res) => {
  const body = parse(
    z.object({
      name: z.string().trim().min(1, 'Enter their name').max(100),
      email: z.string().trim().toLowerCase().email('Enter a valid email address'),
      phone,
      password,
      kind: kind.default('STAFF'),
      access: access.default([]),
    }),
    req.body,
  )
  if (body.kind === 'STAFF' && !body.access.length) throw badRequest(NEEDS_SECTION, [{ path: 'access', message: NEEDS_SECTION }])
  await emailFree(body.email)
  const row = await one(
    `INSERT INTO users (name, email, phone, password_hash, role, staff_access) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [body.name, body.email, body.phone || null, await hashPassword(body.password), roleOf(body.kind), body.kind === 'STAFF' ? body.access : []],
  )
  ok(res, staffJson(row), 201)
})

/** The super admin's own access can't be changed or switched off, so the business is never locked out. */
async function managedLogin(id: string) {
  const current = await one(`SELECT * FROM users WHERE id = $1`, [id])
  if (!current || !['ADMIN', 'STAFF'].includes(current.role)) throw notFound('Login not found')
  return current
}

adminStaffRouter.patch('/staff/:id', async (req, res) => {
  const body = parse(
    z.object({
      name: z.string().trim().min(1).max(100).optional(),
      email: z.string().trim().toLowerCase().email('Enter a valid email address').optional(),
      phone,
      kind: kind.optional(),
      access: access.optional(),
      isActive: z.boolean().optional(),
      password: password.optional(),
    }),
    req.body,
  )
  const current = await managedLogin(req.params.id)
  const role = body.kind ? roleOf(body.kind) : current.role
  if (current.is_super_admin && (role !== 'ADMIN' || body.isActive === false)) {
    throw forbidden("The super admin's own access can't be changed or switched off.")
  }
  const email = body.email ?? current.email
  if (email !== current.email.toLowerCase()) await emailFree(email, current.id)
  const staffAccess = role === 'STAFF' ? (body.access ?? (current.role === 'STAFF' ? current.staff_access : [])) : []
  if (role === 'STAFF' && !staffAccess.length) throw badRequest(NEEDS_SECTION, [{ path: 'access', message: NEEDS_SECTION }])
  const signOut = body.password !== undefined || body.isActive === false
  await query(
    `UPDATE users SET name = $2, phone = $3, role = $4, staff_access = $5, is_active = $6,
            password_hash = COALESCE($7, password_hash),
            session_version = session_version + CASE WHEN $8 THEN 1 ELSE 0 END, email = $9, updated_at = now()
      WHERE id = $1`,
    [
      current.id,
      body.name ?? current.name,
      body.phone === undefined ? current.phone : body.phone || null,
      role,
      staffAccess,
      body.isActive ?? current.is_active,
      body.password ? await hashPassword(body.password) : null,
      signOut,
      email,
    ],
  )
  ok(res, staffJson(await one(`${STAFF_SELECT} WHERE u.id = $1`, [current.id])))
})

/** Removes an owner or staff login. Payments they recorded keep their amounts (recorded_by becomes empty). */
adminStaffRouter.delete('/staff/:id', async (req, res) => {
  const current = await managedLogin(req.params.id)
  if (current.is_super_admin) throw forbidden("The super admin's login can't be removed.")
  try {
    await query('DELETE FROM users WHERE id = $1', [current.id])
  } catch (err: any) {
    // They also ordered as a customer with this login, or other records point at it: switch it off instead.
    if (err?.code !== '23503') throw err
    await query('UPDATE users SET is_active = FALSE, session_version = session_version + 1, updated_at = now() WHERE id = $1', [current.id])
    return ok(res, { removed: false, switchedOff: true })
  }
  noContent(res)
})
