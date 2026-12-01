// Copies everything from the old Nom Nom Tails database (the Prisma "dogdash" schema) into this one.
// It only READS the old database. Run it on an empty new database; running it again skips rows already copied.
//
//   LEGACY_DATABASE_URL=postgres://user:pass@host:5432/dogdash npm run import-legacy
//
// Options (env):
//   LEGACY_IMAGE_BASE  old public image prefix, rewritten to /storage/dog-dash (default https://nomnomtails.com/storage/dog-dash)
//   DRY_RUN=1          do everything in a transaction and roll it back at the end
import pg from 'pg'

// Old timestamps have no time zone and are UTC.
process.env.TZ = 'UTC'
import { pool } from '../src/db.js'
import { migrate } from '../src/migrate.js'

const legacyUrl = process.env.LEGACY_DATABASE_URL
if (!legacyUrl) {
  console.error('Set LEGACY_DATABASE_URL to the old database')
  process.exit(1)
}
const imageBase = (process.env.LEGACY_IMAGE_BASE ?? 'https://nomnomtails.com/storage/dog-dash').replace(/\/$/, '')
const dryRun = process.env.DRY_RUN === '1'

const legacy = new pg.Client({ connectionString: legacyUrl })
await legacy.connect()
// Belt and braces: the old database is never written to.
await legacy.query('SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY')
await legacy.query('BEGIN READ ONLY')

const read = async (sql: string) => (await legacy.query(sql)).rows
const image = (url: string | null) => (url && url.startsWith(imageBase) ? `/storage/dog-dash${url.slice(imageBase.length)}` : url)
// Calendar dates are read in India time, so both UTC-midnight and IST-midnight storage give the intended day.
const dateOnly = (d: Date | string | null) =>
  d == null ? null : new Date(new Date(d).getTime() + 330 * 60 * 1000).toISOString().slice(0, 10)

await migrate(() => {})
const db = await pool.connect()
const counts: Record<string, number> = {}
const notes: string[] = []
const bump = (k: string, n = 1) => (counts[k] = (counts[k] ?? 0) + n)

try {
  await db.query('BEGIN')

  // ---- Users ----
  const userMap = new Map<string, string>() // old id -> new id
  for (const u of await read('SELECT * FROM "User" ORDER BY "createdAt"')) {
    const role = u.role === 'SUPER_ADMIN' || u.role === 'ADMIN' ? 'ADMIN' : 'CUSTOMER'
    if (u.role === 'CHEF' || u.role === 'DELIVERY_PARTNER') notes.push(`${u.email} was ${u.role}; imported as a customer account`)
    const existing = (await db.query('SELECT id FROM users WHERE lower(email) = lower($1)', [u.email])).rows[0]
    if (existing) {
      userMap.set(u.id, existing.id)
      if (existing.id !== u.id) notes.push(`${u.email} already existed here; kept the existing account`)
      continue
    }
    await db.query(
      `INSERT INTO users (id, name, email, phone, password_hash, role, is_loyalty, is_active, created_at, updated_at)
       VALUES ($1,$2,lower($3),$4,$5,$6,$7,$8,$9,$10)`,
      [u.id, u.name, u.email, u.phone, u.password, role, u.isLoyalty ?? false, u.isActive ?? true, u.createdAt, u.updatedAt],
    )
    userMap.set(u.id, u.id)
    bump('users')
  }
  const uid = (old: string) => {
    const id = userMap.get(old)
    if (!id) throw new Error(`Unknown user ${old}`)
    return id
  }

  // ---- Addresses ----
  for (const a of await read('SELECT * FROM "Address" ORDER BY "createdAt"')) {
    if (a.isCurrentLocation) {
      if (a.lat == null || a.lng == null) continue
      await db.query(
        `INSERT INTO current_locations (user_id, lat, lng, display_name, updated_at) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (user_id) DO NOTHING`,
        [uid(a.userId), a.lat, a.lng, a.displayName ?? '', a.updatedAt ?? a.createdAt],
      )
      bump('current locations')
      continue
    }
    const r = await db.query(
      `INSERT INTO addresses (id, user_id, type, full_name, phone, line1, line2, city, state, pin, lat, lng, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) ON CONFLICT (id) DO NOTHING`,
      [
        a.id, uid(a.userId), a.type ?? 'HOME', a.fullName ?? '', a.phone ?? '', a.line1 ?? '', a.line2, a.city ?? '', a.state ?? '',
        a.pin ?? '', a.lat, a.lng, a.createdAt, a.updatedAt ?? a.createdAt,
      ],
    )
    bump('addresses', r.rowCount ?? 0)
  }

  // ---- Dishes and products -> products ----
  let sort = 0
  for (const table of ['Dish', 'Product']) {
    for (const p of await read(`SELECT * FROM "${table}" ORDER BY "createdAt"`)) {
      const r = await db.query(
        `INSERT INTO products (id, name, description, price, image_url, is_active, sort_order, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (id) DO NOTHING`,
        [p.id, p.name, p.description ?? '', p.price, image(p.imageUrl), p.isActive, sort++, p.createdAt, p.updatedAt ?? p.createdAt],
      )
      bump(table === 'Dish' ? 'dishes' : 'products', r.rowCount ?? 0)
    }
  }

  // ---- Meal plans ----
  for (const m of await read('SELECT * FROM "MealPlan" ORDER BY "createdAt"')) {
    const r = await db.query(
      `INSERT INTO meal_plans (id, name, description, price, image_url, is_active, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (id) DO NOTHING`,
      [m.id, m.name, m.description ?? '', m.price, image(m.imageUrl), m.isActive, m.createdAt, m.updatedAt ?? m.createdAt],
    )
    bump('meal plans', r.rowCount ?? 0)
  }
  for (const [i, d] of (await read('SELECT * FROM "MealPlanDish"')).entries()) {
    await db.query(
      `INSERT INTO meal_plan_items (id, meal_plan_id, product_id, sort_order) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
      [d.id, d.mealPlanId, d.dishId, i],
    )
  }

  // ---- Time slots ----
  const slots = new Map<string, any>()
  for (const s of await read('SELECT * FROM "TimeSlot"')) {
    slots.set(s.id, s)
    const r = await db.query(
      `INSERT INTO time_slots (id, day, start_time, end_time, is_active, created_at) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING`,
      [s.id, s.day, s.startTime, s.endTime, s.isActive, s.createdAt ?? new Date()],
    )
    bump('time slots', r.rowCount ?? 0)
  }
  const label = (id: string | null) => {
    const s = id ? slots.get(id) : null
    return s ? `${s.day} ${s.startTime}-${s.endTime}` : null
  }

  // ---- Cart ----
  for (const c of await read('SELECT * FROM "CartItem"')) {
    const productId = c.dishId ?? c.productId
    if (!productId) continue
    await db.query(
      `INSERT INTO cart_items (user_id, product_id, kind, quantity, created_at) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
      [uid(c.userId), productId, c.dishId ? 'dish' : 'product', c.quantity, c.createdAt ?? new Date()],
    )
    bump('cart lines')
  }

  // ---- Subscriptions ----
  const planPrice = new Map((await read('SELECT id, price FROM "MealPlan"')).map((m) => [m.id, m.price]))
  for (const s of await read('SELECT * FROM "Subscription" ORDER BY "createdAt"')) {
    const r = await db.query(
      `INSERT INTO subscriptions (id, user_id, meal_plan_id, time_slot_id, slot_label, start_date, end_date, is_auto_renew, price, status, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT (id) DO NOTHING`,
      [
        s.id, uid(s.customerId), s.mealPlanId, s.timeSlotId, label(s.timeSlotId), dateOnly(s.startDate), dateOnly(s.endDate),
        s.isAutoRenew, planPrice.get(s.mealPlanId) ?? 0, s.status, s.createdAt, s.updatedAt ?? s.createdAt,
      ],
    )
    bump('subscriptions', r.rowCount ?? 0)
  }

  // ---- Orders ----
  const prices = new Map<string, any>()
  for (const p of await read('SELECT id, name, description, price, "imageUrl" FROM "Dish" UNION ALL SELECT id, name, description, price, "imageUrl" FROM "Product"'))
    prices.set(p.id, p)
  const settlements = new Map((await read('SELECT * FROM "Settlement"')).map((s) => [s.orderId, s]))
  const payments = new Map<string, any>()
  for (const p of await read('SELECT p.*, s."orderId" FROM "Payment" p JOIN "Settlement" s ON s.id = p."settlementId" ORDER BY p."paidAt"'))
    payments.set(p.orderId, p) // last method used
  const items = await read('SELECT * FROM "OrderItem"')

  for (const o of await read('SELECT * FROM "Order" ORDER BY "createdAt"')) {
    const lines = items.filter((i) => i.orderId === o.id)
    const st = settlements.get(o.id)
    const computed = lines.reduce((sum, l) => sum + (prices.get(l.dishId ?? l.productId)?.price ?? 0) * l.quantity, 0)
    const total = st?.totalAmount ?? computed
    const status = o.status === 'AWAITING_APPROVAL' ? 'PENDING' : o.status
    if (o.status === 'AWAITING_APPROVAL') bump('orders awaiting approval -> pending')
    const address = {
      type: o.deliveryAddressType ?? 'HOME',
      fullName: o.deliveryFullName,
      phone: o.deliveryPhone,
      line1: o.deliveryLine1,
      line2: o.deliveryLine2,
      city: o.deliveryCity,
      state: o.deliveryState,
      pin: o.deliveryPin,
      lat: o.deliveryLat,
      lng: o.deliveryLng,
    }
    const r = await db.query(
      `INSERT INTO orders (id, user_id, status, delivery_date, time_slot_id, slot_label, address, total_amount,
                           paid_amount, payment_status, payment_method, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT (id) DO NOTHING`,
      [
        o.id, uid(o.customerId), status, dateOnly(o.deliveryDate), o.timeSlotId, label(o.timeSlotId), address, total,
        st?.paidAmount ?? 0, st?.status ?? 'UNSETTLED', payments.get(o.id)?.method ?? null, o.createdAt, o.updatedAt ?? o.createdAt,
      ],
    )
    if (!r.rowCount) continue
    bump('orders')
    for (const l of lines) {
      const id = l.dishId ?? l.productId
      const p = prices.get(id)
      await db.query(
        `INSERT INTO order_items (id, order_id, product_id, kind, name, description, price, image_url, quantity)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [l.id, o.id, id, l.dishId ? 'dish' : 'product', p?.name ?? 'Removed item', p?.description ?? '', p?.price ?? 0, image(p?.imageUrl ?? null), l.quantity],
      )
      bump('order lines')
    }
    if (st && computed !== st.totalAmount) bump('orders whose total differs from current prices (kept old total)')
  }

  // ---- Kindness campaigns ----
  for (const c of await read('SELECT * FROM "Campaign" ORDER BY "createdAt"')) {
    const r = await db.query(
      `INSERT INTO campaigns (id, name, description, image_url, cost_amount, is_active, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (id) DO NOTHING`,
      [c.id, c.name, c.description ?? '', image(c.imageUrl), c.costAmount, c.status === 'ACTIVE', c.createdAt, c.updatedAt ?? c.createdAt],
    )
    bump('campaigns', r.rowCount ?? 0)
  }
  for (const c of await read('SELECT * FROM "CampaignContribution"')) {
    const r = await db.query(
      `INSERT INTO campaign_contributions (id, campaign_id, user_id, amount, status, created_at) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING`,
      [c.id, c.campaignId, userMap.get(c.customerId) ?? null, c.amount, c.status, c.createdAt],
    )
    bump('campaign contributions', r.rowCount ?? 0)
  }

  // ---- Notifications ----
  for (const n of await read('SELECT * FROM "Notification"')) {
    const r = await db.query(
      `INSERT INTO notifications (id, user_id, type, title, body, is_read, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING`,
      [n.id, uid(n.userId), n.type, n.title, n.body, n.isRead, n.createdAt],
    )
    bump('notifications', r.rowCount ?? 0)
  }

  const ingredients = (await read('SELECT COUNT(*)::int AS n FROM "Ingredient"'))[0]?.n ?? 0
  if (ingredients) notes.push(`${ingredients} kitchen ingredients were not copied (the new backend does not track ingredient stock)`)

  if (dryRun) {
    await db.query('ROLLBACK')
    console.log('DRY RUN: nothing was saved.')
  } else {
    await db.query('COMMIT')
  }
  console.log('Copied:')
  for (const [k, v] of Object.entries(counts)) console.log(`  ${k}: ${v}`)
  for (const n of notes) console.log(`Note: ${n}`)
} catch (err) {
  await db.query('ROLLBACK')
  console.error('Import failed, nothing was saved:', err)
  process.exitCode = 1
} finally {
  db.release()
  await legacy.query('ROLLBACK').catch(() => {})
  await legacy.end()
  await pool.end()
}
