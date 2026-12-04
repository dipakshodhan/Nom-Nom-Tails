// Sponsor meals for streeties with no food order: create, pay (admin or online), kindness meter,
// invoice, and kept out of the kitchen, delivery run, order history and food-order counts.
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
const { todayIST } = await import('../src/dates.js')

const app = createApp()
const auth = (t: string) => ({ Authorization: `Bearer ${t}` })
const KEY_SECRET = 'test_secret_abc'
let owner = ''
let asha = ''

const realFetch = globalThis.fetch
let n = 0
globalThis.fetch = (async (url: any, init?: any) => {
  if (String(url) === 'https://api.razorpay.com/v1/orders') return new Response(JSON.stringify({ id: `order_${++n}`, ...JSON.parse(init.body) }), { status: 200 })
  return realFetch(url, init)
}) as typeof fetch
const sign = (data: string) => createHmac('sha256', KEY_SECRET).update(data).digest('hex')
const impact = async () => (await request(app).get('/api/me/impact').set(auth(asha))).body.data
const sponsor = (meals: number) => request(app).post('/api/customer/sponsorships').set(auth(asha)).send({ meals })

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await migrate(() => {})
  await pool.query(`INSERT INTO users (name, email, password_hash, role, is_super_admin) VALUES ('Dipak', 'owner@example.com', $1, 'ADMIN', true)`, [await hashPassword('owner-password')])
  owner = (await request(app).post('/api/auth/login').send({ email: 'owner@example.com', password: 'owner-password' })).body.data.token
  asha = (await request(app).post('/api/auth/register').send({ name: 'Asha Rao', email: 'asha@example.com', password: 'kindness123' })).body.data.token
  const gw = await request(app).put('/api/admin/payment-gateway').set(auth(owner)).send({ enabled: true, provider: 'razorpay', keyId: 'rzp_test_abc', keySecret: KEY_SECRET, webhookSecret: 'wh', checkoutName: 'Nom Nom Tails', orders: true, subscriptions: true })
  assert.equal(gw.status, 200)
})

after(async () => {
  globalThis.fetch = realFetch
  await pool.end()
})

describe('sponsor meals for streeties', () => {
  test('needs sign-in and at least one meal', async () => {
    assert.equal((await request(app).post('/api/customer/sponsorships').send({ meals: 2 })).status, 401)
    assert.equal((await sponsor(0)).status, 400)
    assert.equal((await sponsor(501)).status, 400)
  })

  test('10 meals = ₹150, pending; admin "Paid · confirm" marks it done and fills the kindness meter', async () => {
    const res = await sponsor(10)
    assert.equal(res.status, 201)
    const s = res.body.data
    assert.equal(s.kind, 'SPONSORSHIP')
    assert.equal(s.status, 'PENDING')
    assert.equal(s.settlement.totalAmount, 15000)
    assert.deepEqual(s.communityMeals, { count: 10, pricePerMeal: 1500, amount: 15000 })
    assert.deepEqual(await impact(), { paidOrders: 0, communityDogsFed: 0, kindnessRupees: 0 })

    // The admin bell hears about it.
    const bell = (await pool.query("SELECT title FROM admin_notifications WHERE type = 'SPONSORSHIP_PLACED'")).rows
    assert.equal(bell.length, 1)
    assert.match(bell[0].title, /Meals sponsored · Asha Rao/)

    // Invoice: one line, no delivery date.
    const inv = await request(app).post(`/api/admin/orders/${s.id}/invoice`).set(auth(owner))
    assert.equal(inv.status, 201)
    const data = (await pool.query('SELECT data FROM invoices WHERE order_id = $1', [s.id])).rows[0].data
    assert.equal(data.sponsorship, true)
    assert.deepEqual(data.lines.map((l: any) => [l.name, l.quantity, l.amount]), [['Sponsored meal for streeties', 10, 15000]])
    assert.match(inv.body.data.whatsappText, /sponsoring meals for streeties/)

    const paid = await request(app).patch(`/api/admin/orders/${s.id}`).set(auth(owner)).send({ paidAmount: 15000, paymentMethod: 'UPI', status: 'CONFIRMED' })
    assert.equal(paid.status, 200)
    assert.equal(paid.body.data.status, 'DELIVERED')
    // Each meal feeds one streetie; it is not a food order.
    assert.deepEqual(await impact(), { paidOrders: 0, communityDogsFed: 10, kindnessRupees: 150 })
    const note = (await pool.query("SELECT title FROM notifications WHERE type = 'SPONSORSHIP_DELIVERED'")).rows
    assert.equal(note.length, 1)
  })

  test('paid online counts straight away', async () => {
    const s = (await sponsor(3)).body.data
    const p = (await request(app).post(`/api/payments/orders/${s.id}/start`).set(auth(asha))).body.data
    assert.equal(p.amount, 4500)
    const v = await request(app).post('/api/payments/verify').set(auth(asha)).send({ razorpay_order_id: p.providerOrderId, razorpay_payment_id: 'pay_sp1', razorpay_signature: sign(`${p.providerOrderId}|pay_sp1`) })
    assert.equal(v.body.data.paid, true)
    const row = (await pool.query('SELECT status, payment_status FROM orders WHERE id = $1', [s.id])).rows[0]
    assert.deepEqual(row, { status: 'DELIVERED', payment_status: 'SETTLED' })
    assert.deepEqual(await impact(), { paidOrders: 0, communityDogsFed: 13, kindnessRupees: 195 })
    // The home banner's public count: only paid meals.
    assert.equal((await request(app).get('/api/community-meal')).body.data.mealsSponsored, 13)
  })

  test('listed under sponsorships, not orders; never in the kitchen or delivery run; in accounts', async () => {
    assert.equal((await request(app).get('/api/customer/orders').set(auth(asha))).body.data.length, 0)
    const mine = (await request(app).get('/api/customer/sponsorships').set(auth(asha))).body.data
    assert.equal(mine.length, 2)
    const today = todayIST()
    const runs = (await request(app).get(`/api/admin/deliveries?date=${today}`).set(auth(owner))).body.data
    assert.equal(runs.totals.stops, 0)
    const kitchen = (await request(app).get(`/api/admin/kitchen?date=${today}`).set(auth(owner))).body.data
    assert.equal(JSON.stringify(kitchen).includes('Asha'), false)
    const acc = (await request(app).get(`/api/admin/accounts/summary?from=${today}&to=${today}`).set(auth(owner))).body.data
    assert.deepEqual(acc.profitAndLoss.sales.sponsorships, { count: 2, meals: 13, amount: 19500 })
    assert.equal(acc.profitAndLoss.sales.orders, 0)
    // Admin order list shows them, so they can be invoiced and confirmed.
    const list = (await request(app).get('/api/admin/orders').set(auth(owner))).body.data
    assert.equal(list.filter((o: any) => o.kind === 'SPONSORSHIP').length, 2)
    // Customer view: not counted as food orders; first/last order dates stay empty.
    const ashaId = list[0].customer.id
    const detail = (await request(app).get(`/api/admin/users/${ashaId}`).set(auth(owner))).body.data
    assert.equal(detail.stats.orders, 0)
    assert.equal(detail.stats.sponsorships, 2)
    assert.equal(detail.stats.firstOrder, null)
    const users = (await request(app).get('/api/admin/users').set(auth(owner))).body.data
    assert.equal(users.find((u: any) => u.id === ashaId).orderCount ?? 0, 0)
  })

  test('an unpaid sponsorship reminder does not mention a delivery', async () => {
    const s = (await sponsor(4)).body.data
    const tracker = (await request(app).get('/api/admin/payments').set(auth(owner))).body.data
    const row = tracker.pending.find((x: any) => x.id === s.id)
    assert.equal(row.sponsorship, true)
    assert.equal(row.label, '4 streetie meals sponsored')
    await request(app).post('/api/admin/payments/remind').set(auth(owner)).send({ kind: 'order', id: s.id })
    const note = (await pool.query("SELECT body FROM notifications WHERE type = 'PAYMENT_REMINDER' ORDER BY created_at DESC LIMIT 1")).rows[0]
    assert.match(note.body, /the 4 streetie meals you sponsored/)
  })

  test('paused when the owner switches community meals off', async () => {
    await request(app).put('/api/admin/community-meal').set(auth(owner)).send({ enabled: false, price: 1500 })
    assert.equal((await sponsor(1)).status, 400)
  })
})
