// Admin backend check (2026-12-15): unpaid bookings aren't sales, typo-proof payment amounts,
// no wasting more stock than there is, and the customer's phone shows even without one on the account.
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
const today = todayIST()
const tomorrow = addDays(today, 1)
let owner = ''
let asha = ''
let bob = ''
let bowl = ''
let plan = ''
let ashaAddress = ''
let bobAddress = ''

const order = (token: string, addressId: string) =>
  request(app).post('/api/customer/orders').set(auth(token)).send({ items: [{ dishId: bowl, quantity: 1 }], deliveryDate: tomorrow, addressId })
const sales = async () => (await request(app).get(`/api/admin/accounts/summary?from=${addDays(today, -5)}&to=${addDays(today, 5)}`).set(auth(owner))).body.data

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await migrate(() => {})
  await pool.query(`INSERT INTO users (name, email, password_hash, role, is_super_admin) VALUES ('Owner', 'owner@example.com', $1, 'ADMIN', TRUE)`, [
    await hashPassword('owner-password'),
  ])
  owner = (await request(app).post('/api/auth/login').send({ email: 'owner@example.com', password: 'owner-password' })).body.data.token
  // Like a Google sign-in: no phone on the account, only on the delivery address.
  asha = (await request(app).post('/api/auth/register').send({ name: 'Asha Rao', email: 'asha@example.com', password: 'kindness123' })).body.data.token
  bob = (await request(app).post('/api/auth/register').send({ name: 'Bob Mehta', email: 'bob@example.com', password: 'kindness123' })).body.data.token
  const addr = (t: string, phone: string) =>
    request(app).post('/api/me/addresses').set(auth(t)).send({ fullName: 'X', phone, line1: '1 Main Rd', city: 'Bengaluru', state: 'Karnataka', pin: '560092' })
  ashaAddress = (await addr(asha, '9876543210')).body.data.id
  bobAddress = (await addr(bob, '9123456780')).body.data.id
  bowl = (await request(app).post('/api/admin/products').set(auth(owner)).send({ name: 'Chicken Bowl', price: 20000 })).body.data.id
  plan = (await request(app).post('/api/admin/meal-plans').set(auth(owner)).send({ name: 'Daily Bowl Plan', price: 300000, dishIds: [bowl] })).body.data.id
})

after(() => pool.end())

describe('unpaid bookings are not sales', () => {
  let paidOrder = ''
  let unpaidOrder = ''

  test('an order or plan nobody has paid for stays out of sales, GST and money owed', async () => {
    paidOrder = (await order(asha, ashaAddress)).body.data.id
    unpaidOrder = (await order(bob, bobAddress)).body.data.id
    await request(app)
      .post('/api/customer/subscriptions')
      .set(auth(bob))
      .send({ mealPlanId: plan, deliveryDay: weekdayOf(tomorrow), startDate: tomorrow, endDate: addDays(tomorrow, 29) })
    const total = (await request(app).get('/api/admin/orders').set(auth(owner))).body.data.find((o: any) => o.id === paidOrder).settlement.totalAmount
    await request(app).patch(`/api/admin/orders/${paidOrder}`).set(auth(owner)).send({ paidAmount: total, paymentMethod: 'UPI', status: 'CONFIRMED' })

    const s = await sales()
    assert.equal(s.profitAndLoss.sales.orders, 1)
    assert.equal(s.profitAndLoss.sales.subscriptions, 0)
    assert.equal(s.profitAndLoss.sales.gross, total)
    assert.equal(s.position.owedByCustomers, 0)
    const stats = (await request(app).get('/api/admin/stats').set(auth(owner))).body.data
    assert.equal(stats.revenue, total)
    const report = (await request(app).get('/api/admin/sales?days=7').set(auth(owner))).body.data
    assert.equal(report.totals.orders, 1)
    assert.equal(report.totals.newSubscriptions, 0)
    assert.equal(report.totals.buyers, 1)
  })

  test('part of the money in makes it count, and what is left is owed', async () => {
    await request(app).patch(`/api/admin/orders/${unpaidOrder}`).set(auth(owner)).send({ paidAmount: 5000, paymentMethod: 'CASH' })
    const s = await sales()
    assert.equal(s.profitAndLoss.sales.orders, 2)
    assert.ok(s.position.owedByCustomers > 0)
  })
})

describe('pet food is paid in advance', () => {
  test('an unpaid new order stays off Kitchen and Deliveries until it is paid', async () => {
    const o = (await order(bob, bobAddress)).body.data
    const onKitchen = async () => (await request(app).get(`/api/admin/kitchen?date=${tomorrow}`).set(auth(owner))).body.data.packing.some((p: any) => p.id === o.id)
    const onRun = async () =>
      (await request(app).get(`/api/admin/deliveries?date=${tomorrow}`).set(auth(owner))).body.data.groups.some((g: any) => g.stops.some((s: any) => s.id === o.id))
    assert.equal(await onKitchen(), false)
    assert.equal(await onRun(), false)
    const total = (await request(app).get('/api/admin/orders').set(auth(owner))).body.data.find((x: any) => x.id === o.id).settlement.totalAmount
    await request(app).patch(`/api/admin/orders/${o.id}`).set(auth(owner)).send({ paidAmount: total })
    assert.equal(await onKitchen(), true)
    assert.equal(await onRun(), true)
  })
})

describe('amounts typed by mistake', () => {
  test('an order or plan cannot be marked paid for more than it costs', async () => {
    const o = (await order(asha, ashaAddress)).body.data
    const total = (await request(app).get('/api/admin/orders').set(auth(owner))).body.data.find((x: any) => x.id === o.id).settlement.totalAmount
    const tooMuch = await request(app).patch(`/api/admin/orders/${o.id}`).set(auth(owner)).send({ paidAmount: total * 10 })
    assert.equal(tooMuch.status, 400)
    assert.match(tooMuch.body.error.message, /can't be more than that/)
    assert.equal((await request(app).patch(`/api/admin/orders/${o.id}`).set(auth(owner)).send({ paidAmount: total })).status, 200)

    const sub = (
      await request(app)
        .post('/api/customer/subscriptions')
        .set(auth(asha))
        .send({ mealPlanId: plan, deliveryDay: weekdayOf(tomorrow), startDate: tomorrow, endDate: addDays(tomorrow, 29) })
    ).body.data
    assert.equal((await request(app).patch(`/api/admin/subscriptions/${sub.id}`).set(auth(owner)).send({ paidAmount: 3000000 })).status, 400)
    const ok = await request(app).patch(`/api/admin/subscriptions/${sub.id}`).set(auth(owner)).send({ paidAmount: 300000 })
    assert.equal(ok.status, 200)
    assert.equal(ok.body.data.status, 'ACTIVE')
  })

  test('a supplier bill is paid at most in full; more goes on account', async () => {
    const sup = (await request(app).post('/api/admin/suppliers').set(auth(owner)).send({ name: 'Chicken Co' })).body.data
    const bill = (
      await request(app)
        .post('/api/admin/purchases')
        .set(auth(owner))
        .send({ supplierId: sup.id, status: 'RECEIVED', billDate: today, lines: [{ description: 'Chicken', qty: 10, unit: 'kg', unitPrice: 32000 }] })
    ).body.data
    const pay = (amount: number, purchaseId: string | null = bill.id) =>
      request(app).post('/api/admin/supplier-payments').set(auth(owner)).send({ supplierId: sup.id, purchaseId, amount, method: 'CASH' })
    const big = await pay(3200000)
    assert.equal(big.status, 400)
    assert.match(big.body.error.message, /Only ₹3,200 is still due/)
    assert.equal((await pay(200000)).status, 201)
    assert.equal((await pay(120001)).status, 400)
    assert.equal((await pay(120000)).status, 201)
    assert.match((await pay(100)).body.error.message, /already paid in full/)
    // Paying ahead on account (no bill) is still allowed.
    assert.equal((await pay(50000, null)).status, 201)
  })

  test("wastage can't be more than the stock there is", async () => {
    const item = (await request(app).post('/api/admin/stock/items').set(auth(owner)).send({ name: 'Rice', unit: 'kg', openingStock: 10 })).body.data
    const move = (kind: string, qty: number) => request(app).post('/api/admin/stock/moves').set(auth(owner)).send({ itemId: item.id, kind, qty })
    const tooMuch = await move('WASTAGE', 500)
    assert.equal(tooMuch.status, 400)
    assert.match(tooMuch.body.error.message, /Only 10 kg is in stock/)
    assert.equal((await move('REMOVE', 11)).status, 400)
    assert.equal((await move('WASTAGE', 2)).status, 201)
    // A count still sets whatever is really on the shelf.
    assert.equal((await move('COUNT', 100)).status, 201)
    assert.equal((await move('WASTAGE', 50)).status, 201)
  })
})

describe("the customer's phone shows even when the account has none", () => {
  test('customers list, customer page, search and plan follow-ups use the address phone', async () => {
    const list = (await request(app).get('/api/admin/users').set(auth(owner))).body.data
    const ashaRow = list.find((u: any) => u.email === 'asha@example.com')
    assert.equal(ashaRow.phone, '9876543210')
    const found = (await request(app).get('/api/admin/users?search=98765').set(auth(owner))).body.data
    assert.deepEqual(found.map((u: any) => u.email), ['asha@example.com'])
    assert.equal((await request(app).get(`/api/admin/users/${ashaRow.id}`).set(auth(owner))).body.data.phone, '9876543210')
    const orders = (await request(app).get('/api/admin/orders?search=98765').set(auth(owner))).body.data
    assert.ok(orders.length > 0 && orders.every((o: any) => o.customer.phone === '9876543210'))
    const cal = (await request(app).get('/api/admin/subscription-calendar?days=14').set(auth(owner))).body.data
    assert.equal(cal.calendar.find((d: any) => d.starting.length).starting[0].phone, '9876543210')
    const csv = (await request(app).get('/api/admin/export/customers.csv').set(auth(owner))).text
    assert.match(csv, /asha@example.com,9876543210/)
  })

  test('a plan booked but never paid is not followed up as a lapsed customer', async () => {
    await pool.query(
      `UPDATE subscriptions SET start_date = $1, end_date = $2 WHERE status = 'PENDING'`,
      [addDays(today, -20), addDays(today, -3)],
    )
    const cal = (await request(app).get('/api/admin/subscription-calendar?days=7').set(auth(owner))).body.data
    assert.equal(cal.lapsed.length, 0)
  })
})

describe('odd requests get a clear answer, not a server error', () => {
  test('no order further ahead than two months', async () => {
    const book = (deliveryDate: string) =>
      request(app).post('/api/customer/orders').set(auth(bob)).send({ items: [{ dishId: bowl, quantity: 1 }], deliveryDate, addressId: bobAddress })
    assert.equal((await book(addDays(today, 61))).status, 400)
    assert.equal((await book('2099-01-01')).status, 400)
    assert.ok((await book(addDays(today, 60))).status < 300)
  })

  test('bad links, null characters and huge messages are 4xx', async () => {
    assert.equal((await request(app).get('/api/products/%E0%A4%A')).status, 400)
    assert.equal((await request(app).get('/api/products/a%00b')).status, 400)
    assert.equal((await request(app).post('/api/auth/login').send({ email: 'x'.repeat(1_200_000), password: 'x' })).status, 413)
  })
})
