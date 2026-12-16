// Orders and plans wait for payment before they're confirmed, and every update reaches the admin bell.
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
/** Staff photograph a stop before ticking it Delivered (delivery proof); tests add the photo directly. */
const addPhoto = (kind: string, ref: string, day: string) =>
  pool.query(`INSERT INTO delivery_photos (id, day, kind, ref, file, sent_at) VALUES (gen_random_uuid()::text, $1, $2, $3, 'test.jpg', now()) ON CONFLICT DO NOTHING`, [day, kind, ref])

const app = createApp()
const auth = (t: string) => ({ Authorization: `Bearer ${t}` })
const day2 = addDays(todayIST(), 2)
const tokens: Record<string, string> = {}
let owner = ''
let asha = ''
let address = ''
let bowl = ''
let plan = ''
let orderId = ''

const bell = (t: string, qs = '') => request(app).get(`/api/admin/notifications${qs}`).set(auth(t))

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await migrate(() => {})
  await pool.query(`INSERT INTO users (name, email, password_hash, role, is_super_admin) VALUES ('Owner', 'owner@example.com', $1, 'ADMIN', TRUE)`, [
    await hashPassword('owner-password'),
  ])
  owner = (await request(app).post('/api/auth/login').send({ email: 'owner@example.com', password: 'owner-password' })).body.data.token
  asha = (await request(app).post('/api/auth/register').send({ name: 'Asha Rao', email: 'asha@example.com', password: 'kindness123' })).body.data.token
  address = (
    await request(app)
      .post('/api/me/addresses')
      .set(auth(asha))
      .send({ fullName: 'Asha Rao', phone: '9876543210', line1: '1 Main Rd', city: 'Bengaluru', state: 'Karnataka', pin: '560092' })
  ).body.data.id
  bowl = (await request(app).post('/api/admin/products').set(auth(owner)).send({ name: 'Chicken Bowl', price: 20000 })).body.data.id
  plan = (await request(app).post('/api/admin/meal-plans').set(auth(owner)).send({ name: 'Daily Bowl Plan', price: 300000, dishIds: [bowl] })).body.data.id
  for (const [key, access] of [
    ['desk', ['orders']],
    ['cook', ['kitchen']],
    ['rider', ['delivery']],
  ] as const) {
    await request(app).post('/api/admin/staff').set(auth(owner)).send({ name: key, email: `${key}@example.com`, password: 'staff-pass-1', access })
    tokens[key] = (await request(app).post('/api/auth/login').send({ email: `${key}@example.com`, password: 'staff-pass-1' })).body.data.token
  }
})

after(() => pool.end())

describe('orders wait for payment', () => {
  test('a new order is pending, and the admin hears about it', async () => {
    const res = await request(app).post('/api/customer/orders').set(auth(asha)).send({ items: [{ dishId: bowl, quantity: 2 }], deliveryDate: day2, addressId: address })
    assert.equal(res.status, 201)
    orderId = res.body.data.id
    assert.equal(res.body.data.status, 'PENDING')

    const mine = (await request(app).get('/api/notifications').set(auth(asha))).body.data
    assert.equal(mine[0].title, 'Order placed, awaiting payment')

    const b = (await bell(owner)).body.data
    assert.equal(b.unread, 1)
    assert.equal(b.items[0].type, 'ORDER_PLACED')
    assert.equal(b.items[0].title, 'New order · Asha Rao')
    assert.match(b.items[0].body, /₹400 · 2 × Chicken Bowl · send the invoice/)
    assert.equal(b.items[0].orderId, orderId)
    assert.equal(b.items[0].isRead, false)
    // Orders staff see it, the kitchen doesn't, delivery doesn't (not out for delivery yet).
    assert.equal((await bell(tokens.desk)).body.data.unread, 1)
    assert.equal((await bell(tokens.cook)).body.data.items.length, 0)
    assert.equal((await bell(tokens.rider)).body.data.items.length, 0)
  })

  test('it cannot be confirmed, readied or delivered until paid in full', async () => {
    const patch = (body: object, t = owner) => request(app).patch(`/api/admin/orders/${orderId}`).set(auth(t)).send(body)
    for (const status of ['CONFIRMED', 'READY_FOR_DELIVERY', 'IN_DELIVERY', 'DELIVERED']) {
      const res = await patch({ status })
      assert.equal(res.status, 400, status)
      assert.match(res.body.error.message, /isn't paid yet. Record the full ₹400/)
    }
    assert.equal((await patch({ status: 'CONFIRMED', paidAmount: 20000, paymentMethod: 'UPI' })).status, 400, 'part payment is not enough')
    const still = (await request(app).get(`/api/admin/orders?status=PENDING`).set(auth(owner))).body.data
    assert.equal(still[0].settlement.paidAmount, 0, 'nothing saved from a refused change')

    // Recording money alone is fine and is announced.
    assert.equal((await patch({ paidAmount: 20000, paymentMethod: 'UPI' }, tokens.desk)).status, 200)
    const paid = await patch({ status: 'CONFIRMED', paidAmount: 40000, paymentMethod: 'UPI' }, tokens.desk)
    assert.equal(paid.status, 200)
    assert.equal(paid.body.data.status, 'CONFIRMED')
    assert.equal(paid.body.data.settlement.status, 'SETTLED')
    const notes = (await request(app).get('/api/notifications').set(auth(asha))).body.data
    assert.equal(notes[0].type, 'ORDER_CONFIRMED')

    const b = (await bell(owner)).body.data
    assert.equal(b.items[0].title, 'Order confirmed · Asha Rao')
    assert.match(b.items[0].body, /₹400 of ₹400 received by UPI/)
    assert.equal(b.items[0].by, 'desk')
    assert.equal(b.items[1].title, 'Payment recorded · Asha Rao')
    // The desk made these changes, so they're not unread for the desk; the owner sees all three.
    assert.equal(b.unread, 3)
    const desk = (await bell(tokens.desk)).body.data
    assert.equal(desk.unread, 1)
    assert.equal(desk.items[0].isRead, true)
    // Payment updates reach delivery staff too.
    assert.equal((await bell(tokens.rider)).body.data.items.length, 1)
  })

  test('once confirmed, delivery steps go through and cancelling stays possible', async () => {
    const patch = (body: object, t = owner) => request(app).patch(`/api/admin/orders/${orderId}`).set(auth(t)).send(body)
    assert.equal((await patch({ status: 'IN_DELIVERY' }, tokens.rider)).status, 200)
    await addPhoto('order', orderId, todayIST())
    assert.equal((await patch({ status: 'DELIVERED' }, tokens.rider)).status, 200)
    const b = (await bell(tokens.desk)).body.data
    assert.equal(b.items[0].title, 'Order delivered · Asha Rao')
    assert.equal(b.items[1].title, 'Out for delivery · Asha Rao')

    const other = await request(app).post('/api/customer/orders').set(auth(asha)).send({ items: [{ dishId: bowl, quantity: 1 }], deliveryDate: day2, addressId: address })
    const cancel = await request(app).patch(`/api/admin/orders/${other.body.data.id}`).set(auth(owner)).send({ status: 'CANCELLED' })
    assert.equal(cancel.status, 200)
    // Reopening a cancelled order straight to confirmed needs the payment too.
    assert.equal((await request(app).patch(`/api/admin/orders/${other.body.data.id}`).set(auth(owner)).send({ status: 'CONFIRMED' })).status, 400)
  })

  test('invoice sent and kindness added show in the bell', async () => {
    const o = await request(app).post('/api/customer/orders').set(auth(asha)).send({ items: [{ dishId: bowl, quantity: 1 }], deliveryDate: day2, addressId: address })
    const id = o.body.data.id
    assert.equal((await request(app).post(`/api/admin/orders/${id}/invoice`).set(auth(tokens.desk))).status, 201)
    assert.equal((await request(app).post(`/api/admin/orders/${id}/invoice/sent`).set(auth(tokens.desk))).status, 200)
    const b = (await bell(owner)).body.data
    assert.equal(b.items[0].type, 'INVOICE_SENT')
    assert.match(b.items[0].body, /₹200 to collect/)
  })

  test('since= returns only newer updates, and marking read clears the count', async () => {
    const all = (await bell(owner)).body.data
    assert.ok(all.unread > 0)
    const newest = all.items[0].createdAt
    assert.equal((await bell(owner, `?since=${encodeURIComponent(newest)}`)).body.data.items.length, 0)
    assert.equal((await bell(owner, '?since=nonsense')).status, 400)
    assert.equal((await request(app).post('/api/admin/notifications/read').set(auth(owner))).status, 200)
    const after = (await bell(owner)).body.data
    assert.equal(after.unread, 0)
    assert.ok(after.items.every((n: any) => n.isRead))
    // Customers can't read the admin bell.
    assert.equal((await bell(asha)).status, 403)
  })
})

describe('meal plans wait for payment', () => {
  test('a new plan is pending, starts only when paid, and moves if paid late', async () => {
    const tomorrow = addDays(todayIST(), 1)
    const res = await request(app)
      .post('/api/customer/subscriptions')
      .set(auth(asha))
      .send({ mealPlanId: plan, deliveryDay: weekdayOf(day2), startDate: tomorrow, endDate: addDays(tomorrow, 29) })
    assert.equal(res.status, 201)
    const sub = res.body.data
    assert.equal(sub.status, 'PENDING')
    const mine = (await request(app).get('/api/notifications').set(auth(asha))).body.data
    assert.equal(mine[0].title, 'Plan booked, awaiting payment')
    const b = (await bell(owner)).body.data
    assert.equal(b.items[0].type, 'SUBSCRIPTION_CREATED')
    assert.match(b.items[0].body, /₹3,000 · collect payment, then start it/)
    // Plans are owner business: staff don't see them.
    assert.equal((await bell(tokens.desk)).body.data.items.some((n: any) => n.subscriptionId), false)

    // Not in the kitchen sheet until it's confirmed.
    const k = (await request(app).get(`/api/admin/kitchen?date=${day2}`).set(auth(owner))).body.data
    assert.equal(k.totals.subscriptionDeliveries, 0)

    const patch = (body: object) => request(app).patch(`/api/admin/subscriptions/${sub.id}`).set(auth(owner)).send(body)
    const early = await patch({ status: 'ACTIVE' })
    assert.equal(early.status, 400)
    assert.match(early.body.error.message, /isn't paid yet/)

    // Paid two days after the chosen start: the plan starts tomorrow and ends two days later.
    await pool.query('UPDATE subscriptions SET start_date = $2, end_date = $3 WHERE id = $1', [sub.id, addDays(todayIST(), -1), addDays(todayIST(), 28)])
    const ok = await patch({ status: 'ACTIVE', paidAmount: 300000, paymentMethod: 'UPI' })
    assert.equal(ok.status, 200, JSON.stringify(ok.body))
    assert.equal(ok.body.data.status, 'ACTIVE')
    assert.equal(ok.body.data.startDate, tomorrow)
    assert.equal(ok.body.data.endDate, addDays(todayIST(), 30))
    const note = (await request(app).get('/api/notifications').set(auth(asha))).body.data[0]
    assert.equal(note.title, 'Payment received, plan confirmed')
    assert.equal((await bell(owner)).body.data.items[0].title, 'Plan paid and started · Asha Rao')

    // Customer changes reach the owner.
    const skip = await request(app).patch(`/api/customer/subscriptions/${sub.id}`).set(auth(asha)).send({ action: 'autoRenew', isAutoRenew: true })
    assert.equal(skip.status, 200)
    const top = (await bell(owner)).body.data.items[0]
    assert.equal(top.type, 'SUBSCRIPTION_UPDATED')
    assert.equal(top.title, 'Plan changed by Asha Rao')
  })
})
