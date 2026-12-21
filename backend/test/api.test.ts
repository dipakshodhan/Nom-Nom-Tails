// End-to-end tests against a real PostgreSQL database.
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

const app = createApp()
let customer = ''
let admin = ''
let productId = ''
let addressId = ''

function nextDateFor(day: string) {
  const days = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY']
  const d = new Date(Date.now() + 330 * 60 * 1000)
  d.setUTCDate(d.getUTCDate() + 1)
  while (days[d.getUTCDay()] !== day) d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await migrate(() => {})
  await pool.query(`INSERT INTO users (name, email, password_hash, role) VALUES ('Owner', 'owner@example.com', $1, 'ADMIN')`, [
    await hashPassword('owner-password'),
  ])
  const res = await request(app).post('/api/auth/login').send({ email: 'Owner@Example.com', password: 'owner-password' })
  assert.equal(res.status, 200)
  admin = res.body.data.token
})

after(() => pool.end())

const auth = (t: string) => ({ Authorization: `Bearer ${t}` })

describe('Nom Nom Tails API', () => {
  test('health check', async () => {
    const res = await request(app).get('/health')
    assert.equal(res.status, 200)
  })

  test('CORS allows nomnomtails.in and not other sites', async () => {
    const okRes = await request(app).get('/api/products').set('Origin', 'https://nomnomtails.in')
    assert.equal(okRes.headers['access-control-allow-origin'], 'https://nomnomtails.in')
    const bad = await request(app).get('/api/products').set('Origin', 'https://evil.example')
    assert.equal(bad.headers['access-control-allow-origin'], undefined)
    assert.equal(okRes.headers['cross-origin-resource-policy'], 'cross-origin')
  })

  test('register, duplicate email, wrong password', async () => {
    const res = await request(app).post('/api/auth/register').send({ name: 'Asha', email: 'asha@example.com', password: 'kindness123' })
    assert.equal(res.status, 201)
    assert.equal(res.body.data.user.email, 'asha@example.com')
    assert.equal(res.body.data.user.password_hash, undefined)
    customer = res.body.data.token

    const dup = await request(app).post('/api/auth/register').send({ name: 'A', email: 'ASHA@example.com', password: 'kindness123' })
    assert.equal(dup.status, 409)
    assert.equal(dup.body.error.fields[0].path, 'email')

    const wrong = await request(app).post('/api/auth/login').send({ email: 'asha@example.com', password: 'nope-nope' })
    assert.equal(wrong.status, 401)
    assert.equal(wrong.body.error.message, 'Invalid email or password.')

    const short = await request(app).post('/api/auth/register').send({ name: 'B', email: 'b@example.com', password: 'short' })
    assert.equal(short.status, 400)

    // A double tap on "Create account": one account, and the other tap gets the friendly answer, not a 500.
    const taps = await Promise.all(
      [1, 2].map(() => request(app).post('/api/auth/register').send({ name: 'Tap', email: 'tap@example.com', password: 'kindness123' })),
    )
    assert.deepEqual(taps.map((r) => r.status).sort(), [201, 409])
    assert.equal(taps.find((r) => r.status === 409)!.body.error.message, 'An account with this email already exists.')
    await pool.query("DELETE FROM users WHERE email = 'tap@example.com'") // keep later customer counts unchanged
  })

  test('customers cannot use admin endpoints', async () => {
    const res = await request(app).get('/api/admin/products').set(auth(customer))
    assert.equal(res.status, 403)
    const anon = await request(app).get('/api/me')
    assert.equal(anon.status, 401)
  })

  test('admin manages catalogue and campaigns', async () => {
    const p = await request(app)
      .post('/api/admin/products')
      .set(auth(admin))
      .send({ name: 'Classic Chicken Bowl', description: 'Fresh daily', price: 3500, imageUrl: '/storage/uploads/bowl.jpg' })
    assert.equal(p.status, 201)
    productId = p.body.data.id
    assert.equal(p.body.data.imageUrl, 'https://api.example.test/storage/uploads/bowl.jpg')

    const hidden = await request(app).post('/api/admin/products').set(auth(admin)).send({ name: 'Hidden', price: 100, isActive: false })
    assert.equal(hidden.status, 201)

    const plan = await request(app)
      .post('/api/admin/meal-plans')
      .set(auth(admin))
      .send({ name: 'Monthly Bowl', price: 105000, dishIds: [productId] })
    assert.equal(plan.status, 201)
    assert.equal(plan.body.data.dishes[0].dishId, productId)

    // Delivery slots are switched off: there is no admin endpoint for them any more.
    const slot = await request(app).post('/api/admin/timeslots').set(auth(admin)).send({ day: 'MONDAY', startTime: '07:00', endTime: '09:00' })
    assert.equal(slot.status, 404)

    const c = await request(app).post('/api/admin/campaigns').set(auth(admin)).send({ name: 'Vaccinate a Streetie', costAmount: 25000 })
    assert.equal(c.status, 201)
  })

  test('public catalogue shows only active items', async () => {
    const products = await request(app).get('/api/products')
    assert.equal(products.status, 200)
    assert.deepEqual(products.body.data.map((p: any) => p.name), ['Classic Chicken Bowl'])
    const plans = await request(app).get('/api/meal-plans')
    assert.equal(plans.body.data.length, 1)
    assert.equal(plans.body.data[0].dishes.length, 1)
  })

  test('profile update and password change', async () => {
    const res = await request(app).patch('/api/me').set(auth(customer)).send({ phone: '+919876543210' })
    assert.equal(res.status, 200)
    assert.equal(res.body.data.phone, '+919876543210')
    const bad = await request(app).patch('/api/me').set(auth(customer)).send({ currentPassword: 'wrong', newPassword: 'newpassword1' })
    assert.equal(bad.status, 400)
    const good = await request(app).patch('/api/me').set(auth(customer)).send({ currentPassword: 'kindness123', newPassword: 'newpassword1' })
    assert.equal(good.status, 200)
    // A new password signs out other sessions; the response carries this device's new token.
    assert.equal((await request(app).get('/api/me').set(auth(customer))).status, 401)
    customer = good.body.data.token
    const login = await request(app).post('/api/auth/login').send({ email: 'asha@example.com', password: 'newpassword1' })
    assert.equal(login.status, 200)
  })

  test('cart: add, update, sync, remove', async () => {
    let res = await request(app).post('/api/me/cart/items').set(auth(customer)).send({ dishId: productId, quantity: 2 })
    assert.equal(res.status, 200)
    res = await request(app).put('/api/me/cart/sync').set(auth(customer)).send({ items: [{ dishId: productId, quantity: 1 }, { dishId: 'missing', quantity: 1 }] })
    assert.equal(res.status, 200)
    assert.equal(res.body.data.length, 1)
    assert.equal(res.body.data[0].quantity, 3)
    assert.equal(res.body.data[0].dish.id, productId)
    res = await request(app).delete(`/api/me/cart/items/${productId}`).set(auth(customer))
    assert.equal(res.status, 204)
    res = await request(app).get('/api/me/cart').set(auth(customer))
    assert.deepEqual(res.body.data, [])
  })

  test('addresses and current location', async () => {
    const res = await request(app).post('/api/me/addresses').set(auth(customer)).send({
      type: 'HOME', fullName: 'Asha', phone: '+919876543210', line1: '12 MG Road', line2: '', city: 'Bengaluru', state: 'Karnataka', pin: '560092', lat: 13.06, lng: 77.58,
    })
    assert.equal(res.status, 201)
    addressId = res.body.data.id
    const upd = await request(app).patch(`/api/me/addresses/${addressId}`).set(auth(customer)).send({ line2: 'Near park' })
    assert.equal(upd.body.data.line2, 'Near park')
    const loc = await request(app).put('/api/me/addresses/current-location').set(auth(customer)).send({ lat: 13, lng: 77, displayName: 'Sahakar Nagar' })
    assert.equal(loc.status, 200)
    const got = await request(app).get('/api/me/addresses/current-location').set(auth(customer))
    assert.equal(got.body.data.displayName, 'Sahakar Nagar')
  })

  test('place an order, see it, admin updates status, customer is notified', async () => {
    // No delivery slot needed: any upcoming date works.
    const res = await request(app).post('/api/customer/orders').set(auth(customer)).send({
      items: [{ dishId: productId, quantity: 2 }], deliveryDate: nextDateFor('MONDAY'), addressId,
    })
    assert.equal(res.status, 201, JSON.stringify(res.body))
    const order = res.body.data
    assert.equal(order.timeSlotId, null)
    assert.equal(order.status, 'PENDING')
    assert.equal(order.settlement.totalAmount, 7000)
    assert.equal(order.items[0].dish.name, 'Classic Chicken Bowl')

    // Price changes later do not alter past orders
    await request(app).patch(`/api/admin/products/${productId}`).set(auth(admin)).send({ price: 4000 })
    const mine = await request(app).get('/api/customer/orders').set(auth(customer))
    assert.equal(mine.body.data[0].items[0].dish.price, 3500)

    // Not paid yet: it can't be confirmed.
    const early = await request(app).patch(`/api/admin/orders/${order.id}`).set(auth(admin)).send({ status: 'CONFIRMED' })
    assert.equal(early.status, 400)
    assert.match(early.body.error.message, /isn't paid yet/)
    const upd = await request(app).patch(`/api/admin/orders/${order.id}`).set(auth(admin)).send({ status: 'CONFIRMED', paidAmount: 7000, paymentMethod: 'UPI' })
    assert.equal(upd.status, 200)
    assert.equal(upd.body.data.status, 'CONFIRMED')

    const count = await request(app).get('/api/notifications/unread-count').set(auth(customer))
    assert.equal(count.body.data.count, 2) // placed + confirmed
    await request(app).patch('/api/notifications/mark-read').set(auth(customer))
    const after = await request(app).get('/api/notifications/unread-count').set(auth(customer))
    assert.equal(after.body.data.count, 0)

    const list = await request(app).get('/api/admin/orders?status=CONFIRMED').set(auth(admin))
    assert.equal(list.body.data.length, 1)
    assert.equal(list.body.data[0].customer.email, 'asha@example.com')

    // A timeSlotId from an older app build is ignored, even one that doesn't exist.
    const legacy = await request(app).post('/api/customer/orders').set(auth(customer)).send({
      items: [{ dishId: productId, quantity: 1 }], deliveryDate: nextDateFor('TUESDAY'), addressId, timeSlotId: 'no-such-slot',
    })
    assert.equal(legacy.status, 201, JSON.stringify(legacy.body))
    // Remove it again so later counts are unaffected.
    await pool.query('DELETE FROM orders WHERE id = $1', [legacy.body.data.id])
    await request(app).patch('/api/notifications/mark-read').set(auth(customer))
  })

  test('subscriptions', async () => {
    const plans = await request(app).get('/api/meal-plans')
    const start = nextDateFor('MONDAY')
    const res = await request(app).post('/api/customer/subscriptions').set(auth(customer)).send({
      mealPlanId: plans.body.data[0].id, deliveryDay: 'MONDAY', startDate: start, endDate: start, isAutoRenew: true,
    })
    assert.equal(res.status, 201, JSON.stringify(res.body))
    assert.equal(res.body.data.status, 'PENDING') // starts once paid
    assert.equal(res.body.data.deliveryDay, 'MONDAY')
    const noDay = await request(app).post('/api/customer/subscriptions').set(auth(customer)).send({
      mealPlanId: plans.body.data[0].id, startDate: start, endDate: start,
    })
    assert.equal(noDay.status, 400)
    assert.equal(res.body.data.price, 105000) // at least one month
    // Meal plan prices are per month, so a 3-month subscription costs 3 months
    const end = new Date(`${start}T00:00:00Z`)
    end.setUTCMonth(end.getUTCMonth() + 3)
    const three = await request(app).post('/api/customer/subscriptions').set(auth(customer)).send({
      mealPlanId: plans.body.data[0].id, deliveryDay: 'THURSDAY', startDate: start, endDate: end.toISOString().slice(0, 10), isAutoRenew: false,
    })
    assert.equal(three.status, 201)
    assert.equal(three.body.data.price, 315000)
    const mine = await request(app).get('/api/customer/subscriptions').set(auth(customer))
    assert.equal(mine.body.data.length, 2)
  })

  test('kindness contributions count only once the order is paid', async () => {
    const list = await request(app).get('/api/customer/campaigns').set(auth(customer))
    const id = list.body.data[0].id
    const res = await request(app).post(`/api/customer/campaigns/${id}/contributions`).set(auth(customer)).send({})
    assert.equal(res.status, 201)
    assert.equal(res.body.data.status, 'PENDING')
    // A second call for the same order does not add another contribution
    await request(app).post(`/api/customer/campaigns/${id}/contributions`).set(auth(customer)).send({})
    let again = await request(app).get('/api/customer/campaigns').set(auth(customer))
    assert.deepEqual(again.body.data[0].summary, { totalRaised: 0, successfulContributionCount: 0 })

    // A customer without a recent order cannot contribute
    const other = await request(app).post('/api/auth/register').send({ name: 'No Order', email: 'noorder@example.com', password: 'kindness123' })
    const denied = await request(app).post(`/api/customer/campaigns/${id}/contributions`).set(auth(other.body.data.token)).send({})
    assert.equal(denied.status, 400)

    // The contribution is added to what the customer pays for the order (once, despite the second call)
    const orderId = res.body.data.orderId
    const withGift = await request(app).get('/api/customer/orders').set(auth(customer))
    assert.equal(withGift.body.data.find((o: any) => o.id === orderId).settlement.totalAmount, 7000 + 25000)

    // Paying only the food leaves the order part-paid and the contribution pending
    const part = await request(app).patch(`/api/admin/orders/${orderId}`).set(auth(admin)).send({ paidAmount: 7000, paymentMethod: 'UPI' })
    assert.equal(part.body.data.settlement.status, 'PARTIAL')
    assert.equal(part.body.data.contributions[0].status, 'PENDING')

    // Recording full payment on the order makes it count
    const paid = await request(app).patch(`/api/admin/orders/${orderId}`).set(auth(admin)).send({ paidAmount: 32000, paymentMethod: 'UPI' })
    assert.equal(paid.body.data.settlement.status, 'SETTLED')
    assert.equal(paid.body.data.contributions[0].status, 'SUCCESS')
    again = await request(app).get('/api/customer/campaigns').set(auth(customer))
    assert.deepEqual(again.body.data[0].summary, { totalRaised: 25000, successfulContributionCount: 1 })
  })

  test('products in a meal plan are hidden, not deleted', async () => {
    const del = await request(app).delete(`/api/admin/products/${productId}`).set(auth(admin))
    assert.equal(del.status, 204)
    const plans = await request(app).get('/api/admin/meal-plans').set(auth(admin))
    assert.equal(plans.body.data[0].dishes.length, 1)
    const p = await request(app).get('/api/admin/products').set(auth(admin))
    assert.equal(p.body.data.find((x: any) => x.id === productId).isActive, false)
  })

  test('admin stats and image upload', async () => {
    const stats = await request(app).get('/api/admin/stats').set(auth(admin))
    assert.equal(stats.body.data.orders, 1)
    assert.equal(stats.body.data.revenue, 7000) // kindness contributions are not revenue
    assert.equal(stats.body.data.customers, 2)
    const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex')
    const up = await request(app).post('/api/admin/uploads').set(auth(admin)).attach('file', png, { filename: 'x.png', contentType: 'image/png' })
    assert.equal(up.status, 201)
    const img = await request(app).get(up.body.data.path)
    assert.equal(img.status, 200)
    const missing = await request(app).get('/storage/uploads/does-not-exist.png')
    assert.equal(missing.status, 404)
  })

  test('serviceable pincodes: seeded, public check and coverage list', async () => {
    const areas = await request(app).get('/api/serviceable-areas')
    assert.equal(areas.status, 200)
    assert.equal(areas.body.data.length, 26)
    const sahakar = areas.body.data.find((a: any) => a.pincode === '560092')
    assert.equal(sahakar.zone, 'Core North & Northwest')
    assert.ok(sahakar.localities.includes('Amruthahalli'))
    assert.equal(typeof sahakar.latitude, 'number')

    const yes = await request(app).get('/api/check-pincode?pincode=560092')
    assert.equal(yes.status, 200)
    assert.equal(yes.body.data.serviceable, true)
    assert.equal(yes.body.data.area_name, 'Sahakar Nagar & Amruthahalli')

    for (const pin of ['560001', '560100']) {
      const no = await request(app).get(`/api/check-pincode?pincode=${pin}`)
      assert.equal(no.status, 200)
      assert.deepEqual(no.body.data, { pincode: pin, serviceable: false })
    }
    for (const bad of ['', '12345', 'abcdef', '056009', '5600921']) {
      const res = await request(app).get(`/api/check-pincode?pincode=${bad}`)
      assert.equal(res.status, 400, bad)
    }

    // Re-running the migration's seed adds nothing.
    const { readFile } = await import('node:fs/promises')
    const sql = await readFile(new URL('../migrations/004_serviceable_pincodes.sql', import.meta.url), 'utf8')
    await pool.query(sql.slice(sql.indexOf('INSERT INTO serviceable_pincodes')))
    const count = await pool.query('SELECT COUNT(*)::int AS n FROM serviceable_pincodes')
    assert.equal(count.rows[0].n, 26)
  })

  test('orders outside the delivery area are rejected with OUT_OF_DELIVERY_ZONE', async () => {
    const outside = await request(app).post('/api/me/addresses').set(auth(customer)).send({
      type: 'WORK', fullName: 'Asha', phone: '+919876543210', line1: '1 MG Road', city: 'Bengaluru', state: 'Karnataka', pin: '560001',
    })
    assert.equal(outside.status, 201)
    const dish = await pool.query("INSERT INTO products (name, price) VALUES ('Zone test dish', 10000) RETURNING id")
    const body = { items: [{ dishId: dish.rows[0].id, quantity: 1 }], deliveryDate: nextDateFor('MONDAY'), addressId: outside.body.data.id }
    const before = await pool.query('SELECT COUNT(*)::int AS n FROM orders')
    const res = await request(app).post('/api/customer/orders').set(auth(customer)).send(body)
    assert.equal(res.status, 400)
    assert.equal(res.body.error.code, 'OUT_OF_DELIVERY_ZONE')
    const after = await pool.query('SELECT COUNT(*)::int AS n FROM orders')
    assert.equal(after.rows[0].n, before.rows[0].n)

    // A paused pincode blocks orders too.
    await pool.query("UPDATE serviceable_pincodes SET is_active = false WHERE pincode = '560092'")
    const paused = await request(app).post('/api/customer/orders').set(auth(customer)).send({ ...body, addressId })
    assert.equal(paused.status, 400)
    assert.equal(paused.body.error.code, 'OUT_OF_DELIVERY_ZONE')
    await pool.query("UPDATE serviceable_pincodes SET is_active = true WHERE pincode = '560092'")
    const okRes = await request(app).post('/api/customer/orders').set(auth(customer)).send({ ...body, addressId })
    assert.equal(okRes.status, 201, JSON.stringify(okRes.body))
  })

  test('admin manages delivery pincodes', async () => {
    const denied = await request(app).post('/api/admin/pincodes').set(auth(customer)).send({ pincode: '560001', areaName: 'x', zone: 'y' })
    assert.equal(denied.status, 403)
    const anon = await request(app).get('/api/admin/pincodes')
    assert.equal(anon.status, 401)

    const created = await request(app).post('/api/admin/pincodes').set(auth(admin)).send({
      pincode: '560001', areaName: 'MG Road', localities: 'MG Road, Brigade Road ,  Church Street', zone: 'Central', latitude: 12.975, longitude: 77.606,
    })
    assert.equal(created.status, 201, JSON.stringify(created.body))
    assert.deepEqual(created.body.data.localities, ['MG Road', 'Brigade Road', 'Church Street'])
    const id = created.body.data.id

    const dup = await request(app).post('/api/admin/pincodes').set(auth(admin)).send({ pincode: '560001', areaName: 'MG Road', zone: 'Central' })
    assert.equal(dup.status, 409)
    const badPin = await request(app).post('/api/admin/pincodes').set(auth(admin)).send({ pincode: '5600', areaName: 'x', zone: 'y' })
    assert.equal(badPin.status, 400)

    // Immediately serviceable and on the map
    assert.equal((await request(app).get('/api/check-pincode?pincode=560001')).body.data.serviceable, true)
    assert.ok((await request(app).get('/api/serviceable-areas')).body.data.some((a: any) => a.pincode === '560001'))

    // Search and filters
    assert.equal((await request(app).get('/api/admin/pincodes?q=brigade').set(auth(admin))).body.data.length, 1)
    assert.equal((await request(app).get('/api/admin/pincodes?zone=Central').set(auth(admin))).body.data.length, 1)

    // Pause it
    const off = await request(app).patch(`/api/admin/pincodes/${id}`).set(auth(admin)).send({ isActive: false })
    assert.equal(off.status, 200)
    assert.equal(off.body.data.isActive, false)
    assert.equal(off.body.data.areaName, 'MG Road')
    assert.equal((await request(app).get('/api/check-pincode?pincode=560001')).body.data.serviceable, false)
    assert.equal((await request(app).get('/api/admin/pincodes?status=inactive').set(auth(admin))).body.data.length, 1)
    assert.ok(!(await request(app).get('/api/serviceable-areas')).body.data.some((a: any) => a.pincode === '560001'))

    const halfCoords = await request(app).patch(`/api/admin/pincodes/${id}`).set(auth(admin)).send({ latitude: null })
    assert.equal(halfCoords.status, 400)

    const del = await request(app).delete(`/api/admin/pincodes/${id}`).set(auth(admin))
    assert.equal(del.status, 204)
    assert.equal((await request(app).delete(`/api/admin/pincodes/${id}`).set(auth(admin))).status, 404)
  })

  test('unknown endpoints return JSON errors', async () => {
    const res = await request(app).get('/api/nope')
    assert.equal(res.status, 404)
    assert.ok(res.body.error.message)
  })
})
