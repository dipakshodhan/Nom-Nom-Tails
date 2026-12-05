// Pet profiles, ingredient details, the Kindness impact counter and self-serve subscription controls.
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
let bowl = ''
let patty = ''
let planA = ''
let planB = ''
let addressId = ''

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await migrate(() => {})
  await pool.query(`INSERT INTO users (name, email, password_hash, role) VALUES ('Owner', 'owner@example.com', $1, 'ADMIN')`, [
    await hashPassword('owner-password'),
  ])
  admin = (await request(app).post('/api/auth/login').send({ email: 'owner@example.com', password: 'owner-password' })).body.data.token
  customer = (await request(app).post('/api/auth/register').send({ name: 'Ravi', email: 'ravi@example.com', password: 'kindness123' })).body
    .data.token
})

after(() => pool.end())

describe('UX features', () => {
  test('admin adds ingredients and nutrition; the public catalogue shows them', async () => {
    const p = await request(app)
      .post('/api/admin/products')
      .set(auth(admin))
      .send({
        name: 'Classic Chicken Bowl: Daily Meal for Community Dogs',
        price: 3500,
        ingredients: ['Chicken', 'Rice', 'Pumpkin'],
        allergens: ['chicken', 'rice', 'chicken'],
        nutrition: { kcalPer100g: 140, proteinPct: 12 },
        benefits: 'Lean protein and gentle carbs.',
        isCommunityMeal: true,
      })
    assert.equal(p.status, 201)
    bowl = p.body.data.id
    assert.deepEqual(p.body.data.allergens, ['chicken', 'rice'])
    assert.equal(p.body.data.isCommunityMeal, true)

    const bad = await request(app).post('/api/admin/products').set(auth(admin)).send({ name: 'X', price: 1, allergens: ['peanut'] })
    assert.equal(bad.status, 400)

    patty = (await request(app).post('/api/admin/products').set(auth(admin)).send({ name: 'Fish Patty', price: 19900, allergens: ['fish'] })).body
      .data.id

    // A partial update keeps the fields it does not mention.
    const upd = await request(app).patch(`/api/admin/products/${bowl}`).set(auth(admin)).send({ price: 3600 })
    assert.equal(upd.status, 200)
    assert.deepEqual(upd.body.data.ingredients, ['Chicken', 'Rice', 'Pumpkin'])
    assert.equal(upd.body.data.isCommunityMeal, true)

    const pub = await request(app).get(`/api/products/${bowl}`)
    assert.equal(pub.body.data.nutrition.kcalPer100g, 140)
    assert.equal(pub.body.data.benefits, 'Lean protein and gentle carbs.')

    planA = (await request(app).post('/api/admin/meal-plans').set(auth(admin)).send({ name: 'Chicken Plan', price: 300000, dishIds: [bowl] })).body
      .data.id
    planB = (await request(app).post('/api/admin/meal-plans').set(auth(admin)).send({ name: 'Fish Plan', price: 150000, dishIds: [patty] })).body
      .data.id
    const plans = await request(app).get('/api/meal-plans')
    assert.deepEqual(plans.body.data.find((m: any) => m.id === planB).dishes[0].allergens, ['fish'])
  })

  test('dish photos: several in order, the first is the main image; older admin builds still work', async () => {
    const created = await request(app)
      .post('/api/admin/products')
      .set(auth(admin))
      .send({
        name: 'Photo Bowl',
        price: 20000,
        images: [
          { url: 'https://example.com/a.webp', alt: 'The bowl' },
          { url: '/storage/uploads/b.webp', alt: '' },
        ],
      })
    assert.equal(created.status, 201)
    const id = created.body.data.id
    assert.equal(created.body.data.imageUrl, 'https://example.com/a.webp')
    const pub = (await request(app).get(`/api/products/${id}`)).body.data
    assert.equal(pub.images.length, 2)
    assert.equal(pub.images[0].alt, 'The bowl')
    assert.match(pub.images[1].url, /^https?:\/\/.+\/storage\/uploads\/b\.webp$/)

    // Reorder: the second photo becomes the main one.
    const swapped = await request(app)
      .patch(`/api/admin/products/${id}`)
      .set(auth(admin))
      .send({ images: [pub.images[1], pub.images[0]] })
    assert.equal(swapped.status, 200)
    assert.equal(swapped.body.data.imageUrl, pub.images[1].url)
    assert.equal(swapped.body.data.images[1].url, 'https://example.com/a.webp')

    // An older admin sending the same main image keeps the gallery; a new main image replaces it.
    const same = await request(app).patch(`/api/admin/products/${id}`).set(auth(admin)).send({ imageUrl: swapped.body.data.imageUrl, name: 'Photo Bowl 2' })
    assert.equal(same.body.data.images.length, 2)
    const other = await request(app).patch(`/api/admin/products/${id}`).set(auth(admin)).send({ imageUrl: 'https://example.com/c.webp' })
    assert.deepEqual(other.body.data.images, [{ url: 'https://example.com/c.webp', alt: '' }])

    // No photos at all.
    const none = await request(app).patch(`/api/admin/products/${id}`).set(auth(admin)).send({ images: [] })
    assert.equal(none.body.data.imageUrl, null)
    assert.deepEqual(none.body.data.images, [])
    assert.equal((await request(app).patch(`/api/admin/products/${id}`).set(auth(admin)).send({ images: Array(13).fill({ url: 'https://example.com/x.webp' }) })).status, 400)
    await request(app).delete(`/api/admin/products/${id}`).set(auth(admin))
  })

  test('pet profiles: create, validate, update, delete, private to the owner', async () => {
    const res = await request(app)
      .post('/api/me/pets')
      .set(auth(customer))
      .send({ name: 'Bruno', ageMonths: 30, weightKg: 18.5, activity: 'HIGH', isNeutered: false, allergies: ['chicken'] })
    assert.equal(res.status, 201)
    assert.equal(res.body.data.weightKg, 18.5)
    const id = res.body.data.id

    const bad = await request(app).post('/api/me/pets').set(auth(customer)).send({ name: '', ageMonths: 0, weightKg: 500 })
    assert.equal(bad.status, 400)

    const upd = await request(app).patch(`/api/me/pets/${id}`).set(auth(customer)).send({ weightKg: 20 })
    assert.equal(upd.body.data.weightKg, 20)
    assert.deepEqual(upd.body.data.allergies, ['chicken'])

    const other = (await request(app).post('/api/auth/register').send({ name: 'O', email: 'o@example.com', password: 'kindness123' })).body.data.token
    assert.equal((await request(app).get('/api/me/pets').set(auth(other))).body.data.length, 0)
    assert.equal((await request(app).delete(`/api/me/pets/${id}`).set(auth(other))).status, 404)

    assert.equal((await request(app).get('/api/me/pets').set(auth(customer))).body.data.length, 1)
    assert.equal((await request(app).delete(`/api/me/pets/${id}`).set(auth(customer))).status, 204)
  })

  test('kindness impact counts only paid, non-cancelled orders', async () => {
    addressId = (
      await request(app).post('/api/me/addresses').set(auth(customer)).send({
        fullName: 'Ravi',
        phone: '9999999999',
        line1: '1 Main Rd',
        city: 'Bengaluru',
        state: 'Karnataka',
        pin: '560092',
      })
    ).body.data.id
    const place = async (items: { dishId: string; quantity: number }[]) =>
      (
        await request(app)
          .post('/api/customer/orders')
          .set(auth(customer))
          .send({ items, deliveryDate: addDays(todayIST(), 2), addressId })
      ).body.data

    const paid = await place([
      { dishId: bowl, quantity: 4 },
      { dishId: patty, quantity: 1 },
    ])
    const unpaid = await place([{ dishId: bowl, quantity: 10 }])
    const cancelled = await place([{ dishId: bowl, quantity: 3 }])

    let impact = (await request(app).get('/api/me/impact').set(auth(customer))).body.data
    assert.deepEqual(impact, { paidOrders: 0, communityDogsFed: 0, kindnessRupees: 0 })

    await request(app).patch(`/api/admin/orders/${paid.id}`).set(auth(admin)).send({ paidAmount: paid.settlement.totalAmount, paymentMethod: 'UPI' })
    await request(app).patch(`/api/admin/orders/${unpaid.id}`).set(auth(admin)).send({ paidAmount: 100, paymentMethod: 'CASH' })
    await request(app).patch(`/api/admin/orders/${cancelled.id}`).set(auth(admin)).send({ paidAmount: cancelled.settlement.totalAmount, paymentMethod: 'UPI' })
    await request(app).patch(`/api/admin/orders/${cancelled.id}`).set(auth(admin)).send({ status: 'CANCELLED' })

    impact = (await request(app).get('/api/me/impact').set(auth(customer))).body.data
    // Paid order: 4 x 36 + 199 = 343 rupees, 5% = 17.15, rounded to 17.
    assert.deepEqual(impact, { paidOrders: 1, communityDogsFed: 4, kindnessRupees: 17 })
  })

  test('subscription: skip, unskip, pause, resume, change plan and day', async () => {
    const tomorrow = addDays(todayIST(), 1)
    const day = weekdayOf(addDays(tomorrow, 1))
    const created = await request(app)
      .post('/api/customer/subscriptions')
      .set(auth(customer))
      .send({ mealPlanId: planA, deliveryDay: day, startDate: tomorrow, endDate: addDays(tomorrow, 28), isAutoRenew: false })
    assert.equal(created.status, 201)
    const sub = created.body.data
    await pool.query("UPDATE subscriptions SET status = 'ACTIVE' WHERE status = 'PENDING'") // paid and confirmed by the admin
    const patch = (body: object) => request(app).patch(`/api/customer/subscriptions/${sub.id}`).set(auth(customer)).send(body)
    const firstDelivery = addDays(tomorrow, 1)

    // Skip one delivery: a week is added at the end.
    let res = await patch({ action: 'skip', date: firstDelivery })
    assert.equal(res.status, 200)
    assert.deepEqual(res.body.data.skippedDates, [firstDelivery])
    assert.equal(res.body.data.endDate, addDays(sub.endDate, 7))
    assert.equal((await patch({ action: 'skip', date: firstDelivery })).status, 400)
    assert.equal((await patch({ action: 'skip', date: addDays(firstDelivery, 1) })).status, 400) // not a delivery day
    assert.equal((await patch({ action: 'skip', date: todayIST() })).status, 400) // too late

    res = await patch({ action: 'unskip', date: firstDelivery })
    assert.deepEqual(res.body.data.skippedDates, [])
    assert.equal(res.body.data.endDate, sub.endDate)

    // Pause for two weeks: the two missed deliveries move the end date two weeks later.
    res = await patch({ action: 'pause', resumeOn: addDays(tomorrow, 14) })
    assert.equal(res.status, 200)
    assert.equal(res.body.data.status, 'PAUSED')
    assert.equal(res.body.data.pausedFrom, tomorrow)
    assert.equal(res.body.data.endDate, addDays(sub.endDate, 14))
    assert.equal((await patch({ action: 'skip', date: firstDelivery })).status, 400)
    assert.equal((await patch({ action: 'change', deliveryDay: day === 'MONDAY' ? 'TUESDAY' : 'MONDAY' })).status, 400)

    // Resuming early gives back the weeks that were not used.
    res = await patch({ action: 'resume' })
    assert.equal(res.body.data.status, 'ACTIVE')
    assert.equal(res.body.data.pausedFrom, null)
    assert.equal(res.body.data.endDate, sub.endDate)

    // A dated pause that has run out resumes by itself.
    await pool.query(`UPDATE subscriptions SET status='PAUSED', paused_from=$2, paused_until=$3 WHERE id=$1`, [
      sub.id,
      addDays(todayIST(), -7),
      todayIST(),
    ])
    const list = await request(app).get('/api/customer/subscriptions').set(auth(customer))
    assert.equal(list.body.data[0].status, 'ACTIVE')

    // Change plan: same term at the new plan's rate (1500 vs 3000 a month halves the price).
    res = await patch({ action: 'change', mealPlanId: planB })
    assert.equal(res.status, 200)
    assert.equal(res.body.data.mealPlanId, planB)
    assert.equal(res.body.data.price, sub.price / 2)

    // Change day drops upcoming skips and the weeks they added.
    await patch({ action: 'skip', date: firstDelivery })
    const newDay = day === 'MONDAY' ? 'TUESDAY' : 'MONDAY'
    res = await patch({ action: 'change', deliveryDay: newDay })
    assert.equal(res.body.data.deliveryDay, newDay)
    assert.deepEqual(res.body.data.skippedDates, [])
    assert.equal(res.body.data.endDate, sub.endDate)

    res = await patch({ action: 'autoRenew', isAutoRenew: true })
    assert.equal(res.body.data.isAutoRenew, true)

    // An open-ended pause that runs past the original end date can still be resumed, and the
    // missed deliveries are added on.
    await pool.query(`UPDATE subscriptions SET status='PAUSED', start_date=$2, paused_from=$3, paused_until=NULL, end_date=$4 WHERE id=$1`, [
      sub.id,
      addDays(todayIST(), -60),
      addDays(todayIST(), -21),
      addDays(todayIST(), -1),
    ])
    res = await patch({ action: 'resume' })
    assert.equal(res.status, 200)
    assert.equal(res.body.data.status, 'ACTIVE')
    assert.ok(res.body.data.endDate > todayIST())

    // Someone else's subscription and ended subscriptions can't be changed.
    const other = (await request(app).post('/api/auth/login').send({ email: 'o@example.com', password: 'kindness123' })).body.data.token
    assert.equal((await request(app).patch(`/api/customer/subscriptions/${sub.id}`).set(auth(other)).send({ action: 'resume' })).status, 404)
    await request(app).patch(`/api/admin/subscriptions/${sub.id}`).set(auth(admin)).send({ status: 'CANCELLED' })
    assert.equal((await patch({ action: 'pause' })).status, 400)

    const notes = (await request(app).get('/api/notifications').set(auth(customer))).body.data
    assert.ok(notes.some((n: any) => n.type === 'SUBSCRIPTION_UPDATED'))
  })

  test('meal plan price: part months count as months, and a dearer plan after paying is part paid', async () => {
    const tomorrow = addDays(todayIST(), 1)
    const book = (days: number) =>
      request(app)
        .post('/api/customer/subscriptions')
        .set(auth(customer))
        .send({ mealPlanId: planB, deliveryDay: weekdayOf(addDays(tomorrow, 1)), startDate: tomorrow, endDate: addDays(tomorrow, days) })
    // Calendar months keep their own count; 45 days is charged as two months, not one.
    assert.equal((await book(28)).body.data.price, 150000)
    assert.equal((await book(31)).body.data.price, 150000)
    assert.equal((await book(45)).body.data.price, 300000)
    assert.equal((await book(92)).body.data.price, 450000)
    assert.equal((await book(400)).status, 400) // more than 12 months

    const sub = (await book(30)).body.data
    await pool.query("UPDATE subscriptions SET status = 'ACTIVE', paid_amount = price, payment_status = 'SETTLED' WHERE id = $1", [sub.id])
    const res = await request(app).patch(`/api/customer/subscriptions/${sub.id}`).set(auth(customer)).send({ action: 'change', mealPlanId: planA })
    assert.equal(res.status, 200)
    assert.equal(res.body.data.settlement.totalAmount, 300000)
    assert.equal(res.body.data.settlement.status, 'PARTIAL')
  })

  test('coupon checks are slowed down after 20 tries', async () => {
    let last = 0
    for (let i = 0; i < 21; i++) {
      last = (await request(app).post('/api/customer/coupons/check').set(auth(customer)).send({ code: `NOPE${i}`, subtotal: 10000 })).status
    }
    assert.equal(last, 429)
  })
})
