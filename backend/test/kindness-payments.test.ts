// The kindness meter moves only when money is in: admin "Paid · confirm", online payment (Razorpay), and paid meal plans.
// Run with TEST_DATABASE_URL=postgres://... npm test (the database is wiped first).
process.env.NODE_ENV = 'test'
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/nomnom_test'
process.env.UPLOAD_DIR = '/tmp/nomnom-test-uploads'
process.env.PUBLIC_URL = 'https://api.example.test'
process.env.CORS_ORIGINS = 'https://nomnomtails.in'

import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { after, before, describe, test } from 'node:test'
import request from 'supertest'

const { pool } = await import('../src/db.js')
const { migrate } = await import('../src/migrate.js')
const { createApp } = await import('../src/app.js')
const { hashPassword } = await import('../src/auth.js')
const { addDays, todayIST } = await import('../src/dates.js')

const app = createApp()
const auth = (t: string) => ({ Authorization: `Bearer ${t}` })
const day2 = addDays(todayIST(), 2)
const KEY_SECRET = 'test_secret_abc'
let owner = ''
let asha = ''
let address = ''
let bowl = ''
let campaignId = ''

const realFetch = globalThis.fetch
let n = 0
globalThis.fetch = (async (url: any, init?: any) => {
  if (String(url) === 'https://api.razorpay.com/v1/orders') return new Response(JSON.stringify({ id: `order_${++n}`, ...JSON.parse(init.body) }), { status: 200 })
  return realFetch(url, init)
}) as typeof fetch

const sign = (data: string) => createHmac('sha256', KEY_SECRET).update(data).digest('hex')
const impact = async () => (await request(app).get('/api/me/impact').set(auth(asha))).body.data
const raised = async () => (await request(app).get('/api/customer/campaigns').set(auth(asha))).body.data.find((c: any) => c.id === campaignId).summary.totalRaised
const placeOrder = async (communityMeals = 0) => {
  const o = (await request(app).post('/api/customer/orders').set(auth(asha)).send({ items: [{ dishId: bowl, quantity: 2 }], deliveryDate: day2, addressId: address, communityMeals })).body.data
  // A ₹50 kindness contribution chosen at checkout.
  assert.equal((await request(app).post(`/api/customer/campaigns/${campaignId}/contributions`).set(auth(asha))).status, 201)
  return (await request(app).get('/api/customer/orders').set(auth(asha))).body.data.find((x: any) => x.id === o.id)
}
const payOnline = async (kind: 'orders' | 'subscriptions', id: string, payId: string) => {
  const p = (await request(app).post(`/api/payments/${kind}/${id}/start`).set(auth(asha))).body.data
  const res = await request(app).post('/api/payments/verify').set(auth(asha)).send({ razorpay_order_id: p.providerOrderId, razorpay_payment_id: payId, razorpay_signature: sign(`${p.providerOrderId}|${payId}`) })
  assert.equal(res.body.data.paid, true)
}
const newPlan = async (price: number) =>
  (
    await pool.query(
      `INSERT INTO subscriptions (user_id, meal_plan_id, start_date, end_date, price, status)
       SELECT u.id, m.id, $1, $2, $3, 'PENDING' FROM users u, meal_plans m WHERE u.email = 'asha@example.com' AND m.name = 'Monthly' RETURNING id`,
      [addDays(todayIST(), 1), addDays(todayIST(), 30), price],
    )
  ).rows[0].id

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await migrate(() => {})
  await pool.query(`INSERT INTO users (name, email, password_hash, role, is_super_admin) VALUES ('Dipak', 'owner@example.com', $1, 'ADMIN', true)`, [await hashPassword('owner-password')])
  owner = (await request(app).post('/api/auth/login').send({ email: 'owner@example.com', password: 'owner-password' })).body.data.token
  asha = (await request(app).post('/api/auth/register').send({ name: 'Asha Rao', email: 'asha@example.com', password: 'kindness123' })).body.data.token
  address = (await request(app).post('/api/me/addresses').set(auth(asha)).send({ fullName: 'Asha Rao', phone: '9876543210', line1: '1 Main Rd', city: 'Bengaluru', state: 'Karnataka', pin: '560092' })).body.data.id
  bowl = (await request(app).post('/api/admin/products').set(auth(owner)).send({ name: 'Chicken Bowl', price: 20000 })).body.data.id
  campaignId = (await request(app).post('/api/admin/campaigns').set(auth(owner)).send({ name: 'Feed the streeties', description: '', costAmount: 5000, isActive: true })).body.data.id
  await request(app).post('/api/admin/meal-plans').set(auth(owner)).send({ name: 'Monthly', price: 300000, durationDays: 30 })
  const gw = await request(app).put('/api/admin/payment-gateway').set(auth(owner)).send({ enabled: true, provider: 'razorpay', keyId: 'rzp_test_abc', keySecret: KEY_SECRET, webhookSecret: 'wh', checkoutName: 'Nom Nom Tails', orders: true, subscriptions: true })
  assert.equal(gw.status, 200)
})

after(async () => {
  globalThis.fetch = realFetch
  await pool.end()
})

describe('kindness meter after payment', () => {
  test('a new order counts nothing until paid; admin "Paid · confirm" adds it', async () => {
    const o = await placeOrder(2) // ₹400 food + 2 community meals ₹30 + ₹50 contribution
    assert.equal(o.settlement.totalAmount, 40000 + 3000 + 5000)
    assert.deepEqual(await impact(), { paidOrders: 0, communityDogsFed: 0, kindnessRupees: 0 })
    assert.equal(await raised(), 0)

    const res = await request(app).patch(`/api/admin/orders/${o.id}`).set(auth(owner)).send({ paidAmount: o.settlement.totalAmount, paymentMethod: 'UPI', status: 'CONFIRMED' })
    assert.equal(res.status, 200)
    // 5% of ₹400 = ₹20, + ₹30 meals, + ₹50 contribution.
    assert.deepEqual(await impact(), { paidOrders: 1, communityDogsFed: 2, kindnessRupees: 100 })
    assert.equal(await raised(), 5000)
  })

  test('an order paid online counts straight away', async () => {
    const o = await placeOrder(1)
    await payOnline('orders', o.id, 'pay_o1')
    const row = (await pool.query('SELECT status, payment_status FROM orders WHERE id = $1', [o.id])).rows[0]
    assert.deepEqual(row, { status: 'CONFIRMED', payment_status: 'SETTLED' })
    // + ₹20 + ₹15 + ₹50.
    assert.deepEqual(await impact(), { paidOrders: 2, communityDogsFed: 3, kindnessRupees: 185 })
    assert.equal(await raised(), 10000)
  })

  test('a part payment does not count; cancelling a paid order takes it off', async () => {
    const o = await placeOrder()
    await request(app).patch(`/api/admin/orders/${o.id}`).set(auth(owner)).send({ paidAmount: 10000, paymentMethod: 'CASH' })
    assert.equal((await impact()).kindnessRupees, 185)
    await request(app).patch(`/api/admin/orders/${o.id}`).set(auth(owner)).send({ paidAmount: o.settlement.totalAmount, status: 'CONFIRMED' })
    assert.equal((await impact()).kindnessRupees, 185 + 20 + 50)
    await request(app).patch(`/api/admin/orders/${o.id}`).set(auth(owner)).send({ status: 'CANCELLED' })
    assert.equal((await impact()).kindnessRupees, 185)
    assert.equal(await raised(), 10000)
  })

  test('a meal plan counts once paid: admin "Paid · start plan" and online', async () => {
    const manual = await newPlan(300000)
    assert.equal((await impact()).kindnessRupees, 185)
    await request(app).patch(`/api/admin/subscriptions/${manual}`).set(auth(owner)).send({ paidAmount: 300000, paymentMethod: 'UPI', status: 'ACTIVE' })
    // 5% of ₹3,000 = ₹150.
    assert.deepEqual(await impact(), { paidOrders: 3, communityDogsFed: 3, kindnessRupees: 335 })

    const online = await newPlan(250000)
    await payOnline('subscriptions', online, 'pay_s1')
    assert.deepEqual(await impact(), { paidOrders: 4, communityDogsFed: 3, kindnessRupees: 460 })

    await request(app).patch(`/api/admin/subscriptions/${online}`).set(auth(owner)).send({ status: 'CANCELLED' })
    assert.equal((await impact()).kindnessRupees, 335)
  })

  test('the public meals ticker adds the kindness meter (in ₹15 meals) to the meals paid for directly', async () => {
    const d = (await request(app).get('/api/community-meal')).body.data
    // 3 community meals paid for; kindness ₹20 + ₹50 + ₹20 + ₹50 + ₹150 = ₹290 = 19 whole meals.
    assert.equal(d.mealsSponsored, 3)
    assert.equal(d.mealsServed, 3 + 19)
    assert.equal(d.mealsServedThisMonth, 3 + 19)
  })
})
