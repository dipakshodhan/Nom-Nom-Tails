import { randomInt } from 'node:crypto'
import { one, query, type Queryable } from './db.js'
import { todayIST } from './dates.js'
import { HttpError } from './http.js'
import { notify } from './notify.js'
import { roundRupee } from './money.js'

export const INVALID_COUPON = 'INVALID_COUPON'

const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`

// ---- Settings ----

export interface ReferralSettings {
  enabled: boolean
  /** Credit the referrer earns once the friend's first order is paid (paise). */
  rewardAmount: number
  /** Money off the friend's first order (paise). */
  friendDiscount: number
}

const REFERRAL_DEFAULTS: ReferralSettings = { enabled: false, rewardAmount: 10000, friendDiscount: 10000 }

export async function referralSettings(db?: Queryable): Promise<ReferralSettings> {
  const row = await one("SELECT value FROM settings WHERE key = 'referral'", [], db)
  const s = { ...REFERRAL_DEFAULTS, ...(row?.value ?? {}) }
  return { ...s, rewardAmount: roundRupee(s.rewardAmount), friendDiscount: roundRupee(s.friendDiscount) }
}

// ---- Referral codes ----

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // no 0/O or 1/I, easy to read out on the phone

export function makeReferralCode(name: string) {
  const prefix = (name.normalize('NFKD').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 4) || 'NNT').padEnd(3, 'X')
  let tail = ''
  for (let i = 0; i < 4; i++) tail += ALPHABET[randomInt(ALPHABET.length)]
  return `${prefix}${tail}`
}

/** Returns the customer's referral code, creating one the first time. */
export async function ensureReferralCode(user: { id: string; name: string }, db?: Queryable): Promise<string> {
  const current = await one('SELECT referral_code FROM users WHERE id = $1', [user.id], db)
  if (current?.referral_code) return current.referral_code
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = makeReferralCode(user.name)
    const taken = await one('SELECT 1 FROM users WHERE referral_code = $1', [code], db)
    if (taken) continue
    const row = await one(
      'UPDATE users SET referral_code = COALESCE(referral_code, $2) WHERE id = $1 RETURNING referral_code',
      [user.id, code],
      db,
    )
    return row!.referral_code
  }
  throw new Error('Could not create a referral code')
}

export const normaliseCode = (code: string) => code.trim().toUpperCase().replace(/\s+/g, '')

// ---- Credit ----

/** Adds (or with a negative amount, spends) a customer's credit and records why. */
export async function addCredit(userId: string, amount: number, reason: string, orderId: string | null, db?: Queryable) {
  if (!amount) return
  await query('UPDATE users SET credit_balance = credit_balance + $2, updated_at = now() WHERE id = $1', [userId, amount], db)
  await query('INSERT INTO credit_ledger (user_id, amount, reason, order_id) VALUES ($1, $2, $3, $4)', [userId, amount, reason, orderId], db)
}

/**
 * Called when one of this customer's orders becomes fully paid. If a friend referred them and hasn't
 * been rewarded for it yet, the friend gets their credit now (once per referred customer).
 */
export async function rewardReferrer(customerId: string, orderId: string, db: Queryable) {
  const settings = await referralSettings(db)
  if (!settings.enabled || settings.rewardAmount <= 0) return
  const row = await one(
    `UPDATE users SET referral_rewarded_at = now() WHERE id = $1 AND referred_by IS NOT NULL AND referral_rewarded_at IS NULL
      RETURNING referred_by, name`,
    [customerId],
    db,
  )
  if (!row) return
  const referrer = await one('SELECT id FROM users WHERE id = $1 AND is_active', [row.referred_by], db)
  if (!referrer) return
  await addCredit(referrer.id, settings.rewardAmount, `Referral: ${row.name}'s first order`, orderId, db)
  await notify(
    referrer.id,
    'REFERRAL_REWARD',
    'You earned referral credit',
    `${row.name.split(' ')[0]} just had their first meal from us. ${rupees(settings.rewardAmount)} credit is now in your account for your next order.`,
    db,
  )
}

// ---- Coupons ----

function couponError(message: string) {
  return new HttpError(400, message, [{ path: 'couponCode', message }], INVALID_COUPON)
}

export interface Discount {
  couponCode: string | null
  amount: number
  label: string
}

/**
 * Works out a coupon's discount on an items subtotal for this customer, or throws 400 INVALID_COUPON
 * saying why it can't be used. Pass lock=true inside the order transaction so usage limits hold.
 */
export async function couponDiscount(code: string, userId: string, subtotal: number, db?: Queryable, lock = false): Promise<Discount> {
  const c = await one(`SELECT * FROM coupons WHERE code = $1 ${lock ? 'FOR UPDATE' : ''}`, [normaliseCode(code)], db)
  if (!c || !c.is_active) throw couponError('This coupon code is not valid.')
  const today = todayIST()
  if (c.starts_on && today < c.starts_on) throw couponError('This coupon is not active yet.')
  if (c.ends_on && today > c.ends_on) throw couponError('This coupon has expired.')
  if (subtotal < c.min_order) throw couponError(`This coupon needs an order of at least ${rupees(c.min_order)}.`)
  const uses = await one(
    `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE user_id = $2)::int AS mine
       FROM orders WHERE coupon_code = $1 AND status <> 'CANCELLED'`,
    [c.code, userId],
    db,
  )
  if (c.usage_limit && uses!.total >= c.usage_limit) throw couponError('This coupon has been fully used.')
  if (uses!.mine >= c.per_customer_limit) throw couponError("You've already used this coupon.")
  if (c.first_order_only) {
    const prior = await one("SELECT 1 FROM orders WHERE user_id = $1 AND kind = 'FOOD' AND status <> 'CANCELLED' LIMIT 1", [userId], db)
    if (prior) throw couponError('This coupon is only for your first order.')
  }
  let amount = c.kind === 'PERCENT' ? Math.round((subtotal * c.value) / 100) : c.value
  if (c.max_discount) amount = Math.min(amount, c.max_discount)
  // Whole rupees off, never more than the items cost.
  amount = Math.min(roundRupee(amount), subtotal)
  return { couponCode: c.code, amount, label: c.description || c.code }
}

/** Money off a referred customer's first order, when referrals are on. */
export async function welcomeDiscount(userId: string, subtotal: number, db?: Queryable): Promise<Discount | null> {
  const settings = await referralSettings(db)
  if (!settings.enabled || settings.friendDiscount <= 0) return null
  const user = await one('SELECT referred_by FROM users WHERE id = $1', [userId], db)
  if (!user?.referred_by) return null
  const prior = await one("SELECT 1 FROM orders WHERE user_id = $1 AND kind = 'FOOD' AND status <> 'CANCELLED' LIMIT 1", [userId], db)
  if (prior) return null
  return { couponCode: null, amount: Math.min(settings.friendDiscount, subtotal), label: 'Welcome gift from a friend' }
}
