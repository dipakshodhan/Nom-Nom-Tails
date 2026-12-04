// "Feed a community dog" add-on, the kindness meter, and GST invoices sent on WhatsApp.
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
const { addDays, todayIST } = await import('../src/dates.js')
const { amountInWords, financialYear, splitGst, upiLink } = await import('../src/invoices.js')

const app = createApp()
const auth = (t: string) => ({ Authorization: `Bearer ${t}` })
const day2 = addDays(todayIST(), 2)
let admin = ''
let asha = ''
let address = ''
let bowl = ''

const pdfLink = (url: string) => url.replace('https://api.example.test', '')

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await migrate(() => {})
  await pool.query(`INSERT INTO users (name, email, password_hash, role) VALUES ('Owner', 'owner@example.com', $1, 'ADMIN')`, [await hashPassword('owner-password')])
  admin = (await request(app).post('/api/auth/login').send({ email: 'owner@example.com', password: 'owner-password' })).body.data.token
  asha = (await request(app).post('/api/auth/register').send({ name: 'Asha Rao', email: 'asha@example.com', password: 'kindness123' })).body.data.token
  address = (
    await request(app)
      .post('/api/me/addresses')
      .set(auth(asha))
      .send({ fullName: 'Asha Rao', phone: '9876543210', line1: '1 Main Rd', city: 'Bengaluru', state: 'Karnataka', pin: '560092' })
  ).body.data.id
  bowl = (await request(app).post('/api/admin/products').set(auth(admin)).send({ name: 'Chicken Bowl', price: 20000 })).body.data.id
})

after(() => pool.end())

describe('feed a community dog', () => {
  test('price comes from settings, defaults to ₹15 and can be changed or paused by the owner', async () => {
    assert.deepEqual((await request(app).get('/api/community-meal')).body.data, { enabled: true, price: 1500, monthlyGoal: 5000, mealsSponsored: 0, mealsServed: 0, mealsServedThisMonth: 0 })
    // The monthly goal is kept when an older admin build saves without it.
    assert.equal((await request(app).put('/api/admin/community-meal').set(auth(admin)).send({ enabled: true, price: 1500, monthlyGoal: 4000 })).body.data.monthlyGoal, 4000)
    const changed = await request(app).put('/api/admin/community-meal').set(auth(admin)).send({ enabled: false, price: 2000 })
    assert.equal(changed.status, 200)
    assert.equal(changed.body.data.monthlyGoal, 4000)
    const paused = await request(app)
      .post('/api/customer/orders')
      .set(auth(asha))
      .send({ items: [{ dishId: bowl, quantity: 1 }], deliveryDate: day2, addressId: address, communityMeals: 2 })
    assert.equal(paused.status, 400)
    await request(app).put('/api/admin/community-meal').set(auth(admin)).send({ enabled: true, price: 1500 })
  })

  test('meals are added to the order total and count on the kindness meter only once paid', async () => {
    const placed = await request(app)
      .post('/api/customer/orders')
      .set(auth(asha))
      .send({ items: [{ dishId: bowl, quantity: 2 }], deliveryDate: day2, addressId: address, communityMeals: 3 })
    assert.equal(placed.status, 201)
    const o = placed.body.data
    assert.deepEqual(o.communityMeals, { count: 3, pricePerMeal: 1500, amount: 4500 })
    assert.equal(o.settlement.totalAmount, 40000 + 4500)
    assert.equal(o.status, 'PENDING')

    // Not paid yet: nothing on the meter.
    assert.deepEqual((await request(app).get('/api/me/impact').set(auth(asha))).body.data, { paidOrders: 0, communityDogsFed: 0, kindnessRupees: 0 })

    // Admin records the UPI payment and confirms.
    const paid = await request(app).patch(`/api/admin/orders/${o.id}`).set(auth(admin)).send({ paidAmount: 44500, paymentMethod: 'UPI', status: 'CONFIRMED' })
    assert.equal(paid.body.data.settlement.status, 'SETTLED')
    assert.equal(paid.body.data.status, 'CONFIRMED')
    // 5% of ₹400 = ₹20, plus 3 meals × ₹15 = ₹45.
    assert.deepEqual((await request(app).get('/api/me/impact').set(auth(asha))).body.data, { paidOrders: 1, communityDogsFed: 3, kindnessRupees: 65 })

    // Community meals are not food sales.
    assert.equal((await request(app).get('/api/admin/stats').set(auth(admin))).body.data.revenue, 40000)
  })

  test('rejects silly quantities', async () => {
    const res = await request(app)
      .post('/api/customer/orders')
      .set(auth(asha))
      .send({ items: [{ dishId: bowl, quantity: 1 }], deliveryDate: day2, addressId: address, communityMeals: 100000 })
    assert.equal(res.status, 400)
  })
})

describe('invoices', () => {
  test('owner edits invoice settings, with checks on GSTIN and UPI ID', async () => {
    const s = (await request(app).get('/api/admin/invoice-settings').set(auth(admin))).body.data
    assert.equal(s.gstRate, 5)
    assert.equal(s.prefix, 'NNT')
    const bad = await request(app).put('/api/admin/invoice-settings').set(auth(admin)).send({ ...s, gstin: 'nope' })
    assert.equal(bad.status, 400)
    const badUpi = await request(app).put('/api/admin/invoice-settings').set(auth(admin)).send({ ...s, upiId: 'not a upi' })
    assert.equal(badUpi.status, 400)
    const saved = await request(app).put('/api/admin/invoice-settings').set(auth(admin)).send({ ...s, gstin: '29abcde1234f1z5', upiId: 'nomnomtails@okhdfcbank' })
    assert.equal(saved.status, 200)
    assert.equal(saved.body.data.gstin, '29ABCDE1234F1Z5')

    const preview = await request(app).get('/api/admin/invoice-settings/preview.pdf').set(auth(admin))
    assert.equal(preview.status, 200)
    assert.equal(preview.headers['content-type'], 'application/pdf')
  })

  test('an invoice is numbered, splits GST out of the total, and its PDF link works without signing in', async () => {
    const placed = await request(app)
      .post('/api/customer/orders')
      .set(auth(asha))
      .send({ items: [{ dishId: bowl, quantity: 1 }], deliveryDate: day2, addressId: address, communityMeals: 1 })
    const id = placed.body.data.id
    assert.equal((await request(app).get(`/api/admin/orders/${id}/invoice`).set(auth(admin))).status, 404)

    const made = await request(app).post(`/api/admin/orders/${id}/invoice`).set(auth(admin))
    assert.equal(made.status, 201)
    const inv = made.body.data
    assert.equal(inv.number, `NNT/${financialYear(todayIST())}/0001`)
    assert.equal(inv.total, 21500)
    assert.equal(inv.due, 21500)
    // ₹215 incl. 5% GST = ₹204.76 + ₹10.24, split CGST/SGST inside Karnataka.
    assert.deepEqual(inv.gst, { rate: 5, taxable: 20476, cgst: 512, sgst: 512, igst: 0, intraState: true })
    assert.equal(inv.phone, '9876543210')
    assert.match(inv.whatsappText, /NNT\/.*0001/)
    assert.match(inv.whatsappText, /nomnomtails@okhdfcbank/)
    assert.match(inv.url, /^https:\/\/api\.example\.test\/invoices\/[A-Za-z0-9_-]+\.pdf$/)

    // Refreshing keeps the number; the next order gets the next number.
    assert.equal((await request(app).post(`/api/admin/orders/${id}/invoice`).set(auth(admin))).body.data.number, inv.number)
    const other = await request(app).post('/api/customer/orders').set(auth(asha)).send({ items: [{ dishId: bowl, quantity: 1 }], deliveryDate: day2, addressId: address })
    assert.match((await request(app).post(`/api/admin/orders/${other.body.data.id}/invoice`).set(auth(admin))).body.data.number, /0002$/)

    const pdf = await request(app).get(pdfLink(inv.url)).buffer(true)
    assert.equal(pdf.status, 200)
    assert.equal(pdf.headers['content-type'], 'application/pdf')
    assert.equal(pdf.body.subarray(0, 5).toString(), '%PDF-')
    assert.equal((await request(app).get('/invoices/not-a-real-token-at-all.pdf')).status, 404)

    // The customer sees the invoice link on their order.
    const mine = (await request(app).get('/api/customer/orders').set(auth(asha))).body.data.find((o: any) => o.id === id)
    assert.equal(mine.invoice.number, inv.number)

    // Marking sent.
    assert.ok((await request(app).post(`/api/admin/orders/${id}/invoice/sent`).set(auth(admin))).body.data.sentAt)

    // Cancelled orders have no invoice.
    await request(app).patch(`/api/admin/orders/${other.body.data.id}`).set(auth(admin)).send({ status: 'CANCELLED' })
    assert.equal((await request(app).post(`/api/admin/orders/${other.body.data.id}/invoice`).set(auth(admin))).status, 400)
  })

  test('customers and staff without Orders cannot make invoices', async () => {
    const list = (await request(app).get('/api/customer/orders').set(auth(asha))).body.data
    assert.equal((await request(app).post(`/api/admin/orders/${list[0].id}/invoice`).set(auth(asha))).status, 403)
    assert.equal((await request(app).get('/api/admin/invoice-settings').set(auth(asha))).status, 403)
  })

  test('money helpers', () => {
    assert.equal(amountInWords(21500), 'Rupees Two Hundred Fifteen Only')
    assert.equal(amountInWords(12345678), 'Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six and Seventy Eight Paise Only')
    assert.equal(financialYear('2026-03-31'), '2025-26')
    assert.equal(financialYear('2026-04-01'), '2026-27')
    assert.deepEqual(splitGst(10500, 5, false), { rate: 5, taxable: 10000, cgst: 0, sgst: 0, igst: 500, intraState: false })
    assert.equal(upiLink({ id: 'a@b', name: 'Nom Nom' }, 21500, 'Invoice X'), 'upi://pay?pa=a%40b&pn=Nom%20Nom&am=215.00&cu=INR&tn=Invoice%20X')
  })
})
