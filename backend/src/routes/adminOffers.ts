import { Router } from 'express'
import { z } from 'zod'
import { one, query } from '../db.js'
import { isValidDate } from '../dates.js'
import { badRequest, conflict, noContent, notFound, ok, parse } from '../http.js'
import { normaliseCode, referralSettings } from '../offers.js'
import { roundRupee, rupeePrice } from '../money.js'

/** A fixed-amount coupon takes off whole rupees (at least ₹1); a percentage stays as it is. */
const couponValue = (kind: string, value: number) => (kind === 'FLAT' ? Math.max(100, roundRupee(value)) : value)

/** Coupons and referral settings. Mounted inside adminRouter (admin sign-in required). */
export const adminOffersRouter = Router()

const date = z.string().refine(isValidDate, 'Use a date like 2026-12-01')

const couponSchema = z.object({
  code: z
    .string()
    .transform(normaliseCode)
    .pipe(z.string().regex(/^[A-Z0-9_-]{3,30}$/, 'Use 3 to 30 letters, numbers, - or _')),
  description: z.string().trim().max(200).default(''),
  kind: z.enum(['PERCENT', 'FLAT']),
  /** PERCENT: whole percent. FLAT: paise. */
  value: z.number().int().min(1),
  maxDiscount: rupeePrice().refine((v) => v >= 100, 'At least ₹1').nullable().default(null),
  minOrder: rupeePrice().default(0),
  startsOn: date.nullable().default(null),
  endsOn: date.nullable().default(null),
  usageLimit: z.number().int().min(1).nullable().default(null),
  perCustomerLimit: z.number().int().min(1).max(1000).default(1),
  firstOrderOnly: z.boolean().default(false),
  isActive: z.boolean().default(true),
})

function check(c: { kind?: string; value?: number; startsOn?: string | null; endsOn?: string | null }) {
  if (c.kind === 'PERCENT' && c.value != null && c.value > 100) throw badRequest('A percentage can be at most 100.', [{ path: 'value', message: 'At most 100' }])
  if (c.startsOn && c.endsOn && c.endsOn < c.startsOn) throw badRequest('The end date is before the start date.', [{ path: 'endsOn', message: 'Before the start date' }])
}

async function couponList(where = '', params: unknown[] = []) {
  const rows = await query(
    `SELECT c.*,
            COUNT(o.id) FILTER (WHERE o.status <> 'CANCELLED')::int AS uses,
            COALESCE(SUM(o.discount_amount) FILTER (WHERE o.status <> 'CANCELLED'), 0)::bigint AS discount_given,
            COALESCE(SUM(o.total_amount) FILTER (WHERE o.status <> 'CANCELLED'), 0)::bigint AS sales
       FROM coupons c LEFT JOIN orders o ON o.coupon_code = c.code
      ${where} GROUP BY c.id ORDER BY c.is_active DESC, c.created_at DESC`,
    params,
  )
  return rows.map((c) => ({
    id: c.id,
    code: c.code,
    description: c.description,
    kind: c.kind,
    value: c.value,
    maxDiscount: c.max_discount,
    minOrder: c.min_order,
    startsOn: c.starts_on,
    endsOn: c.ends_on,
    usageLimit: c.usage_limit,
    perCustomerLimit: c.per_customer_limit,
    firstOrderOnly: c.first_order_only,
    isActive: c.is_active,
    uses: c.uses,
    discountGiven: c.discount_given,
    sales: c.sales,
    createdAt: c.created_at,
  }))
}

adminOffersRouter.get('/coupons', async (_req, res) => ok(res, await couponList()))

adminOffersRouter.post('/coupons', async (req, res) => {
  const c = parse(couponSchema, req.body)
  check(c)
  if (await one('SELECT 1 FROM coupons WHERE code = $1', [c.code])) throw conflict('A coupon with this code already exists.', [{ path: 'code', message: 'Code taken' }])
  const row = await one(
    `INSERT INTO coupons (code, description, kind, value, max_discount, min_order, starts_on, ends_on, usage_limit, per_customer_limit, first_order_only, is_active)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
    [c.code, c.description, c.kind, couponValue(c.kind, c.value), c.maxDiscount, c.minOrder, c.startsOn, c.endsOn, c.usageLimit, c.perCustomerLimit, c.firstOrderOnly, c.isActive],
  )
  ok(res, (await couponList('WHERE c.id = $1', [row!.id]))[0], 201)
})

/** The code can't change once created, because orders refer to it. */
adminOffersRouter.patch('/coupons/:id', async (req, res) => {
  const current = await one('SELECT * FROM coupons WHERE id = $1', [req.params.id])
  if (!current) throw notFound('Coupon not found')
  const sent = parse(couponSchema.omit({ code: true }).partial(), req.body)
  const c = Object.fromEntries(Object.keys(req.body ?? {}).filter((k) => k in sent).map((k) => [k, (sent as any)[k]])) as typeof sent
  const next = {
    kind: c.kind ?? current.kind,
    value: couponValue(c.kind ?? current.kind, c.value ?? current.value),
    startsOn: c.startsOn === undefined ? current.starts_on : c.startsOn,
    endsOn: c.endsOn === undefined ? current.ends_on : c.endsOn,
  }
  check(next)
  await query(
    `UPDATE coupons SET description=$2, kind=$3, value=$4, max_discount=$5, min_order=$6, starts_on=$7, ends_on=$8, usage_limit=$9,
            per_customer_limit=$10, first_order_only=$11, is_active=$12, updated_at=now() WHERE id=$1`,
    [
      current.id,
      c.description ?? current.description,
      next.kind,
      next.value,
      c.maxDiscount === undefined ? current.max_discount : c.maxDiscount,
      c.minOrder ?? current.min_order,
      next.startsOn,
      next.endsOn,
      c.usageLimit === undefined ? current.usage_limit : c.usageLimit,
      c.perCustomerLimit ?? current.per_customer_limit,
      c.firstOrderOnly ?? current.first_order_only,
      c.isActive ?? current.is_active,
    ],
  )
  ok(res, (await couponList('WHERE c.id = $1', [current.id]))[0])
})

/** Coupons that were used are switched off instead, so order history keeps its code. */
adminOffersRouter.delete('/coupons/:id', async (req, res) => {
  const c = await one('SELECT code FROM coupons WHERE id = $1', [req.params.id])
  if (!c) throw notFound('Coupon not found')
  const used = await one('SELECT 1 FROM orders WHERE coupon_code = $1 LIMIT 1', [c.code])
  if (used) await query('UPDATE coupons SET is_active = FALSE, updated_at = now() WHERE id = $1', [req.params.id])
  else await query('DELETE FROM coupons WHERE id = $1', [req.params.id])
  noContent(res)
})

// ---- Referrals ----

adminOffersRouter.get('/referrals', async (_req, res) => {
  const [settings, rows, totals] = await Promise.all([
    referralSettings(),
    query(
      `SELECT f.id, f.name, f.created_at, f.referral_rewarded_at, r.id AS referrer_id, r.name AS referrer_name
         FROM users f JOIN users r ON r.id = f.referred_by ORDER BY f.created_at DESC LIMIT 200`,
    ),
    one(
      `SELECT COALESCE(SUM(amount) FILTER (WHERE amount > 0 AND reason LIKE 'Referral:%'), 0)::bigint AS earned,
              COALESCE(-SUM(amount) FILTER (WHERE reason = 'Used at checkout'), 0)::bigint AS spent,
              (SELECT COALESCE(SUM(credit_balance), 0) FROM users)::bigint AS outstanding
         FROM credit_ledger`,
    ),
  ])
  ok(res, {
    settings,
    totals: { earned: totals?.earned ?? 0, spent: totals?.spent ?? 0, outstanding: totals?.outstanding ?? 0 },
    referrals: rows.map((r) => ({
      friend: { id: r.id, name: r.name },
      referrer: { id: r.referrer_id, name: r.referrer_name },
      joinedAt: r.created_at,
      rewardedAt: r.referral_rewarded_at,
    })),
  })
})

adminOffersRouter.put('/referrals/settings', async (req, res) => {
  const body = parse(
    z.object({
      enabled: z.boolean(),
      rewardAmount: rupeePrice(1000000),
      friendDiscount: rupeePrice(1000000),
    }),
    req.body,
  )
  await query(
    `INSERT INTO settings (key, value) VALUES ('referral', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [body],
  )
  ok(res, await referralSettings())
})
