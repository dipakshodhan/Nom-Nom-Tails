import { Router } from 'express'
import { z } from 'zod'
import { checkPassword, hashPassword, publicUser, requireUser, signToken, type AuthUser } from '../auth.js'
import { emailChangedNotice, emailVerifyLink } from '../accountTokens.js'
import { emailEnabled } from '../mailer.js'
import { one, query, tx, type Queryable } from '../db.js'
import { todayIST } from '../dates.js'
import { badRequest, conflict, HttpError, noContent, notFound, ok, parse } from '../http.js'
import { allergenList } from '../petFood.js'
import { address, pet, product } from '../serializers.js'
import { ensureReferralCode, referralSettings, welcomeDiscount } from '../offers.js'
import { failureCounter } from '../rateLimit.js'
import { portionChoice, readSizing, resolvePortion, withAddons, type Portion, type PortionChoice } from '../sizing.js'
import { addonChoice, addonsKey, jsonList, readAddons, resolveAddons, type ResolvedAddon } from '../addons.js'

export const meRouter = Router()
meRouter.use(requireUser)

// ---- Profile ----

meRouter.get('/', (req, res) => ok(res, publicUser(req.user!)))

// Guessing the password on a phone left signed in: 10 wrong tries, then 15 minutes' wait, the same as signing in.
const wrongPasswords = failureCounter({ windowMs: 15 * 60 * 1000, max: 10 })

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
  const emailChanged = !!body.email && body.email !== user.email.toLowerCase()
  // A new email (or password) needs the current password, so a phone left signed in can't be used to take the account.
  let passwordOk = false
  if ((emailChanged || body.newPassword) && body.currentPassword) {
    wrongPasswords.check(user.id)
    passwordOk = await checkPassword(body.currentPassword, user.password_hash)
    if (passwordOk) wrongPasswords.clear(user.id)
    else wrongPasswords.fail(user.id)
  }
  if (emailChanged && !passwordOk) {
    throw badRequest('Enter your current password to change your email. Signed up with Google? Use "Forgot password" on the login page to set one first.', [
      { path: 'currentPassword', message: 'Enter your current password' },
    ])
  }
  let passwordHash = user.password_hash
  if (body.newPassword) {
    if (!passwordOk) {
      throw badRequest('Current password is incorrect.', [{ path: 'currentPassword', message: 'Current password is incorrect' }])
    }
    passwordHash = await hashPassword(body.newPassword)
  }
  // A new password signs out every other device; this one gets a fresh sign-in token back.
  // A new email needs confirming again.
  const updated = await one<AuthUser>(
    `UPDATE users SET name = $2, email = $3, phone = $4, password_hash = $5,
            session_version = session_version + $6, email_verified_at = CASE WHEN $7 THEN NULL ELSE email_verified_at END, updated_at = now()
      WHERE id = $1 RETURNING *`,
    [user.id, body.name ?? user.name, body.email ?? user.email, body.phone === undefined ? user.phone : body.phone, passwordHash, body.newPassword ? 1 : 0, emailChanged],
  )
  if (emailChanged && emailEnabled()) {
    await emailVerifyLink(updated!)
    await emailChangedNotice(updated!, user.email, updated!.email)
  }
  ok(res, { ...publicUser(updated!), ...(body.newPassword ? { token: signToken(updated!) } : {}) })
})

/** Sends (again) the link that confirms the customer's email. */
meRouter.post('/verify-email', async (req, res) => {
  const u = req.user!
  if (u.email_verified_at) return ok(res, { sent: false, verified: true })
  if (!emailEnabled()) throw new HttpError(503, 'Email confirmation is not set up yet.')
  const recent = await one(
    `SELECT 1 FROM account_tokens WHERE user_id = $1 AND purpose = 'VERIFY' AND created_at > now() - interval '1 minute'`,
    [u.id],
  )
  if (recent) throw new HttpError(429, 'We just sent one. Please check your inbox (and spam), or try again in a minute.')
  await emailVerifyLink(u)
  ok(res, { sent: true, verified: false })
})

// ---- Cart ----
// The app sends either dishId or productId; both refer to rows in products.

const cartRef = z
  .object({
    dishId: z.string().min(1).optional(),
    productId: z.string().min(1).optional(),
    /** Size and style for a dish priced by the dog's weight (its one trial day). */
    portion: portionChoice.optional(),
    /** Add-on option ids picked for this line. The same dish with other add-ons is another line. */
    addons: addonChoice.optional(),
  })
  .refine((v) => !!(v.dishId ?? v.productId), { message: 'dishId or productId is required' })

/**
 * The saved cart. A sized dish's line carries its resolved portion (size, grams, day price); every
 * line carries its add-ons, priced. A line whose size or add-ons are no longer on offer is dropped,
 * so the customer picks again.
 */
async function cartView(userId: string, db?: Queryable) {
  const rows = await query(
    `SELECT c.kind, c.quantity, c.portion AS cart_portion, c.addons AS cart_addons, c.line_key, p.*
       FROM cart_items c JOIN products p ON p.id = c.product_id
      WHERE c.user_id = $1 AND p.is_active ORDER BY c.created_at, c.line_key`,
    [userId],
    db,
  )
  const out = []
  for (const r of rows) {
    const p = product(r)
    const sizing = readSizing(r.sizing)
    let portion: Portion | undefined
    let addons: ResolvedAddon[]
    try {
      addons = resolveAddons(readAddons(r.addons), r.cart_addons, r.name, sizing ? r.cart_portion?.sizeId : undefined)
      if (sizing) portion = withAddons(resolvePortion(sizing, r.cart_portion, r.name), addons)
    } catch {
      await query('DELETE FROM cart_items WHERE user_id = $1 AND product_id = $2 AND line_key = $3', [userId, r.id, r.line_key], db)
      continue
    }
    const line = { quantity: r.quantity, portion, addons: addons.length ? addons : undefined, key: r.line_key }
    out.push(r.kind === 'product' ? { product: p, ...line } : { dish: p, ...line })
  }
  return out
}

/** Checks the item is on the menu, with its size and add-ons, and returns what to store. */
async function cartLine(id: string, choice: PortionChoice | undefined, picked: string[] | undefined, quantity: number, db?: Queryable) {
  const p = await one('SELECT id, name, sizing, addons FROM products WHERE id = $1 AND is_active', [id], db)
  if (!p) throw notFound('This item is no longer available.')
  const sizing = readSizing(p.sizing)
  const addons = resolveAddons(readAddons(p.addons), picked, p.name, sizing ? choice?.sizeId : undefined)
  const ids = addons.map((a) => a.id)
  const base = { addons: jsonList(ids), key: addonsKey(ids) }
  if (!sizing) return { ...base, sized: false, portion: null, quantity }
  resolvePortion(sizing, choice, p.name)
  // A sized dish goes in the cart only as its one trial day.
  return { ...base, sized: true, portion: choice, quantity: 1 }
}

/** Puts a line in the cart. A sized dish's trial day replaces any other line of it. */
async function saveLine(userId: string, id: string, kind: string, line: Awaited<ReturnType<typeof cartLine>>, addUp: boolean, db?: Queryable) {
  if (line.sized) await query('DELETE FROM cart_items WHERE user_id = $1 AND product_id = $2 AND line_key <> $3', [userId, id, line.key], db)
  await query(
    `INSERT INTO cart_items (user_id, product_id, kind, quantity, portion, addons, line_key) VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (user_id, product_id, line_key) DO UPDATE SET
       quantity = ${addUp ? 'CASE WHEN EXCLUDED.portion IS NULL THEN LEAST(cart_items.quantity + EXCLUDED.quantity, 99) ELSE 1 END' : 'EXCLUDED.quantity'},
       kind = EXCLUDED.kind, portion = EXCLUDED.portion, addons = EXCLUDED.addons`,
    [userId, id, kind, line.quantity, line.portion, line.addons, line.key],
    db,
  )
}

meRouter.get('/cart', async (req, res) => ok(res, await cartView(req.user!.id)))

meRouter.post('/cart/items', async (req, res) => {
  const body = parse(cartRef.and(z.object({ quantity: z.number().int().min(0).max(99) })), req.body)
  const id = (body.dishId ?? body.productId)!
  const kind = body.dishId ? 'dish' : 'product'
  if (body.quantity === 0) {
    await query('DELETE FROM cart_items WHERE user_id = $1 AND product_id = $2 AND line_key = $3', [req.user!.id, id, addonsKey(body.addons ?? [])])
  } else {
    await saveLine(req.user!.id, id, kind, await cartLine(id, body.portion, body.addons, body.quantity), false)
  }
  ok(res, await cartView(req.user!.id))
})

/** Removes a dish from the cart: every line of it, or only the one with ?key= (its add-ons). */
meRouter.delete('/cart/items/:id', async (req, res) => {
  const key = typeof req.query.key === 'string' ? req.query.key : null
  await query('DELETE FROM cart_items WHERE user_id = $1 AND product_id = $2 AND ($3::text IS NULL OR line_key = $3)', [req.user!.id, req.params.id, key])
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
      let line
      try {
        line = await cartLine(id, item.portion, item.addons, item.quantity, db)
      } catch {
        continue
      }
      // A sized dish's trial day replaces any saved one instead of adding up.
      await saveLine(req.user!.id, id, item.dishId ? 'dish' : 'product', line, true, db)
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
  const saved = await one('SELECT COUNT(*)::int AS n FROM addresses WHERE user_id = $1', [req.user!.id])
  if (saved!.n >= 20) throw badRequest('You can save up to 20 addresses. Remove an old one first.')
  const row = await one(
    `INSERT INTO addresses (user_id, type, full_name, phone, line1, line2, city, state, pin, lat, lng)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [req.user!.id, a.type, a.fullName, a.phone, a.line1, a.line2 || null, a.city, a.state, a.pin, a.lat ?? null, a.lng ?? null],
  )
  ok(res, address(row), 201)
})

meRouter.patch('/addresses/:id', async (req, res) => {
  const userId = req.user!.id
  const row = await tx(async (db) => {
    const current = await one('SELECT * FROM addresses WHERE id = $1 AND user_id = $2 FOR UPDATE', [req.params.id, userId], db)
    if (!current) throw notFound('Address not found')
    const before = address(current)
    const merged = parse(addressSchema, { ...before, ...req.body })
    const placeKey = (a: { line1: string; line2?: string | null; city: string; pin: string }) =>
      [a.line1, a.line2 ?? '', a.city, a.pin].map((x) => x.trim().toLowerCase()).join('|')
    const moved = placeKey(merged) !== placeKey(before)
    const samePin = (merged.lat ?? null) === (before.lat ?? null) && (merged.lng ?? null) === (before.lng ?? null)
    // A new street or PIN with the old GPS pin would send the rider to the old place: drop the pin.
    const lat = moved && samePin ? null : (merged.lat ?? null)
    const lng = moved && samePin ? null : (merged.lng ?? null)
    // Plans deliver to the most recently updated address. Only pinning a location (or editing
    // nothing else) must not quietly make this address the plan's delivery address.
    const pinOnly = !moved && ['type', 'fullName', 'phone', 'state'].every((k) => (merged as any)[k] === (before as any)[k])
    const updated = await one(
      `UPDATE addresses SET type=$3, full_name=$4, phone=$5, line1=$6, line2=$7, city=$8, state=$9, pin=$10, lat=$11, lng=$12,
              updated_at = CASE WHEN $13 THEN updated_at ELSE now() END
        WHERE id = $1 AND user_id = $2 RETURNING *`,
      [req.params.id, userId, merged.type, merged.fullName, merged.phone, merged.line1, merged.line2 || null, merged.city, merged.state, merged.pin, lat, lng, pinOnly],
      db,
    )
    // A pin added for the same place also reaches orders already placed to it and not yet delivered,
    // so the rider's Navigate button goes to the door for those too.
    if (!moved && lat != null && lng != null && !samePin) {
      await query(
        `UPDATE orders SET address = address || jsonb_build_object('lat', $3::float8, 'lng', $4::float8), updated_at = now()
          WHERE address_id = $1 AND user_id = $2 AND status NOT IN ('DELIVERED', 'CANCELLED')
            AND address->>'line1' = $5 AND COALESCE(address->>'line2', '') = $6 AND address->>'city' = $7 AND address->>'pin' = $8`,
        [req.params.id, userId, lat, lng, current.line1, current.line2 ?? '', current.city, current.pin],
        db,
      )
    }
    return updated
  })
  ok(res, address(row))
})

meRouter.delete('/addresses/:id', async (req, res) => {
  // Meal plans are delivered to a saved address: the last one can't go while a plan needs it.
  const needed = await one(
    `SELECT 1 FROM subscriptions s WHERE s.user_id = $1 AND (s.status = 'PAUSED' OR (s.status IN ('PENDING', 'ACTIVE') AND s.end_date >= $3))
        AND NOT EXISTS (SELECT 1 FROM addresses a WHERE a.user_id = $1 AND a.id <> $2) LIMIT 1`,
    [req.user!.id, req.params.id, todayIST()],
  )
  if (needed) throw badRequest('Your meal plan is delivered to this address. Add your new address first, then remove this one.')
  const row = await one('DELETE FROM addresses WHERE id = $1 AND user_id = $2 RETURNING id', [req.params.id, req.user!.id])
  if (!row) throw notFound('Address not found')
  noContent(res)
})

// ---- Pets ----
// Asked for at sign-up (name, age, weight, allergies) to suggest a meal plan and portion size.

const petSchema = z.object({
  name: z.string().trim().min(1, "Enter your pet's name").max(60),
  ageMonths: z.number().int().min(1, 'Enter an age').max(360, 'Enter an age under 30 years'),
  weightKg: z.number().min(0.5, 'Enter a weight of at least 0.5 kg').max(120, 'Enter a weight under 120 kg'),
  activity: z.enum(['LOW', 'NORMAL', 'HIGH']).default('NORMAL'),
  isNeutered: z.boolean().default(true),
  allergies: allergenList.default([]),
})

meRouter.get('/pets', async (req, res) => {
  ok(res, (await query('SELECT * FROM pets WHERE user_id = $1 ORDER BY created_at', [req.user!.id])).map(pet))
})

meRouter.post('/pets', async (req, res) => {
  const p = parse(petSchema, req.body)
  const count = await one<{ n: number }>('SELECT COUNT(*)::int AS n FROM pets WHERE user_id = $1', [req.user!.id])
  if (count!.n >= 10) throw badRequest('You can save up to 10 pets.')
  const row = await one(
    `INSERT INTO pets (user_id, name, age_months, weight_kg, activity, is_neutered, allergies)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [req.user!.id, p.name, p.ageMonths, p.weightKg, p.activity, p.isNeutered, p.allergies],
  )
  ok(res, pet(row), 201)
})

meRouter.patch('/pets/:id', async (req, res) => {
  const current = await one('SELECT * FROM pets WHERE id = $1 AND user_id = $2', [req.params.id, req.user!.id])
  if (!current) throw notFound('Pet not found')
  const merged = parse(petSchema, { ...pet(current), ...req.body })
  const row = await one(
    `UPDATE pets SET name=$3, age_months=$4, weight_kg=$5, activity=$6, is_neutered=$7, allergies=$8, updated_at=now()
      WHERE id = $1 AND user_id = $2 RETURNING *`,
    [current.id, req.user!.id, merged.name, merged.ageMonths, merged.weightKg, merged.activity, merged.isNeutered, merged.allergies],
  )
  ok(res, pet(row))
})

meRouter.delete('/pets/:id', async (req, res) => {
  const row = await one('DELETE FROM pets WHERE id = $1 AND user_id = $2 RETURNING id', [req.params.id, req.user!.id])
  if (!row) throw notFound('Pet not found')
  noContent(res)
})

// ---- Kindness impact ----
// Counts only orders and meal plans that are paid in full and not cancelled.

meRouter.get('/impact', async (req, res) => {
  const rows = await query(
    `SELECT o.id,
            COALESCE(SUM(oi.price * oi.quantity), 0)::bigint AS item_total,
            COALESCE(SUM(oi.quantity) FILTER (WHERE p.is_community_meal), 0)::int AS community_bowls,
            (SELECT COALESCE(SUM(cc.amount), 0) FROM campaign_contributions cc
              WHERE cc.order_id = o.id AND cc.status = 'SUCCESS')::bigint AS contributed,
            o.community_meals, o.community_meal_price, o.kind
       FROM orders o
       LEFT JOIN order_items oi ON oi.order_id = o.id
       LEFT JOIN products p ON p.id = oi.product_id
      WHERE o.user_id = $1 AND o.status <> 'CANCELLED' AND o.payment_status = 'SETTLED'
      GROUP BY o.id, o.community_meals, o.community_meal_price, o.kind`,
    [req.user!.id],
  )
  let kindnessRupees = 0
  let communityBowls = 0
  for (const r of rows) {
    // 5% of the item total in rupees, rounded per order (as the app has always shown it), plus contributions
    // and the community dog meals added at checkout (each one feeds one dog).
    const meals = r.community_meals * r.community_meal_price
    kindnessRupees += Math.round((r.item_total / 100) * 0.05) + Math.round(r.contributed / 100) + Math.round(meals / 100)
    communityBowls += r.community_bowls + r.community_meals
  }
  // Meal plans (dish plans and meal-plan subscriptions) are orders too: 5% of each plan paid in full counts,
  // once it has started (a plan still awaiting payment, or cancelled, does not).
  const plans = await query(
    `SELECT price FROM subscriptions
      WHERE user_id = $1 AND payment_status = 'SETTLED' AND status NOT IN ('PENDING', 'CANCELLED')`,
    [req.user!.id],
  )
  for (const p of plans) kindnessRupees += Math.round((p.price / 100) * 0.05)
  // Paid meal sponsorships (no food) count on the meter above, but are not orders.
  const foodOrders = rows.filter((r) => r.kind !== 'SPONSORSHIP').length
  ok(res, { paidOrders: foodOrders + plans.length, communityDogsFed: communityBowls, kindnessRupees })
})

// ---- Invite friends and credit ----

/** The customer's invite code, credit balance, and what referrals give right now. */
meRouter.get('/rewards', async (req, res) => {
  const user = req.user!
  const [code, settings, counts, me, ledger, welcome] = await Promise.all([
    ensureReferralCode(user),
    referralSettings(),
    one(
      `SELECT COUNT(*)::int AS joined, COUNT(*) FILTER (WHERE referral_rewarded_at IS NOT NULL)::int AS rewarded
         FROM users WHERE referred_by = $1`,
      [user.id],
    ),
    one('SELECT credit_balance FROM users WHERE id = $1', [user.id]),
    query('SELECT amount, reason, created_at FROM credit_ledger WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20', [user.id]),
    welcomeDiscount(user.id, Number.MAX_SAFE_INTEGER),
  ])
  ok(res, {
    referralCode: code,
    creditBalance: me?.credit_balance ?? 0,
    referralsEnabled: settings.enabled,
    rewardAmount: settings.rewardAmount,
    friendDiscount: settings.friendDiscount,
    friendsJoined: counts?.joined ?? 0,
    friendsRewarded: counts?.rewarded ?? 0,
    /** Money off this customer's first order because a friend invited them, if they still have it. */
    welcomeDiscount: welcome?.amount ?? 0,
    history: ledger.map((l) => ({ amount: l.amount, reason: l.reason, createdAt: l.created_at })),
  })
})
