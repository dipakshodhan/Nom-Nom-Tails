// EasyBase Frozen: a dish priced by the dog's weight that is delivered once a week (sizing.weeklyDelivery):
// a week of meals per delivery, ₹20 per weekly delivery, a 28-day month, skips add a week.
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
let admin = ''
let customer = ''
let frozen = ''
const minis = { sizeId: 'up-to-10kg', style: 'GRAVY' }

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await migrate(() => {})
  await pool.query(`INSERT INTO users (name, email, password_hash, role) VALUES ('Owner', 'owner@example.com', $1, 'ADMIN')`, [
    await hashPassword('owner-password'),
  ])
  admin = (await request(app).post('/api/auth/login').send({ email: 'owner@example.com', password: 'owner-password' })).body.data.token
  customer = (await request(app).post('/api/auth/register').send({ name: 'Asha', email: 'asha@example.com', password: 'kindness123' })).body.data
    .token
  await request(app).post('/api/me/addresses').set(auth(customer)).send({
    fullName: 'Asha', phone: '9999999999', line1: '1 Main Rd', city: 'Bengaluru', state: 'Karnataka', pin: '560092',
  })
})

after(() => pool.end())

describe('EasyBase Frozen: delivered once a week', () => {
  test('is preloaded hidden from the sheet: gravy only, 7 sizes, 2 meals a day, no trial', async () => {
    const list = (await request(app).get('/api/admin/products').set(auth(admin))).body.data
    const p = list.find((x: any) => x.name === 'EasyBase Frozen Home Made Dog Food (Gravy Only)')
    assert.ok(p)
    frozen = p.id
    assert.equal(p.isActive, false)
    assert.equal(p.slug, 'easybase-frozen')
    assert.equal(p.seo.metaTitle, 'EasyBase Frozen Home Made Dog Food, Bengaluru')
    assert.equal(p.sizing.weeklyDelivery, true)
    assert.equal(p.sizing.trial, false)
    assert.deepEqual(p.sizing.mealOptions, [2])
    assert.deepEqual(p.sizing.offeredStyles, ['GRAVY'])
    assert.deepEqual(p.sizing.sizes.map((z: any) => z.options.GRAVY.mealPrice / 100), [56, 75, 93, 110, 126, 142, 157])
    assert.deepEqual(p.sizing.sizes.map((z: any) => z.options.GRAVY.grams), [224, 302, 375, 444, 509, 571, 632], 'gravy cooks to 1.25 x the raw mix (350 ml water per kg)')
    assert.equal(p.price, 2 * 5600, 'menu from-price: Minis, 2 meals')
    assert.equal(p.images.length, 5, 'five photos, hero first')
    assert.equal(p.imageUrl, p.images[0].url)
    assert.match(p.imageUrl, /\/dishes\/easybase-frozen\/01-/)
    assert.match(p.description, /How to serve: thaw a pouch/)
    assert.deepEqual(p.nutrition, { kcalPer100g: 69, proteinPct: 10.7, fatPct: 2.9, fibrePct: 0.5, moisturePct: 82.2 })
    await request(app).patch(`/api/admin/products/${frozen}`).set(auth(admin)).send({ isActive: true })
    const pub = (await request(app).get(`/api/products/${frozen}`)).body.data
    assert.deepEqual(pub.sizing.terms.map((t: any) => [t.id, t.days, t.discountPct]), [['WEEK', 7, 2], ['MONTH', 28, 5]])
  })

  test('plans match the sheet: weekly ₹788 and monthly ₹3,059 for The Minis; one delivery a week', async () => {
    const start = addDays(todayIST(), 3)
    const sub = (term: string, portion = minis) =>
      request(app).post('/api/customer/subscriptions/dish').set(auth(customer)).send({ dishId: frozen, portion, term, startDate: start })
    // 14 × ₹56 = ₹784, −2% (₹15.68 → ₹16) = ₹768, + 1 × ₹20 = ₹788
    const week = await sub('WEEK')
    assert.equal(week.status, 201, JSON.stringify(week.body))
    assert.equal(week.body.data.price, 78800)
    assert.equal(week.body.data.deliveryDay, weekdayOf(start))
    assert.equal(week.body.data.endDate, addDays(start, 6))
    // 56 × ₹56 = ₹3,136, −5% (₹156.80 → ₹157) = ₹2,979, + 4 × ₹20 = ₹3,059
    const month = await sub('MONTH')
    assert.equal(month.status, 201)
    assert.equal(month.body.data.price, 305900)
    assert.equal(month.body.data.endDate, addDays(start, 27))
    // The Titans monthly: 56 × ₹157 = ₹8,792, −5% (₹439.60 → ₹440) = ₹8,352 + ₹80 = ₹8,432 (sheet).
    const titans = await sub('MONTH', { sizeId: 'up-to-40kg', style: 'GRAVY' })
    assert.equal(titans.body.data.price, 843200)
    await pool.query('DELETE FROM subscriptions WHERE id = ANY($1)', [[week.body.data.id, titans.body.data.id]])
    await pool.query("UPDATE subscriptions SET status = 'ACTIVE' WHERE status = 'PENDING'")

    // Kitchen: on the delivery day, a week of meals (7 × 2 = 14) in one bag; nothing the next day.
    const k = (await request(app).get(`/api/admin/kitchen?date=${start}`).set(auth(admin))).body.data
    assert.equal(k.totals.subscriptionDeliveries, 1)
    const row = k.sized.find((r: any) => r.dish === 'EasyBase Frozen Home Made Dog Food (Gravy Only)')
    assert.equal(row.meals, 14)
    assert.equal(row.mealGrams, 224)
    const chicken = k.ingredients.find((i: any) => i.name === 'Boneless chicken cubes')
    assert.equal(chicken.grams, Math.round(0.24 * 275 * 14))
    assert.ok(k.packing.some((p: any) => /7 days × 2 × 224 g/.test(p.items[0])))
    const next = (await request(app).get(`/api/admin/kitchen?date=${addDays(start, 1)}`).set(auth(admin))).body.data
    assert.equal(next.totals.subscriptionDeliveries, 0)
    const weekLater = (await request(app).get(`/api/admin/kitchen?date=${addDays(start, 7)}`).set(auth(admin))).body.data
    assert.equal(weekLater.totals.subscriptionDeliveries, 1)

    // Skipping a weekly delivery adds a week at the end.
    const skip = await request(app)
      .patch(`/api/customer/subscriptions/${month.body.data.id}`)
      .set(auth(customer))
      .send({ action: 'skip', date: addDays(start, 7) })
    assert.equal(skip.status, 200, JSON.stringify(skip.body))
    assert.equal(skip.body.data.endDate, addDays(start, 34))
  })

  test('no trial: one-off orders are refused', async () => {
    const addr = (await request(app).get('/api/me/addresses').set(auth(customer))).body.data[0]
    const order = await request(app)
      .post('/api/customer/orders')
      .set(auth(customer))
      .send({ items: [{ dishId: frozen, quantity: 1, portion: minis }], deliveryDate: addDays(todayIST(), 2), addressId: addr.id })
    assert.equal(order.status, 400)
    assert.match(order.body.error.message, /weekly or monthly subscription/)
  })
})
