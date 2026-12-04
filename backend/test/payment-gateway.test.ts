// Online payment gateway (Razorpay): off by default, super admin keys, checkout + signed webhook mark paid.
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
const WEBHOOK_SECRET = 'whsec_xyz'
let superAdmin = ''
let owner = ''
let asha = ''
let ravi = ''
let address = ''
let bowl = ''

// Razorpay's Orders API, faked: each call returns a new order id and remembers what was asked.
const realFetch = globalThis.fetch
const created: any[] = []
let failCreate = false
globalThis.fetch = (async (url: any, init?: any) => {
  if (String(url) === 'https://api.razorpay.com/v1/orders') {
    if (failCreate) return new Response(JSON.stringify({ error: { description: 'Authentication failed' } }), { status: 401 })
    const body = JSON.parse(init.body)
    const order = { id: `order_${created.length + 1}`, ...body, auth: init.headers.Authorization }
    created.push(order)
    return new Response(JSON.stringify(order), { status: 200 })
  }
  return realFetch(url, init)
}) as typeof fetch

const sign = (secret: string, data: string) => createHmac('sha256', secret).update(data).digest('hex')
const placeOrder = async (token = asha) =>
  (await request(app).post('/api/customer/orders').set(auth(token)).send({ items: [{ dishId: bowl, quantity: 1 }], deliveryDate: day2, addressId: address })).body.data
const webhook = (event: object, secret = WEBHOOK_SECRET) => {
  const raw = JSON.stringify(event)
  return request(app).post('/api/payments/webhook/razorpay').set('Content-Type', 'application/json').set('X-Razorpay-Signature', sign(secret, raw)).send(raw)
}
const settings = (patch: object = {}) => ({ enabled: true, provider: 'razorpay', keyId: 'rzp_test_abc123', keySecret: KEY_SECRET, webhookSecret: WEBHOOK_SECRET, checkoutName: 'Nom Nom Tails', orders: true, subscriptions: true, ...patch })

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await migrate(() => {})
  const pw = await hashPassword('owner-password')
  await pool.query(`INSERT INTO users (name, email, password_hash, role, is_super_admin) VALUES ('Dipak', 'super@example.com', $1, 'ADMIN', true), ('Other owner', 'owner@example.com', $1, 'ADMIN', false)`, [pw])
  superAdmin = (await request(app).post('/api/auth/login').send({ email: 'super@example.com', password: 'owner-password' })).body.data.token
  owner = (await request(app).post('/api/auth/login').send({ email: 'owner@example.com', password: 'owner-password' })).body.data.token
  asha = (await request(app).post('/api/auth/register').send({ name: 'Asha Rao', email: 'asha@example.com', password: 'kindness123' })).body.data.token
  ravi = (await request(app).post('/api/auth/register').send({ name: 'Ravi', email: 'ravi@example.com', password: 'kindness123' })).body.data.token
  address = (
    await request(app)
      .post('/api/me/addresses')
      .set(auth(asha))
      .send({ fullName: 'Asha Rao', phone: '9876543210', line1: '1 Main Rd', city: 'Bengaluru', state: 'Karnataka', pin: '560092' })
  ).body.data.id
  bowl = (await request(app).post('/api/admin/products').set(auth(superAdmin)).send({ name: 'Chicken Bowl', price: 20000 })).body.data.id
})

after(async () => {
  globalThis.fetch = realFetch
  await pool.end()
})

describe('payment gateway settings', () => {
  test('starts switched off, and the site sees no keys', async () => {
    assert.deepEqual((await request(app).get('/api/payments/config')).body.data, { enabled: false })
    const o = await placeOrder()
    const res = await request(app).post(`/api/payments/orders/${o.id}/start`).set(auth(asha))
    assert.equal(res.status, 409)
    assert.equal(created.length, 0)
  })

  test('only the super admin can see or change the keys', async () => {
    assert.equal((await request(app).get('/api/admin/payment-gateway').set(auth(owner))).status, 403)
    assert.equal((await request(app).put('/api/admin/payment-gateway').set(auth(owner)).send(settings())).status, 403)
    const s = (await request(app).get('/api/admin/payment-gateway').set(auth(superAdmin))).body.data
    assert.equal(s.enabled, false)
    assert.equal(s.keySecretSet, false)
    assert.equal(s.webhookUrl, 'https://api.example.test/api/payments/webhook/razorpay')
  })

  test('cannot be switched on without keys', async () => {
    const res = await request(app).put('/api/admin/payment-gateway').set(auth(superAdmin)).send(settings({ keyId: '', keySecret: '' }))
    assert.equal(res.status, 400)
    assert.equal((await request(app).get('/api/admin/payment-gateway').set(auth(superAdmin))).body.data.enabled, false)
  })

  test('secrets are saved but never sent back; an empty secret keeps the saved one', async () => {
    const res = await request(app).put('/api/admin/payment-gateway').set(auth(superAdmin)).send(settings())
    assert.equal(res.status, 200)
    assert.equal(res.body.data.enabled, true)
    assert.equal(res.body.data.testMode, true)
    assert.equal(res.body.data.keySecretSet, true)
    assert.equal(JSON.stringify(res.body.data).includes(KEY_SECRET), false)
    assert.equal(JSON.stringify(res.body.data).includes(WEBHOOK_SECRET), false)
    const again = await request(app).put('/api/admin/payment-gateway').set(auth(superAdmin)).send(settings({ keySecret: '', webhookSecret: '' }))
    assert.equal(again.body.data.keySecretSet, true)
    assert.equal(again.body.data.webhookSecretSet, true)
    const pub = (await request(app).get('/api/payments/config')).body.data
    assert.equal(pub.enabled, true)
    assert.equal(pub.keyId, 'rzp_test_abc123')
    assert.equal(JSON.stringify(pub).includes(KEY_SECRET), false)
  })
})

describe('paying online', () => {
  test('checkout success marks the order paid and confirmed, once', async () => {
    const o = await placeOrder()
    const start = await request(app).post(`/api/payments/orders/${o.id}/start`).set(auth(asha))
    assert.equal(start.status, 200)
    const p = start.body.data
    assert.equal(p.amount, 20000)
    assert.equal(p.keyId, 'rzp_test_abc123')
    assert.equal(p.prefill.email, 'asha@example.com')
    const rz = created.at(-1)
    assert.equal(rz.amount, 20000)
    assert.equal(rz.currency, 'INR')
    assert.equal(rz.auth, `Basic ${Buffer.from(`rzp_test_abc123:${KEY_SECRET}`).toString('base64')}`)
    assert.ok(rz.receipt.length <= 40)

    // Tapping Pay again soon reuses the same gateway order.
    assert.equal((await request(app).post(`/api/payments/orders/${o.id}/start`).set(auth(asha))).body.data.providerOrderId, p.providerOrderId)

    // Two taps at the same moment still open just one gateway order.
    const before = created.length
    const o2 = await placeOrder()
    const both = await Promise.all([1, 2].map(() => request(app).post(`/api/payments/orders/${o2.id}/start`).set(auth(asha))))
    assert.equal(both[0].body.data.providerOrderId, both[1].body.data.providerOrderId)
    assert.equal(created.length, before + 1)

    // Someone else can't pay into or confirm Asha's order.
    assert.equal((await request(app).post(`/api/payments/orders/${o.id}/start`).set(auth(ravi))).status, 404)

    const forged = await request(app).post('/api/payments/verify').set(auth(asha)).send({ razorpay_order_id: p.providerOrderId, razorpay_payment_id: 'pay_1', razorpay_signature: 'f'.repeat(64) })
    assert.equal(forged.status, 400)

    const good = { razorpay_order_id: p.providerOrderId, razorpay_payment_id: 'pay_1', razorpay_signature: sign(KEY_SECRET, `${p.providerOrderId}|pay_1`) }
    const ok = await request(app).post('/api/payments/verify').set(auth(asha)).send(good)
    assert.equal(ok.status, 200)
    assert.equal(ok.body.data.paid, true)

    const order = (await request(app).get('/api/customer/orders').set(auth(asha))).body.data.find((x: any) => x.id === o.id)
    assert.equal(order.status, 'CONFIRMED')
    assert.deepEqual(order.settlement, { totalAmount: 20000, paidAmount: 20000, status: 'SETTLED', method: 'ONLINE' })

    // The webhook for the same payment arrives later: nothing is counted twice.
    const hook = await webhook({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_1', order_id: p.providerOrderId, amount: 20000, method: 'upi' } } } })
    assert.equal(hook.status, 200)
    const ledger = (await pool.query('SELECT amount, method, reference, recorded_by FROM payments WHERE order_id = $1', [o.id])).rows
    assert.deepEqual(ledger, [{ amount: 20000, method: 'ONLINE', reference: 'pay_1', recorded_by: null }])
    const notes = (await pool.query("SELECT title FROM notifications WHERE type = 'ORDER_CONFIRMED'")).rows
    assert.equal(notes.length, 1)
    const alerts = (await pool.query("SELECT title, body FROM admin_notifications WHERE type = 'ORDER_PAID_ONLINE' AND order_id = $1", [o.id])).rows
    assert.equal(alerts.length, 1)
    assert.equal(alerts[0].title, 'Paid online · Asha Rao')

    // Paid: nothing more to start.
    assert.equal((await request(app).post(`/api/payments/orders/${o.id}/start`).set(auth(asha))).status, 409)
  })

  test('a signed webhook alone marks the order paid (customer closed the browser)', async () => {
    const o = await placeOrder()
    const p = (await request(app).post(`/api/payments/orders/${o.id}/start`).set(auth(asha))).body.data
    const bad = await webhook({ event: 'order.paid', payload: { payment: { entity: { id: 'pay_2', order_id: p.providerOrderId, amount: 20000 } } } }, 'wrong-secret')
    assert.equal(bad.status, 400)
    const res = await webhook({ event: 'order.paid', payload: { payment: { entity: { id: 'pay_2', order_id: p.providerOrderId, amount: 20000, method: 'card' } }, order: { entity: { id: p.providerOrderId } } } })
    assert.equal(res.status, 200)
    const row = (await pool.query('SELECT status, payment_status, payment_method FROM orders WHERE id = $1', [o.id])).rows[0]
    assert.deepEqual(row, { status: 'CONFIRMED', payment_status: 'SETTLED', payment_method: 'ONLINE' })
    const gp = (await pool.query('SELECT status, method FROM gateway_payments WHERE provider_order_id = $1', [p.providerOrderId])).rows[0]
    assert.deepEqual(gp, { status: 'PAID', method: 'card' })
  })

  test('a failed payment changes nothing on the order', async () => {
    const o = await placeOrder()
    const p = (await request(app).post(`/api/payments/orders/${o.id}/start`).set(auth(asha))).body.data
    await webhook({ event: 'payment.failed', payload: { payment: { entity: { id: 'pay_3', order_id: p.providerOrderId, error_description: 'Bank declined' } } } })
    const row = (await pool.query('SELECT status, payment_status FROM orders WHERE id = $1', [o.id])).rows[0]
    assert.deepEqual(row, { status: 'PENDING', payment_status: 'UNSETTLED' })
    const recent = (await request(app).get('/api/admin/payment-gateway').set(auth(superAdmin))).body.data.recent
    assert.equal(recent.find((r: any) => r.providerOrderId === p.providerOrderId).error, 'Bank declined')
  })

  test('wrong keys give the customer a plain message', async () => {
    failCreate = true
    const o = await placeOrder()
    const res = await request(app).post(`/api/payments/orders/${o.id}/start`).set(auth(asha))
    failCreate = false
    assert.equal(res.status, 502)
    assert.match(res.body.error.message, /UPI/)
  })

  test('a meal plan waiting for payment starts once paid online, moved to tomorrow if its start has passed', async () => {
    const plan = (await request(app).post('/api/admin/meal-plans').set(auth(superAdmin)).send({ name: 'Monthly', price: 300000, durationDays: 30 })).body.data
    assert.ok(plan?.id, 'meal plan created')
    const today = todayIST()
    const sub = (
      await pool.query(
        `INSERT INTO subscriptions (user_id, meal_plan_id, start_date, end_date, price, status) SELECT id, $1, $2, $3, 300000, 'PENDING' FROM users WHERE email = 'asha@example.com' RETURNING id`,
        [plan.id, addDays(today, -2), addDays(today, 27)],
      )
    ).rows[0]
    const p = (await request(app).post(`/api/payments/subscriptions/${sub.id}/start`).set(auth(asha))).body.data
    assert.equal(p.amount, 300000)
    await request(app)
      .post('/api/payments/verify')
      .set(auth(asha))
      .send({ razorpay_order_id: p.providerOrderId, razorpay_payment_id: 'pay_4', razorpay_signature: sign(KEY_SECRET, `${p.providerOrderId}|pay_4`) })
    const row = (await pool.query('SELECT status, payment_status, start_date, end_date FROM subscriptions WHERE id = $1', [sub.id])).rows[0]
    assert.deepEqual(row, { status: 'ACTIVE', payment_status: 'SETTLED', start_date: addDays(today, 1), end_date: addDays(today, 30) })
  })

  test('switching off stops new payments but a late webhook for one already started still counts', async () => {
    const o = await placeOrder()
    const p = (await request(app).post(`/api/payments/orders/${o.id}/start`).set(auth(asha))).body.data
    await request(app).put('/api/admin/payment-gateway').set(auth(superAdmin)).send(settings({ enabled: false, keySecret: '', webhookSecret: '' }))
    assert.deepEqual((await request(app).get('/api/payments/config')).body.data, { enabled: false })
    const o2 = await placeOrder()
    assert.equal((await request(app).post(`/api/payments/orders/${o2.id}/start`).set(auth(asha))).status, 409)
    await webhook({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_5', order_id: p.providerOrderId, amount: 20000 } } } })
    assert.equal((await pool.query('SELECT payment_status FROM orders WHERE id = $1', [o.id])).rows[0].payment_status, 'SETTLED')
  })
})
