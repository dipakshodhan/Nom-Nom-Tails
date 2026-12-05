// New meal plans: invoice on WhatsApp, record payment and start, show up for the owner, no double bookings,
// and customers can cancel what they haven't paid for yet.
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
const tomorrow = addDays(todayIST(), 1)
let owner = ''
let asha = ''
let desk = ''
let plan = ''
let bowl = ''
let address = ''

const book = () =>
  request(app)
    .post('/api/customer/subscriptions')
    .set(auth(asha))
    .send({ mealPlanId: plan, deliveryDay: weekdayOf(tomorrow), startDate: tomorrow, endDate: addDays(tomorrow, 29) })

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await migrate(() => {})
  await pool.query(`INSERT INTO users (name, email, password_hash, role, is_super_admin) VALUES ('Owner', 'owner@example.com', $1, 'ADMIN', TRUE)`, [
    await hashPassword('owner-password'),
  ])
  owner = (await request(app).post('/api/auth/login').send({ email: 'owner@example.com', password: 'owner-password' })).body.data.token
  // Signed up with no phone on the account (like Google sign-in): the address phone is used.
  asha = (await request(app).post('/api/auth/register').send({ name: 'Asha Rao', email: 'asha@example.com', password: 'kindness123' })).body.data.token
  address = (
    await request(app)
      .post('/api/me/addresses')
      .set(auth(asha))
      .send({ fullName: 'Asha Rao', phone: '9876543210', line1: '1 Main Rd', city: 'Bengaluru', state: 'Karnataka', pin: '560092' })
  ).body.data.id
  bowl = (await request(app).post('/api/admin/products').set(auth(owner)).send({ name: 'Chicken Bowl', price: 20000 })).body.data.id
  plan = (await request(app).post('/api/admin/meal-plans').set(auth(owner)).send({ name: 'Daily Bowl Plan', price: 300000, dishIds: [bowl] })).body.data.id
  await request(app).post('/api/admin/staff').set(auth(owner)).send({ name: 'desk', email: 'desk@example.com', password: 'staff-pass-1', access: ['orders'] })
  desk = (await request(app).post('/api/auth/login').send({ email: 'desk@example.com', password: 'staff-pass-1' })).body.data.token
  await request(app).put('/api/admin/invoice-settings').set(auth(owner)).send({ businessName: 'Nom Nom Tails', upiId: 'nomnom@okhdfcbank', state: 'Karnataka', gstin: '29ABCDE1234F1Z5' })
})

after(() => pool.end())

describe('new meal plans', () => {
  let subId = ''

  test('a double tap books the plan once', async () => {
    const [a, b] = await Promise.all([book(), book()])
    assert.deepEqual([a.status, b.status].sort(), [200, 201])
    assert.equal(a.body.data.id, b.body.data.id)
    subId = a.body.data.id
    const again = await book()
    assert.equal(again.body.data.id, subId)
    const mine = (await request(app).get('/api/customer/subscriptions').set(auth(asha))).body.data
    assert.equal(mine.length, 1)
  })

  test('the owner sees it with the customer phone and no invoice yet', async () => {
    const list = (await request(app).get('/api/admin/subscriptions?status=PENDING').set(auth(owner))).body.data
    assert.equal(list.length, 1)
    assert.equal(list[0].customer.phone, '9876543210')
    assert.equal(list[0].invoice, null)
  })

  test('the plan gets an invoice to send on WhatsApp, with the same numbering as orders', async () => {
    const res = await request(app).post(`/api/admin/subscriptions/${subId}/invoice`).set(auth(owner))
    assert.equal(res.status, 201, JSON.stringify(res.body))
    const inv = res.body.data
    assert.match(inv.number, /^NNT\/\d{4}-\d{2}\/0001$/)
    assert.equal(inv.total, 300000)
    assert.equal(inv.due, 300000)
    assert.equal(inv.phone, '9876543210')
    assert.match(inv.whatsappText, /thank you for booking a meal plan/)
    assert.match(inv.whatsappText, /Please pay ₹3,000 by UPI to nomnom@okhdfcbank/)
    assert.match(inv.whatsappText, /confirm your plan/)
    // Refreshing keeps the number.
    const again = (await request(app).post(`/api/admin/subscriptions/${subId}/invoice`).set(auth(owner))).body.data
    assert.equal(again.number, inv.number)
    // The public PDF opens.
    const pdf = await request(app).get(new URL(inv.url).pathname)
    assert.equal(pdf.status, 200)
    assert.equal(pdf.headers['content-type'], 'application/pdf')
    // An order invoice takes the next number.
    const order = (await request(app).post('/api/customer/orders').set(auth(asha)).send({ items: [{ dishId: bowl, quantity: 1 }], deliveryDate: addDays(todayIST(), 2), addressId: address })).body.data
    const oi = (await request(app).post(`/api/admin/orders/${order.id}/invoice`).set(auth(owner))).body.data
    assert.match(oi.number, /\/0002$/)
    // Marked sent, and the owner list shows it.
    assert.equal((await request(app).post(`/api/admin/subscriptions/${subId}/invoice/sent`).set(auth(owner))).status, 200)
    const list = (await request(app).get('/api/admin/subscriptions?status=PENDING').set(auth(owner))).body.data
    assert.equal(list[0].invoice.number, inv.number)
    assert.ok(list[0].invoice.sentAt)
    // Plans are owner business: Orders staff can't make plan invoices.
    assert.equal((await request(app).post(`/api/admin/subscriptions/${subId}/invoice`).set(auth(desk))).status, 403)
  })

  test('recording the full amount starts the plan', async () => {
    const part = await request(app).patch(`/api/admin/subscriptions/${subId}`).set(auth(owner)).send({ paidAmount: 100000, paymentMethod: 'UPI' })
    assert.equal(part.body.data.status, 'PENDING')
    const full = await request(app).patch(`/api/admin/subscriptions/${subId}`).set(auth(owner)).send({ paidAmount: 300000, paymentMethod: 'UPI' })
    assert.equal(full.status, 200)
    assert.equal(full.body.data.status, 'ACTIVE')
    const note = (await request(app).get('/api/notifications').set(auth(asha))).body.data[0]
    assert.equal(note.title, 'Payment received, plan confirmed')
    // Paid: the customer can no longer cancel it themselves.
    const c = await request(app).post(`/api/customer/subscriptions/${subId}/cancel`).set(auth(asha))
    assert.equal(c.status, 400)
  })
})

describe('customers cancel what is not paid yet', () => {
  test('an unpaid plan', async () => {
    const s = (
      await request(app)
        .post('/api/customer/subscriptions')
        .set(auth(asha))
        .send({ mealPlanId: plan, deliveryDay: weekdayOf(tomorrow), startDate: addDays(tomorrow, 3), endDate: addDays(tomorrow, 32) })
    ).body.data
    const res = await request(app).post(`/api/customer/subscriptions/${s.id}/cancel`).set(auth(asha))
    assert.equal(res.status, 200)
    assert.equal(res.body.data.status, 'CANCELLED')
    const bell = (await request(app).get('/api/admin/notifications').set(auth(owner))).body.data
    assert.equal(bell.items[0].title, 'Plan cancelled by Asha Rao')
  })

  test('an unpaid order, but not a paid one', async () => {
    const day = addDays(todayIST(), 3)
    const o = (await request(app).post('/api/customer/orders').set(auth(asha)).send({ items: [{ dishId: bowl, quantity: 1 }], deliveryDate: day, addressId: address })).body.data
    const res = await request(app).post(`/api/customer/orders/${o.id}/cancel`).set(auth(asha))
    assert.equal(res.status, 200)
    assert.equal(res.body.data.status, 'CANCELLED')

    const paid = (await request(app).post('/api/customer/orders').set(auth(asha)).send({ items: [{ dishId: bowl, quantity: 1 }], deliveryDate: day, addressId: address })).body.data
    await request(app).patch(`/api/admin/orders/${paid.id}`).set(auth(owner)).send({ paidAmount: paid.settlement.totalAmount, paymentMethod: 'UPI', status: 'CONFIRMED' })
    assert.equal((await request(app).post(`/api/customer/orders/${paid.id}/cancel`).set(auth(asha))).status, 400)
    // Someone else's order isn't found.
    const bob = (await request(app).post('/api/auth/register').send({ name: 'Bob', email: 'bob@example.com', password: 'kindness123' })).body.data.token
    assert.equal((await request(app).post(`/api/customer/orders/${paid.id}/cancel`).set(auth(bob))).status, 404)
  })
})
