// Admin tools: dish capacity, coupons, referral credit, payment tracker, kitchen sheet, delivery run,
// subscription calendar, customer view, sales, CSV export and the installable admin app.
// Run with TEST_DATABASE_URL=postgres://... npm test (the database is wiped first).
process.env.NODE_ENV = 'test'
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/nomnom_test'
process.env.UPLOAD_DIR = '/tmp/nomnom-test-uploads'
process.env.PUBLIC_URL = 'https://api.example.test'
process.env.CORS_ORIGINS = 'https://nomnomtails.in'

import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import request from 'supertest'

const { pool } = await import('../src/db.js')
const { migrate } = await import('../src/migrate.js')
const { createApp } = await import('../src/app.js')
const { hashPassword } = await import('../src/auth.js')
const { addDays, todayIST, weekdayOf } = await import('../src/dates.js')

const app = createApp()
const auth = (t: string) => ({ Authorization: `Bearer ${t}` })
const day2 = addDays(todayIST(), 2)
let admin = ''
let asha = '' // existing customer who invites a friend
let ashaId = ''
let ashaAddress = ''
let bowl = ''
let treat = ''
let plan = ''

async function signUp(name: string, email: string, referralCode?: string) {
  const res = await request(app).post('/api/auth/register').send({ name, email, password: 'kindness123', referralCode })
  return res
}

async function addAddress(token: string, pin = '560092') {
  const res = await request(app)
    .post('/api/me/addresses')
    .set(auth(token))
    .send({ fullName: 'Home', phone: '9876543210', line1: '1 Main Rd', city: 'Bengaluru', state: 'Karnataka', pin })
  return res.body.data.id as string
}

function order(token: string, addressId: string, items: { dishId: string; quantity: number }[], extra: object = {}, deliveryDate = day2) {
  return request(app).post('/api/customer/orders').set(auth(token)).send({ items, deliveryDate, addressId, ...extra })
}

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await migrate(() => {})
  await pool.query(`INSERT INTO users (name, email, password_hash, role) VALUES ('Owner', 'owner@example.com', $1, 'ADMIN')`, [
    await hashPassword('owner-password'),
  ])
  admin = (await request(app).post('/api/auth/login').send({ email: 'owner@example.com', password: 'owner-password' })).body.data.token
  const a = await signUp('Asha Rao', 'asha@example.com')
  asha = a.body.data.token
  ashaId = a.body.data.user.id
  ashaAddress = await addAddress(asha)
  bowl = (await request(app).post('/api/admin/products').set(auth(admin)).send({ name: 'Chicken Bowl', price: 20000, dailyCapacity: 5 })).body.data.id
  treat = (await request(app).post('/api/admin/products').set(auth(admin)).send({ name: 'Pumpkin Treat', price: 5000 })).body.data.id
  plan = (await request(app).post('/api/admin/meal-plans').set(auth(admin)).send({ name: 'Daily Bowl Plan', price: 300000, dishIds: [bowl] })).body.data.id
})

after(() => pool.end())

describe('dish capacity', () => {
  test('a date is closed for a dish once its daily capacity is booked', async () => {
    const avail0 = await request(app).get('/api/availability')
    assert.equal(avail0.status, 200)
    assert.deepEqual(avail0.body.data, [{ productId: bowl, dailyCapacity: 5, booked: {} }])

    assert.equal((await order(asha, ashaAddress, [{ dishId: bowl, quantity: 3 }])).status, 201)
    const tooMany = await order(asha, ashaAddress, [{ dishId: bowl, quantity: 3 }])
    assert.equal(tooMany.status, 409)
    assert.equal(tooMany.body.error.code, 'SOLD_OUT')
    assert.match(tooMany.body.error.message, /Only 2 × Chicken Bowl left/)

    const ok2 = await order(asha, ashaAddress, [{ dishId: bowl, quantity: 2 }, { dishId: treat, quantity: 1 }])
    assert.equal(ok2.status, 201)
    const full = await order(asha, ashaAddress, [{ dishId: bowl, quantity: 1 }])
    assert.equal(full.status, 409)
    assert.match(full.body.error.message, /fully booked/)
    // Another date is still open.
    assert.equal((await order(asha, ashaAddress, [{ dishId: bowl, quantity: 1 }], {}, addDays(day2, 1))).status, 201)

    const avail = (await request(app).get('/api/availability')).body.data[0]
    assert.equal(avail.booked[day2], 5)
    assert.equal(avail.booked[addDays(day2, 1)], 1)

    // Cancelling frees the portions again.
    await request(app).patch(`/api/admin/orders/${ok2.body.data.id}`).set(auth(admin)).send({ status: 'CANCELLED' })
    assert.equal((await request(app).get('/api/availability')).body.data[0].booked[day2], 3)

    // Removing the limit lets anything through.
    await request(app).patch(`/api/admin/products/${bowl}`).set(auth(admin)).send({ dailyCapacity: null })
    assert.deepEqual((await request(app).get('/api/availability')).body.data, [])
  })
})

describe('coupons', () => {
  test('admin creates coupons; checkout checks and applies them with their limits', async () => {
    const created = await request(app)
      .post('/api/admin/coupons')
      .set(auth(admin))
      .send({ code: ' welcome10 ', description: '10% off', kind: 'PERCENT', value: 10, maxDiscount: 3000, minOrder: 10000, perCustomerLimit: 1 })
    assert.equal(created.status, 201)
    assert.equal(created.body.data.code, 'WELCOME10')
    assert.equal((await request(app).post('/api/admin/coupons').set(auth(admin)).send({ code: 'WELCOME10', kind: 'FLAT', value: 100 })).status, 409)
    assert.equal((await request(app).post('/api/admin/coupons').set(auth(admin)).send({ code: 'BAD', kind: 'PERCENT', value: 150 })).status, 400)

    const check = (code: string, subtotal: number) => request(app).post('/api/customer/coupons/check').set(auth(asha)).send({ code, subtotal })
    assert.equal((await check('nope', 50000)).body.error.code, 'INVALID_COUPON')
    assert.match((await check('welcome10', 5000)).body.error.message, /at least ₹100/)
    // 10% of ₹1000 = ₹100, capped at ₹30.
    assert.deepEqual((await check('welcome10', 100000)).body.data, { code: 'WELCOME10', discount: 3000, label: '10% off' })
    assert.equal((await check('welcome10', 20000)).body.data.discount, 2000)

    const placed = await order(asha, ashaAddress, [{ dishId: treat, quantity: 4 }], { couponCode: 'Welcome10' })
    assert.equal(placed.status, 201)
    assert.equal(placed.body.data.settlement.totalAmount, 18000)
    assert.deepEqual(placed.body.data.discount, { amount: 2000, label: '10% off', couponCode: 'WELCOME10' })

    // One use per customer.
    const again = await order(asha, ashaAddress, [{ dishId: treat, quantity: 4 }], { couponCode: 'WELCOME10' })
    assert.equal(again.status, 400)
    assert.equal(again.body.error.code, 'INVALID_COUPON')

    const list = (await request(app).get('/api/admin/coupons').set(auth(admin))).body.data
    assert.equal(list[0].uses, 1)
    assert.equal(list[0].discountGiven, 2000)

    // Expired and switched-off coupons are refused; a used coupon is switched off rather than deleted.
    const old = (await request(app).post('/api/admin/coupons').set(auth(admin)).send({ code: 'OLD', kind: 'FLAT', value: 500, endsOn: addDays(todayIST(), -1) })).body.data
    assert.match((await check('OLD', 50000)).body.error.message, /expired/)
    assert.equal((await request(app).delete(`/api/admin/coupons/${old.id}`).set(auth(admin))).status, 204)
    assert.equal((await request(app).delete(`/api/admin/coupons/${list[0].id}`).set(auth(admin))).status, 204)
    const after = (await request(app).get('/api/admin/coupons').set(auth(admin))).body.data
    assert.equal(after.length, 1)
    assert.equal(after[0].isActive, false)
  })
})

describe('referrals and credit', () => {
  test('a friend gets money off their first order and the referrer earns credit once it is paid', async () => {
    const mine = (await request(app).get('/api/me/rewards').set(auth(asha))).body.data
    assert.match(mine.referralCode, /^ASHA[A-Z2-9]{4}$/)
    assert.equal(mine.referralsEnabled, false)

    assert.equal((await signUp('Bad', 'bad@example.com', 'NOPE123')).status, 400)
    const friend = await signUp('Kiran', 'kiran@example.com', mine.referralCode.toLowerCase())
    assert.equal(friend.status, 201)
    const kiran = friend.body.data.token
    const kiranAddress = await addAddress(kiran, '560024')

    // Referrals are off: no welcome discount yet.
    assert.equal((await request(app).get('/api/me/rewards').set(auth(kiran))).body.data.welcomeDiscount, 0)
    const put = await request(app).put('/api/admin/referrals/settings').set(auth(admin)).send({ enabled: true, rewardAmount: 7500, friendDiscount: 5000 })
    assert.deepEqual(put.body.data, { enabled: true, rewardAmount: 7500, friendDiscount: 5000 })
    assert.equal((await request(app).get('/api/me/rewards').set(auth(kiran))).body.data.welcomeDiscount, 5000)

    const first = await order(kiran, kiranAddress, [{ dishId: treat, quantity: 2 }])
    assert.equal(first.status, 201)
    assert.equal(first.body.data.settlement.totalAmount, 5000)
    assert.equal(first.body.data.discount.label, 'Welcome gift from a friend')
    // Only the first order gets it.
    assert.equal((await order(kiran, kiranAddress, [{ dishId: treat, quantity: 2 }])).body.data.settlement.totalAmount, 10000)

    // Paying the friend's first order credits the referrer once.
    await request(app).patch(`/api/admin/orders/${first.body.data.id}`).set(auth(admin)).send({ paidAmount: 5000, paymentMethod: 'UPI' })
    let rewards = (await request(app).get('/api/me/rewards').set(auth(asha))).body.data
    assert.equal(rewards.creditBalance, 7500)
    assert.equal(rewards.friendsJoined, 1)
    assert.equal(rewards.friendsRewarded, 1)

    // Spending credit at checkout, and getting it back if the order is cancelled.
    const spent = await order(asha, ashaAddress, [{ dishId: treat, quantity: 1 }], { useCredit: true })
    assert.equal(spent.status, 201)
    assert.equal(spent.body.data.creditUsed, 5000)
    assert.equal(spent.body.data.settlement.totalAmount, 0)
    assert.equal(spent.body.data.settlement.status, 'SETTLED')
    rewards = (await request(app).get('/api/me/rewards').set(auth(asha))).body.data
    assert.equal(rewards.creditBalance, 2500)
    await request(app).patch(`/api/admin/orders/${spent.body.data.id}`).set(auth(admin)).send({ status: 'CANCELLED' })
    rewards = (await request(app).get('/api/me/rewards').set(auth(asha))).body.data
    assert.equal(rewards.creditBalance, 7500)
    assert.equal(rewards.history[0].reason, 'Order cancelled, credit returned')

    // A friend whose first order is fully covered (here by the welcome gift) rewards the referrer without a payment...
    const leela = (await signUp('Leela', 'leela@example.com', mine.referralCode)).body.data.token
    const leelaAddress = await addAddress(leela)
    const free = await order(leela, leelaAddress, [{ dishId: treat, quantity: 1 }])
    assert.equal(free.body.data.settlement.totalAmount, 0)
    assert.equal(free.body.data.settlement.status, 'SETTLED')
    // ...but only once the owner confirms it: placing and cancelling free orders earns nothing.
    assert.equal((await request(app).get('/api/me/rewards').set(auth(asha))).body.data.creditBalance, 7500)
    await request(app).patch(`/api/admin/orders/${free.body.data.id}`).set(auth(admin)).send({ status: 'CONFIRMED' })
    assert.equal((await request(app).get('/api/me/rewards').set(auth(asha))).body.data.creditBalance, 15000)

    const admin_ = (await request(app).get('/api/admin/referrals').set(auth(admin))).body.data
    assert.equal(admin_.referrals.length, 2)
    assert.equal(admin_.totals.earned, 15000)
    assert.equal(admin_.totals.outstanding, 15000)
  })
})

describe('running the business', () => {
  let subId = ''

  test('kitchen sheet totals portions per dish and lists subscription deliveries and allergies', async () => {
    // Pet food is paid in advance: Kitchen shows an order once it's paid. Treat today's unpaid ones as
    // confirmed for this check only, then put them back, so the payment tests below still see them unpaid.
    const unpaid = (await pool.query("UPDATE orders SET status = 'CONFIRMED' WHERE status = 'PENDING' AND payment_status <> 'SETTLED' RETURNING id")).rows.map((r) => r.id)
    await request(app).post('/api/me/pets').set(auth(asha)).send({ name: 'Bruno', ageMonths: 30, weightKg: 18, allergies: ['chicken'] })
    const deliveryDay = weekdayOf(day2)
    const sub = await request(app)
      .post('/api/customer/subscriptions')
      .set(auth(asha))
      .send({ mealPlanId: plan, deliveryDay, startDate: addDays(todayIST(), 1), endDate: addDays(todayIST(), 30) })
    subId = sub.body.data.id
    await pool.query("UPDATE subscriptions SET status = 'ACTIVE' WHERE status = 'PENDING'") // paid and confirmed by the admin
    const k = (await request(app).get(`/api/admin/kitchen?date=${day2}`).set(auth(admin))).body.data
    assert.equal(k.date, day2)
    const bowlRow = k.dishes.find((d: any) => d.name === 'Chicken Bowl')
    assert.equal(bowlRow.quantity, 3) // the cancelled order's 2 don't count
    assert.deepEqual(k.plans, [{ name: 'Daily Bowl Plan', deliveries: 1, dishes: ['Chicken Bowl'] }])
    assert.deepEqual(k.allergies, [{ owner: 'Asha Rao', pet: 'Bruno', allergies: ['chicken'] }])
    assert.ok(k.packing.length >= 2)
    await pool.query("UPDATE orders SET status = 'PENDING' WHERE id = ANY($1)", [unpaid])
  })

  test('delivery run groups stops by zone and marks subscription deliveries', async () => {
    const d = (await request(app).get(`/api/admin/deliveries?date=${day2}`).set(auth(admin))).body.data
    assert.ok(d.groups.length >= 1)
    const stops = d.groups.flatMap((g: any) => g.stops)
    const subStop = stops.find((s: any) => s.kind === 'subscription')
    assert.equal(subStop.status, 'SCHEDULED')
    assert.equal(subStop.address.pin, '560092')
    assert.equal(subStop.zone, 'Core North & Northwest')
    const mark = await request(app).put(`/api/admin/subscription-deliveries/${subId}/${day2}`).set(auth(admin)).send({ status: 'DELIVERED' })
    assert.equal(mark.status, 200)
    const again = (await request(app).get(`/api/admin/deliveries?date=${day2}`).set(auth(admin))).body.data
    assert.equal(again.groups.flatMap((g: any) => g.stops).find((s: any) => s.kind === 'subscription').status, 'DELIVERED')
    assert.equal(again.totals.delivered, 1)
  })

  test('kitchen sheet and delivery run download as PDFs to share', async () => {
    const binary = (res: any, cb: (err: Error | null, body: Buffer) => void) => {
      const parts: Buffer[] = []
      res.on('data', (c: Buffer) => parts.push(c))
      res.on('end', () => cb(null, Buffer.concat(parts)))
    }
    for (const [path, name] of [['kitchen', 'kitchen-sheet'], ['deliveries', 'delivery-run']]) {
      const res = await request(app).get(`/api/admin/${path}.pdf?date=${day2}`).set(auth(admin)).buffer(true).parse(binary)
      assert.equal(res.status, 200, path)
      assert.equal(res.headers['content-type'], 'application/pdf')
      assert.match(res.headers['content-disposition'], new RegExp(`${name}-${day2}\\.pdf`))
      assert.equal(res.body.subarray(0, 5).toString(), '%PDF-')
      assert.ok(res.body.length > 2000)
      // Each delivery stop carries a tap-to-navigate Google Maps link.
      if (path === 'deliveries') assert.match(res.body.toString('latin1'), /\/URI \(https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=[^)]*560092/)
    }
    // An empty day still makes a PDF.
    const empty = await request(app).get(`/api/admin/deliveries.pdf?date=${addDays(todayIST(), 200)}`).set(auth(admin)).buffer(true).parse(binary)
    assert.equal(empty.status, 200)
    assert.equal((await request(app).get(`/api/admin/kitchen.pdf?date=${day2}`).set(auth(asha))).status, 403)
  })

  test('Google Maps links prefer the GPS pin, else road parts + area + PIN, and route through stops in order', async () => {
    const { navUrl, placeOf, routeUrl } = await import('../src/maps.js')
    assert.equal(navUrl({ lat: 12.97, lng: 77.59, line1: 'x' }), 'https://www.google.com/maps/dir/?api=1&destination=12.97%2C77.59&travelmode=driving')
    assert.equal(placeOf({ lat: '12.97', lng: '77.59' }), '12.97,77.59')
    // Dipak's real case: house name and landmark made Google Maps give up.
    const typed = { line1: 'No 51/3 Harani Sitaram nilaya ,13th cross ,6th main', line2: 'Opposite sudha Sadan apartment', city: 'Bangalore', pin: '560003' }
    assert.equal(placeOf(typed, 'Malleswaram'), '13th cross, 6th main, Malleswaram, Bangalore 560003')
    assert.equal(placeOf({ line1: 'Flat 4B, Green Heights', city: 'Bengaluru', pin: '560092' }, 'Bengaluru'), 'Bengaluru 560092')
    assert.equal(placeOf({ line1: '#12, 1st Main Road, HSR Layout', city: 'Bengaluru', pin: '560102' }), '1st Main Road, HSR Layout, Bengaluru 560102')
    assert.equal(navUrl(null), '')
    const r = new URL(routeUrl([{ address: { lat: 1, lng: 2 } }, { address: null }, { address: typed, area: 'Malleswaram' }, { address: { lat: 5, lng: 6 } }]))
    assert.equal(r.searchParams.get('destination'), '5,6')
    assert.equal(r.searchParams.get('waypoints'), '1,2|13th cross, 6th main, Malleswaram, Bangalore 560003')
  })

  test('payment tracker shows collected by method, pending amounts and sends reminders', async () => {
    await request(app).patch(`/api/admin/subscriptions/${subId}`).set(auth(admin)).send({ paidAmount: 100000, paymentMethod: 'CASH' })
    const p = (await request(app).get('/api/admin/payments').set(auth(admin))).body.data
    assert.equal(p.collected.total, 5000 + 100000)
    assert.deepEqual(p.collected.byMethod.map((m: any) => m.method).sort(), ['CASH', 'UPI'])
    assert.ok(p.pending.some((x: any) => x.kind === 'subscription' && x.due === 300000 - 100000))
    assert.equal(p.byDay.at(-1).amount, 105000)
    const pendingOrder = p.pending.find((x: any) => x.kind === 'order')
    const r = await request(app).post('/api/admin/payments/remind').set(auth(admin)).send({ kind: 'order', id: pendingOrder.id })
    assert.equal(r.body.data.sent, true)
    // A correction is recorded as the difference.
    await request(app).patch(`/api/admin/subscriptions/${subId}`).set(auth(admin)).send({ paidAmount: 90000 })
    const p2 = (await request(app).get('/api/admin/payments').set(auth(admin))).body.data
    assert.equal(p2.collected.total, 5000 + 90000)
  })

  test('subscription calendar lists deliveries, skips and plans ending soon', async () => {
    const c = (await request(app).get('/api/admin/subscription-calendar?days=14').set(auth(admin))).body.data
    assert.equal(c.calendar.length, 14)
    assert.ok(c.calendar.find((d: any) => d.date === day2).deliveries.some((x: any) => x.subscriptionId === subId))
    assert.equal(c.counts.active, 1)
  })

  test('customer view shows pets, orders, notes and credit', async () => {
    await request(app).patch(`/api/admin/users/${ashaId}`).set(auth(admin)).send({ adminNote: 'Ring the bell twice' })
    const u = (await request(app).get(`/api/admin/users/${ashaId}`).set(auth(admin))).body.data
    assert.equal(u.adminNote, 'Ring the bell twice')
    assert.deepEqual(u.allergies, ['chicken'])
    assert.equal(u.pets[0].name, 'Bruno')
    assert.equal(u.creditBalance, 15000)
    assert.deepEqual(u.referrals.map((r: any) => r.name).sort(), ['Kiran', 'Leela'])
    assert.ok(u.orders.length >= 4)
    assert.equal(u.subscriptions.length, 1)
  })

  test('sales dashboard totals revenue, top dishes, repeat customers and areas', async () => {
    // Only confirmed or paid orders are sales: an unpaid new booking isn't counted yet.
    const before = (await request(app).get('/api/admin/sales?days=7').set(auth(admin))).body.data
    assert.equal(before.totals.buyers, 2) // Kiran paid one order, Leela's was free
    const open = (await request(app).get('/api/admin/orders?status=PENDING&limit=500').set(auth(admin))).body.data
    for (const o of open) {
      if (o.settlement.paidAmount === 0) await request(app).patch(`/api/admin/orders/${o.id}`).set(auth(admin)).send({ paidAmount: o.settlement.totalAmount })
    }
    const s = (await request(app).get('/api/admin/sales?days=7').set(auth(admin))).body.data
    assert.equal(s.daily.length, 7)
    assert.ok(s.totals.revenue > 0)
    assert.ok(s.topDishes.length >= 1)
    assert.equal(s.totals.buyers, 3)
    assert.equal(s.totals.repeatBuyers, 2)
    assert.equal(s.totals.repeatRate, 67)
    assert.ok(s.areas.some((a: any) => a.area === 'Sahakar Nagar & Amruthahalli'))
  })

  test('CSV exports for orders, payments and customers', async () => {
    const o = await request(app).get('/api/admin/export/orders.csv').set(auth(admin))
    assert.equal(o.status, 200)
    assert.match(o.headers['content-type'], /text\/csv/)
    assert.match(o.headers['content-disposition'], /attachment; filename="orders-/)
    assert.match(o.text, /Order ID,Placed at,Delivery date/)
    assert.match(o.text, /WELCOME10/)
    const p = await request(app).get('/api/admin/export/payments.csv').set(auth(admin))
    assert.match(p.text, /Daily Bowl Plan subscription/)
    const c = await request(app).get('/api/admin/export/customers.csv').set(auth(admin))
    assert.match(c.text, /Bruno \(allergies: chicken\)/)
    assert.equal((await request(app).get('/api/admin/export/orders.csv')).status, 401)
  })

  test('the admin app can be installed: manifest, icons and service worker are served', async () => {
    const m = await request(app).get('/admin/manifest.webmanifest')
    assert.equal(m.status, 200)
    const manifest = JSON.parse(m.text)
    assert.equal(manifest.scope, '/admin/')
    assert.equal(manifest.display, 'standalone')
    assert.ok(manifest.icons.some((i: any) => i.sizes === '512x512'))
    const sw = await request(app).get('/admin/sw.js')
    assert.equal(sw.status, 200)
    assert.match(sw.headers['content-type'], /javascript/)
    for (const i of manifest.icons) assert.equal((await request(app).get(new URL(i.src, 'http://x/admin/').pathname)).status, 200)
  })
})
