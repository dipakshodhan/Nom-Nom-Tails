// Staff logins: the owner creates logins that open only Orders, Kitchen and/or Delivery,
// and the server refuses everything else for them.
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
/** Staff photograph a stop before ticking it Delivered (delivery proof); tests add the photo directly. */
const addPhoto = (kind: string, ref: string, day: string) =>
  pool.query(`INSERT INTO delivery_photos (id, day, kind, ref, file, sent_at) VALUES (gen_random_uuid()::text, $1, $2, $3, 'test.jpg', now()) ON CONFLICT DO NOTHING`, [day, kind, ref])
const login = async (email: string, password: string) => request(app).post('/api/auth/login').send({ email, password })

let owner = ''
let customer = ''
let orderId = ''
let subId = ''
const ids: Record<string, string> = {}
const tokens: Record<string, string> = {}

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await migrate(() => {})
  await pool.query(`INSERT INTO users (name, email, password_hash, role, is_super_admin) VALUES ('Owner', 'owner@example.com', $1, 'ADMIN', TRUE)`, [
    await hashPassword('owner-password'),
  ])
  owner = (await login('owner@example.com', 'owner-password')).body.data.token
  const c = await request(app).post('/api/auth/register').send({ name: 'Asha Rao', email: 'asha@example.com', password: 'kindness123' })
  customer = c.body.data.token
  const address = (
    await request(app)
      .post('/api/me/addresses')
      .set(auth(customer))
      .send({ fullName: 'Home', phone: '9876543210', line1: '1 Main Rd', city: 'Bengaluru', state: 'Karnataka', pin: '560092' })
  ).body.data.id
  const bowl = (await request(app).post('/api/admin/products').set(auth(owner)).send({ name: 'Chicken Bowl', price: 20000 })).body.data.id
  const plan = (await request(app).post('/api/admin/meal-plans').set(auth(owner)).send({ name: 'Daily Bowl Plan', price: 300000, dishIds: [bowl] })).body
    .data.id
  orderId = (
    await request(app).post('/api/customer/orders').set(auth(customer)).send({ items: [{ dishId: bowl, quantity: 2 }], deliveryDate: day2, addressId: address })
  ).body.data.id
  subId = (
    await request(app)
      .post('/api/customer/subscriptions')
      .set(auth(customer))
      .send({ mealPlanId: plan, deliveryDay: weekdayOf(day2), startDate: addDays(todayIST(), 1), endDate: addDays(todayIST(), 30) })
  ).body.data.id
})

after(() => pool.end())

describe('owner manages staff logins', () => {
  test('creates logins with chosen sections', async () => {
    for (const [key, access] of [
      ['cook', ['kitchen']],
      ['rider', ['delivery']],
      ['desk', ['orders']],
      ['allround', ['orders', 'kitchen', 'delivery']],
    ] as const) {
      const res = await request(app)
        .post('/api/admin/staff')
        .set(auth(owner))
        .send({ name: key, email: `${key}@example.com`, password: 'staff-pass-1', access })
      assert.equal(res.status, 201, JSON.stringify(res.body))
      assert.equal(res.body.data.role, 'STAFF')
      assert.deepEqual(res.body.data.access, access)
      ids[key] = res.body.data.id
      const signIn = await login(`${key}@example.com`, 'staff-pass-1')
      assert.equal(signIn.body.data.user.role, 'STAFF')
      tokens[key] = signIn.body.data.token
    }
    const list = (await request(app).get('/api/admin/staff').set(auth(owner))).body.data
    assert.equal(list.staff.length, 4)
    assert.deepEqual(list.owners.map((o: any) => o.email), ['owner@example.com'])
  })

  test('refuses bad input and a customer email', async () => {
    const none = await request(app).post('/api/admin/staff').set(auth(owner)).send({ name: 'X', email: 'x@example.com', password: 'staff-pass-1', access: [] })
    assert.equal(none.status, 400)
    const odd = await request(app).post('/api/admin/staff').set(auth(owner)).send({ name: 'X', email: 'x@example.com', password: 'staff-pass-1', access: ['sales'] })
    assert.equal(odd.status, 400)
    const taken = await request(app).post('/api/admin/staff').set(auth(owner)).send({ name: 'X', email: 'asha@example.com', password: 'staff-pass-1', access: ['kitchen'] })
    assert.equal(taken.status, 409)
    assert.match(taken.body.error.message, /customer account/)
  })

  test('/admin/me tells the app which sections to show', async () => {
    assert.deepEqual((await request(app).get('/api/admin/me').set(auth(tokens.cook))).body.data.access, ['kitchen'])
    assert.equal((await request(app).get('/api/admin/me').set(auth(owner))).body.data.role, 'ADMIN')
    assert.equal((await request(app).get('/api/admin/me').set(auth(customer))).status, 403)
  })
})

describe('server enforces sections', () => {
  const get = (path: string, token: string) => request(app).get(`/api/admin${path}`).set(auth(token))

  test('kitchen login opens only the kitchen sheet', async () => {
    assert.equal((await get(`/kitchen?date=${day2}`, tokens.cook)).status, 200)
    assert.equal((await get(`/kitchen.pdf?date=${day2}`, tokens.cook)).status, 200)
    assert.equal((await get('/deliveries.pdf', tokens.cook)).status, 403)
    for (const path of ['/orders', '/deliveries', '/payments', '/sales', '/users', '/stats', '/staff', '/coupons', '/export/orders.csv', '/subscriptions']) {
      const res = await get(path, tokens.cook)
      assert.equal(res.status, 403, path)
      assert.match(res.body.error.message, /doesn't include this section/)
    }
    assert.equal((await request(app).patch(`/api/admin/orders/${orderId}`).set(auth(tokens.cook)).send({ status: 'CONFIRMED' })).status, 403)
    assert.equal((await request(app).post('/api/admin/products').set(auth(tokens.cook)).send({ name: 'x', price: 1 })).status, 403)
  })

  test('orders login lists and updates orders but nothing else', async () => {
    const list = await get('/orders', tokens.desk)
    assert.equal(list.status, 200)
    assert.equal(list.body.data.length, 1)
    const upd = await request(app).patch(`/api/admin/orders/${orderId}`).set(auth(tokens.desk)).send({ status: 'CONFIRMED', adminNote: 'ring twice', paidAmount: 40000, paymentMethod: 'UPI' })
    assert.equal(upd.status, 200)
    assert.equal(upd.body.data.adminNote, 'ring twice')
    for (const path of ['/kitchen', '/deliveries', '/payments', `/users/${ids.desk}`, '/export/orders.csv']) assert.equal((await get(path, tokens.desk)).status, 403, path)
    assert.equal((await request(app).patch(`/api/admin/subscriptions/${subId}`).set(auth(tokens.desk)).send({ paidAmount: 100 })).status, 403)
  })

  test('delivery login runs deliveries: status and money collected only', async () => {
    assert.equal((await get(`/deliveries?date=${day2}`, tokens.rider)).status, 200)
    assert.equal((await get('/orders', tokens.rider)).status, 403)
    assert.equal((await get('/kitchen', tokens.rider)).status, 403)
    assert.equal((await get('/kitchen.pdf', tokens.rider)).status, 403)
    assert.equal((await get(`/deliveries.pdf?date=${day2}`, tokens.rider)).status, 200)
    const patch = (body: object) => request(app).patch(`/api/admin/orders/${orderId}`).set(auth(tokens.rider)).send(body)
    assert.equal((await patch({ status: 'CANCELLED' })).status, 403)
    assert.equal((await patch({ adminNote: 'x' })).status, 403)
    assert.equal((await patch({ status: 'IN_DELIVERY' })).status, 200)
    // No photo of the delivery yet: staff can't tick Delivered.
    assert.equal((await patch({ status: 'DELIVERED' })).status, 400)
    await addPhoto('order', orderId, day2)
    const paid = await patch({ status: 'DELIVERED', paidAmount: 40000, paymentMethod: 'CASH' })
    assert.equal(paid.status, 200)
    assert.equal(paid.body.data.settlement.status, 'SETTLED')
    // Staff can't lower an amount already recorded; the owner can.
    const lower = await patch({ paidAmount: 0 })
    assert.equal(lower.status, 403)
    assert.match(lower.body.error.message, /Only the owner/)
    assert.equal((await request(app).patch(`/api/admin/orders/${orderId}`).set(auth(owner)).send({ paidAmount: 0 })).status, 200)

    await addPhoto('subscription', subId, day2)
    const mark = await request(app).put(`/api/admin/subscription-deliveries/${subId}/${day2}`).set(auth(tokens.rider)).send({ status: 'DELIVERED' })
    assert.equal(mark.status, 200)
    const sub = (body: object) => request(app).patch(`/api/admin/subscriptions/${subId}`).set(auth(tokens.rider)).send(body)
    assert.equal((await sub({ paidAmount: 100000, paymentMethod: 'UPI' })).status, 200)
    assert.equal((await sub({ status: 'CANCELLED' })).status, 403)
    assert.equal((await sub({ endDate: addDays(todayIST(), 90) })).status, 403)
    // The payment is recorded against the rider.
    const rec = await pool.query('SELECT recorded_by FROM payments WHERE subscription_id = $1', [subId])
    assert.equal(rec.rows[0].recorded_by, ids.rider)
  })

  test('staff can never manage staff or change customers', async () => {
    const t = tokens.allround
    assert.equal((await request(app).get('/api/admin/staff').set(auth(t))).status, 403)
    assert.equal((await request(app).post('/api/admin/staff').set(auth(t)).send({ name: 'x', email: 'y@example.com', password: 'staff-pass-1', access: ['orders'] })).status, 403)
    assert.equal((await request(app).patch(`/api/admin/users/${ids.allround}`).set(auth(t)).send({ role: 'ADMIN' })).status, 403)
    assert.equal((await request(app).post('/api/admin/notifications').set(auth(t)).send({ title: 'x', body: 'y' })).status, 403)
  })
})

describe('changing and removing logins', () => {
  test('changing sections applies straight away', async () => {
    const res = await request(app).patch(`/api/admin/staff/${ids.cook}`).set(auth(owner)).send({ access: ['kitchen', 'delivery'] })
    assert.equal(res.status, 200)
    assert.equal((await request(app).get('/api/admin/deliveries').set(auth(tokens.cook))).status, 200)
  })

  test('password reset signs them out; switching off blocks sign in', async () => {
    const res = await request(app).patch(`/api/admin/staff/${ids.desk}`).set(auth(owner)).send({ password: 'new-pass-123' })
    assert.equal(res.status, 200)
    // The old token stops working at once, even within the same second.
    assert.equal((await request(app).get('/api/admin/orders').set(auth(tokens.desk))).status, 401)
    assert.equal((await login('desk@example.com', 'staff-pass-1')).status, 401)
    const fresh = (await login('desk@example.com', 'new-pass-123')).body.data.token
    assert.equal((await request(app).get('/api/admin/orders').set(auth(fresh))).status, 200)

    await request(app).patch(`/api/admin/staff/${ids.desk}`).set(auth(owner)).send({ isActive: false })
    assert.equal((await request(app).get('/api/admin/orders').set(auth(fresh))).status, 401)
    assert.equal((await login('desk@example.com', 'new-pass-123')).status, 401)
  })

  test('owner can only edit staff, not customers or owners, through the staff screen', async () => {
    const cust = (await pool.query("SELECT id FROM users WHERE email = 'asha@example.com'")).rows[0].id
    assert.equal((await request(app).patch(`/api/admin/staff/${cust}`).set(auth(owner)).send({ access: ['orders'] })).status, 404)
    assert.equal((await request(app).delete(`/api/admin/staff/${cust}`).set(auth(owner))).status, 404)
  })

  test('removing a login keeps the payments they recorded', async () => {
    assert.equal((await request(app).delete(`/api/admin/staff/${ids.rider}`).set(auth(owner))).status, 204)
    assert.equal((await request(app).get('/api/admin/deliveries').set(auth(tokens.rider))).status, 401)
    const rec = await pool.query('SELECT amount, recorded_by FROM payments WHERE subscription_id = $1', [subId])
    assert.equal(rec.rows[0].amount, 100000)
    assert.equal(rec.rows[0].recorded_by, null)
  })
})
