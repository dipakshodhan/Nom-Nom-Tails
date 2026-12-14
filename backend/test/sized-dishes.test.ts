// Dishes priced by the dog's weight (EasyBase): sizes, the one-time trial day, weekly/monthly
// daily subscriptions and the kitchen sheet's ingredient totals.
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

const app = createApp()
const auth = (t: string) => ({ Authorization: `Bearer ${t}` })
let admin = ''
let customer = ''
let easybase = ''
let addressId = ''
const classicsRice = { sizeId: 'up-to-20kg', style: 'GRAVY_RICE' }

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await migrate(() => {})
  await pool.query(`INSERT INTO users (name, email, password_hash, role) VALUES ('Owner', 'owner@example.com', $1, 'ADMIN')`, [
    await hashPassword('owner-password'),
  ])
  admin = (await request(app).post('/api/auth/login').send({ email: 'owner@example.com', password: 'owner-password' })).body.data.token
  customer = (await request(app).post('/api/auth/register').send({ name: 'Asha', email: 'asha@example.com', password: 'kindness123' })).body.data
    .token
})

after(() => pool.end())

describe('EasyBase: dish priced by dog weight', () => {
  test('is preloaded hidden from the sheet, with 7 sizes, sold with rice only, and the recipe for admins only', async () => {
    const list = (await request(app).get('/api/admin/products').set(auth(admin))).body.data
    const eb = list.find((p: any) => p.name === 'EasyBase Daily Fresh Home-Made Dog Food (With Rice)')
    assert.ok(eb)
    easybase = eb.id
    assert.equal(eb.isActive, false)
    assert.equal(eb.sizing.sizes.length, 7)
    assert.equal(eb.sizing.deliveryFeePerDay, 2000, '₹20 delivery a day')
    assert.deepEqual(eb.sizing.mealOptions, [1, 2], 'one or two meals a day')
    assert.equal(eb.sizing.recipe.length, 8)
    assert.equal(eb.sizing.riceCookedYield, 3.2)
    assert.equal(eb.sizing.riceWaterMlPerKg, 2300, 'rice to water 1:2.3')
    assert.equal(eb.sizing.waterMlPerKg, 450, 'water for the gravy: 450 ml per kg of raw mix (more gravy, migrations 034-035)')
    assert.deepEqual(eb.sizing.sizes.map((z: any) => Math.round(z.options.GRAVY_RICE.grams)), [338, 455, 566, 670, 769, 861, 953], 'bowl with rice: more gravy, same food')
    assert.ok(eb.sizing.recipe.some((r: any) => r.ingredient === 'Organic turmeric' && r.percent === 0.2))
    assert.equal(eb.images.length, 5, 'five photos from the listing sheet')
    assert.equal(eb.imageUrl, eb.images[0].url)
    assert.equal(eb.nutrition.kcalPer100g, 73, 'same calories per meal spread over more gravy')
    // Sold only with rice: menu price is the cheapest day, Minis with rice, 1 meal of ₹58 (chicken ₹320/kg, migration 033). Gravy-only prices stay saved.
    assert.deepEqual(eb.sizing.offeredStyles, ['GRAVY_RICE'])
    assert.equal(eb.sizing.sizes[0].options.GRAVY.mealPrice, 5900, 'meal prices are whole rupees (₹54 + chicken rise → ₹59)')
    assert.equal(eb.price, 5800)

    assert.equal((await request(app).get(`/api/products/${easybase}`)).status, 404)
    const on = await request(app).patch(`/api/admin/products/${easybase}`).set(auth(admin)).send({ isActive: true })
    assert.equal(on.status, 200)
    const pub = (await request(app).get(`/api/products/${easybase}`)).body.data
    assert.equal(pub.sizing.sizes[2].name, 'The Classics')
    assert.equal(pub.sizing.recipe, undefined, 'recipe ratios stay private')
    assert.deepEqual(pub.sizing.styles.map((s: any) => s.id), ['GRAVY_RICE'])
    assert.equal(pub.sizing.sizes[0].options.GRAVY, undefined, 'gravy-only prices are not shown')
    assert.equal(pub.sizing.offeredStyles, undefined)
    assert.deepEqual(pub.sizing.terms.map((t: any) => [t.id, t.days, t.discountPct]), [['WEEK', 7, 2], ['MONTH', 30, 5]])
  })

  test('gravy only is refused while switched off, and the owner can switch it back on', async () => {
    const off = await request(app)
      .post('/api/me/cart/items')
      .set(auth(customer))
      .send({ dishId: easybase, quantity: 1, portion: { sizeId: 'up-to-10kg', style: 'GRAVY' } })
    assert.equal(off.status, 400)
    const eb = (await request(app).get('/api/admin/products').set(auth(admin))).body.data.find((p: any) => p.id === easybase)
    const none = await request(app)
      .patch(`/api/admin/products/${easybase}`)
      .set(auth(admin))
      .send({ sizing: { ...eb.sizing, offeredStyles: [] } })
    assert.equal(none.status, 400, 'at least one style must be offered')
    const both = await request(app)
      .patch(`/api/admin/products/${easybase}`)
      .set(auth(admin))
      .send({ sizing: { ...eb.sizing, offeredStyles: ['GRAVY_RICE', 'GRAVY'] } })
    assert.equal(both.status, 200)
    assert.equal(both.body.data.price, 5800, 'from price follows the styles on offer')
    assert.equal(
      (await request(app).patch(`/api/admin/products/${easybase}`).set(auth(admin)).send({ sizing: { ...eb.sizing, offeredStyles: ['GRAVY'] } })).body.data.price,
      5900,
    )
    await request(app).patch(`/api/admin/products/${easybase}`).set(auth(admin)).send({ sizing: { ...eb.sizing, offeredStyles: ['GRAVY_RICE', 'GRAVY'] } })
    const pub = (await request(app).get(`/api/products/${easybase}`)).body.data
    assert.deepEqual(pub.sizing.styles.map((s: any) => s.id), ['GRAVY_RICE', 'GRAVY'])
  })

  test('admin validation: sizes need a price, and duplicate weights are refused', async () => {
    const bad = await request(app)
      .patch(`/api/admin/products/${easybase}`)
      .set(auth(admin))
      .send({ sizing: { sizes: [{ name: 'Tiny', maxWeightKg: 5, baseGrams: 100, options: {} }] } })
    assert.equal(bad.status, 400)
    const dup = await request(app)
      .patch(`/api/admin/products/${easybase}`)
      .set(auth(admin))
      .send({
        sizing: {
          sizes: [
            { name: 'A', maxWeightKg: 5, baseGrams: 100, options: { GRAVY: { grams: 110, mealPrice: 2000 } } },
            { name: 'B', maxWeightKg: 5, baseGrams: 120, options: { GRAVY: { grams: 130, mealPrice: 2500 } } },
          ],
        },
      })
    assert.equal(dup.status, 400)
  })

  test('cart keeps the chosen size as one trial day', async () => {
    const noSize = await request(app).post('/api/me/cart/items').set(auth(customer)).send({ dishId: easybase, quantity: 1 })
    assert.equal(noSize.status, 400)
    const cart = await request(app)
      .post('/api/me/cart/items')
      .set(auth(customer))
      .send({ dishId: easybase, quantity: 3, portion: classicsRice })
    assert.equal(cart.status, 200)
    assert.equal(cart.body.data[0].quantity, 1)
    assert.equal(cart.body.data[0].portion.sizeName, 'The Classics')
    assert.equal(cart.body.data[0].portion.dayPrice, 2 * 9700)
    await request(app).delete('/api/me/cart').set(auth(customer))
  })

  test('trial day: priced by size plus ₹20 delivery, only once', async () => {
    addressId = (
      await request(app).post('/api/me/addresses').set(auth(customer)).send({
        fullName: 'Asha',
        phone: '9999999999',
        line1: '1 Main Rd',
        city: 'Bengaluru',
        state: 'Karnataka',
        pin: '560092',
      })
    ).body.data.id
    const order = (body: any) => request(app).post('/api/customer/orders').set(auth(customer)).send(body)
    const deliveryDate = addDays(todayIST(), 2)

    assert.equal((await order({ items: [{ dishId: easybase, quantity: 1 }], deliveryDate, addressId })).status, 400, 'size is required')
    assert.equal((await order({ items: [{ dishId: easybase, quantity: 2, portion: classicsRice }], deliveryDate, addressId })).status, 400)

    const placed = await order({ items: [{ dishId: easybase, quantity: 1, portion: classicsRice }], deliveryDate, addressId })
    assert.equal(placed.status, 201)
    const o = placed.body.data
    assert.equal(o.deliveryFee, 2000)
    assert.equal(o.settlement.totalAmount, 2 * 9700 + 2000)
    assert.match(o.items[0].dish.name, /Trial day · The Classics \(up to 20 kg\) · Gravy \+ rice · 2 × 566 g/)
    assert.equal(o.items[0].portion.trial, true)

    const again = await order({ items: [{ dishId: easybase, quantity: 1, portion: { sizeId: 'up-to-10kg', style: 'GRAVY' } }], deliveryDate, addressId })
    assert.equal(again.status, 409)
    assert.equal(again.body.error.code, 'TRIAL_USED')
    assert.deepEqual((await request(app).get('/api/customer/trials').set(auth(customer))).body.data.usedProductIds, [easybase])

    // A cancelled trial frees it up again.
    await request(app).patch(`/api/admin/orders/${o.id}`).set(auth(admin)).send({ status: 'CANCELLED' })
    assert.deepEqual((await request(app).get('/api/customer/trials').set(auth(customer))).body.data.usedProductIds, [])
    assert.equal((await order({ items: [{ dishId: easybase, quantity: 1, portion: classicsRice }], deliveryDate, addressId })).status, 201)
  })

  test('monthly subscription: 30 daily deliveries, 5% off the food, delivery per day', async () => {
    const start = addDays(todayIST(), 3)
    const res = await request(app)
      .post('/api/customer/subscriptions/dish')
      .set(auth(customer))
      .send({ dishId: easybase, portion: classicsRice, term: 'MONTH', startDate: start })
    assert.equal(res.status, 201)
    const s = res.body.data
    assert.equal(s.status, 'PENDING') // waits for payment
    await pool.query("UPDATE subscriptions SET status = 'ACTIVE' WHERE status = 'PENDING'") // paid and confirmed by the admin
    assert.equal(s.deliveryDay, 'DAILY')
    assert.equal(s.term, 'MONTH')
    assert.equal(s.endDate, addDays(start, 29))
    // 30 × 2 × ₹97 = ₹5,820, −5% (₹291) = ₹5,529, + 30 × ₹20 = ₹6,129
    assert.equal(s.price, 612900)
    assert.equal(s.mealPlanName, 'EasyBase Daily Fresh Home-Made Dog Food (With Rice) · The Classics · Gravy + rice')

    const weekly = await request(app)
      .post('/api/customer/subscriptions/dish')
      .set(auth(customer))
      .send({ dishId: easybase, portion: { sizeId: 'up-to-10kg', style: 'GRAVY' }, term: 'WEEK', startDate: start })
    // 7 × 2 × ₹59 = ₹826, −2% (₹16.52 → ₹17) = ₹809, + 7 × ₹20 = ₹949
    assert.equal(weekly.body.data.price, 94900)

    // Skipping a day adds a day at the end, not a week; changing plan is refused.
    const skip = await request(app).patch(`/api/customer/subscriptions/${s.id}`).set(auth(customer)).send({ action: 'skip', date: addDays(start, 1) })
    assert.equal(skip.status, 200)
    assert.equal(skip.body.data.endDate, addDays(start, 30))
    const change = await request(app).patch(`/api/customer/subscriptions/${s.id}`).set(auth(customer)).send({ action: 'change', deliveryDay: 'MONDAY' })
    assert.equal(change.status, 400)
  })

  test('quarterly plan: off until the owner switches it on, then 84 days at its own discount', async () => {
    const start = addDays(todayIST(), 3)
    const eb = (await request(app).get('/api/admin/products').set(auth(admin))).body.data.find((p: any) => p.id === easybase)
    assert.equal(eb.sizing.quarterlyDiscountPct, 12)
    assert.deepEqual(eb.sizing.offeredTerms, ['WEEK', 'MONTH'])
    const quarter = () =>
      request(app).post('/api/customer/subscriptions/dish').set(auth(customer)).send({ dishId: easybase, portion: classicsRice, term: 'QUARTER', startDate: start })
    assert.equal((await quarter()).status, 400, 'quarterly is switched off')

    // Owner sells monthly and quarterly only, with a 10% weekly discount saved for later.
    const on = await request(app)
      .patch(`/api/admin/products/${easybase}`)
      .set(auth(admin))
      .send({ sizing: { ...eb.sizing, weeklyDiscountPct: 10, offeredTerms: ['MONTH', 'QUARTER'] } })
    assert.equal(on.status, 200)
    const pub = (await request(app).get(`/api/products/${easybase}`)).body.data
    assert.deepEqual(pub.sizing.terms.map((t: any) => [t.id, t.days, t.discountPct]), [['MONTH', 30, 5], ['QUARTER', 84, 12]])
    assert.equal(pub.sizing.offeredTerms, undefined)
    const weekly = await request(app)
      .post('/api/customer/subscriptions/dish')
      .set(auth(customer))
      .send({ dishId: easybase, portion: classicsRice, term: 'WEEK', startDate: start })
    assert.equal(weekly.status, 400, 'weekly is switched off')

    const q = await quarter()
    assert.equal(q.status, 201, JSON.stringify(q.body))
    assert.equal(q.body.data.term, 'QUARTER')
    assert.equal(q.body.data.endDate, addDays(start, 83))
    // 84 × 2 × ₹97 = ₹16,296, −12% (₹1,955.52 → ₹1,956) = ₹14,340, + 84 × ₹20 = ₹16,020
    assert.equal(q.body.data.price, 1602000)

    // Back to weekly and monthly, and the quarterly plan goes so the kitchen counts stay as before.
    await request(app).patch(`/api/admin/products/${easybase}`).set(auth(admin)).send({ sizing: eb.sizing })
    await pool.query('DELETE FROM subscriptions WHERE id = $1', [q.body.data.id])
  })

  test('kitchen sheet adds up meals per size and raw ingredients', async () => {
    await pool.query("UPDATE subscriptions SET status = 'ACTIVE' WHERE status = 'PENDING'") // paid and confirmed by the admin
    const start = addDays(todayIST(), 3)
    const k = (await request(app).get(`/api/admin/kitchen?date=${start}`).set(auth(admin))).body.data
    assert.equal(k.totals.subscriptionDeliveries, 2)
    const classics = k.sized.find((r: any) => r.size.startsWith('The Classics'))
    assert.equal(classics.meals, 2)
    assert.equal(classics.mealGrams, 566)
    // Chicken cubes: 24% of the base. Classics 460 g × 2 meals + Minis 275 g × 2 meals.
    const chicken = k.ingredients.find((i: any) => i.name === 'Boneless chicken cubes')
    assert.equal(chicken.grams, Math.round(0.24 * (460 * 2 + 275 * 2)))
    // Rice only for the gravy + rice size.
    assert.equal(k.ingredients.find((i: any) => i.name === 'Cooked broken rice').grams, Math.round(0.35 * 460 * 2))
    assert.ok(k.packing.some((p: any) => /The Classics · Gravy \+ rice · 2 × 566 g/.test(p.items[0])))
    // A recipe card per bag: The Classics with rice, 2 meals, chicken 24% of 460 g per meal.
    const card = k.batches.find((b: any) => b.size.startsWith('The Classics'))
    assert.equal(card.customer, 'Asha')
    assert.equal(card.meals, 2)
    const cubes = card.ingredients.find((i: any) => i.name === 'Boneless chicken cubes')
    assert.equal(cubes.perMeal, 110.4)
    assert.equal(cubes.total, 221)
    const minis = k.batches.find((b: any) => b.size.startsWith('The Minis'))
    assert.ok(!minis.ingredients.some((i: any) => i.name === 'Cooked broken rice'), 'gravy only has no rice')

    // Water for the gravy: 450 ml per kg of raw gravy mix (65.2% of the base), rice not counted.
    const water = card.ingredients.find((i: any) => i.name === 'Water')
    assert.equal(water.unit, 'ml')
    assert.equal(water.part, 'GRAVY')
    assert.equal(water.total, Math.round(0.652 * 460 * 2 * 0.45))
    assert.equal(water.perMeal, Math.round(0.652 * 460 * 0.45 * 10) / 10)
    // Gravy and rice are separate recipes: gravy (with water) first, then rice.
    assert.deepEqual(card.parts.map((g: any) => g.label), ['Gravy', 'Rice'])
    assert.ok(card.parts[0].lines.some((l: any) => l.name === 'Water'))
    // Rice: raw rice (cooked ÷ 3.2 yield) + water at rice to water 1:2.3, making the cooked weight.
    assert.deepEqual(card.parts[1].lines.map((l: any) => l.name), ['Broken rice (raw)', 'Water', 'Cooked broken rice'])
    const [rawRice, riceWater, cooked] = card.parts[1].lines
    assert.equal(rawRice.total, Math.round((0.35 * 460 * 2) / 3.2))
    assert.equal(riceWater.unit, 'ml')
    assert.equal(riceWater.total, Math.round(((0.35 * 460 * 2) / 3.2) * 2.3))
    assert.equal(cooked.makes, true)
    assert.deepEqual(minis.parts.map((g: any) => g.label), ['Gravy'])
    assert.equal(k.ingredients.find((i: any) => i.name === 'Water').grams, Math.round(0.652 * (460 * 2 + 275 * 2) * 0.45))
    assert.deepEqual(k.ingredientParts.map((g: any) => g.label), ['Gravy', 'Rice'])
    // The PDF still renders with the split recipes.
    const pdf = await request(app).get(`/api/admin/kitchen.pdf?date=${start}`).set(auth(admin)).buffer(true)
    assert.equal(pdf.status, 200)

    // Skipped day: nothing for that subscription.
    const skipped = (await request(app).get(`/api/admin/kitchen?date=${addDays(start, 1)}`).set(auth(admin))).body.data
    assert.equal(skipped.totals.subscriptionDeliveries, 1)

    const cal = (await request(app).get(`/api/admin/subscription-calendar?from=${start}&days=3`).set(auth(admin))).body.data
    assert.equal(cal.calendar[0].deliveries.length, 2)
    assert.equal(cal.calendar[1].skipped.length, 1)
  })

  test('after subscribing, no trial; dish with subscriptions is hidden, not deleted', async () => {
    const other = (await request(app).post('/api/auth/register').send({ name: 'B', email: 'b@example.com', password: 'kindness123' })).body.data.token
    const noAddr = await request(app)
      .post('/api/customer/subscriptions/dish')
      .set(auth(other))
      .send({ dishId: easybase, portion: classicsRice, term: 'WEEK', startDate: addDays(todayIST(), 2) })
    assert.equal(noAddr.status, 400)
    assert.equal(noAddr.body.error.code, 'NO_ADDRESS')

    assert.equal((await request(app).delete(`/api/admin/products/${easybase}`).set(auth(admin))).status, 204)
    const still = (await request(app).get('/api/admin/products').set(auth(admin))).body.data.find((p: any) => p.id === easybase)
    assert.equal(still.isActive, false)
  })
})

describe('one meal a day, ₹20 delivery and the midnight cut-off', () => {
  test('orders start tomorrow; 1 meal a day for the trial and plans; delivery folded into the invoice line', async () => {
    const { issueInvoice } = await import('../src/invoices.js')
    await request(app).patch(`/api/admin/products/${easybase}`).set(auth(admin)).send({ isActive: true })
    const c = (await request(app).post('/api/auth/register').send({ name: 'Mini', email: 'mini@example.com', password: 'kindness123' })).body.data.token
    const addr = (
      await request(app)
        .post('/api/me/addresses')
        .set(auth(c))
        .send({ fullName: 'Mini', phone: '9999999998', line1: '2 Main Rd', city: 'Bengaluru', state: 'Karnataka', pin: '560092' })
    ).body.data.id
    const oneMeal = { ...classicsRice, mealsPerDay: 1 }
    const order = (deliveryDate: string, portion: any = oneMeal) =>
      request(app).post('/api/customer/orders').set(auth(c)).send({ items: [{ dishId: easybase, quantity: 1, portion }], deliveryDate, addressId: addr })

    // Orders placed before 12 am are delivered from the next day: today is too late.
    const today = await order(todayIST())
    assert.equal(today.status, 400)
    assert.match(today.body.error.message, /from tomorrow/)
    assert.equal((await order(addDays(todayIST(), 1), { ...classicsRice, mealsPerDay: 3 })).status, 400, '3 meals is not offered')

    const placed = await order(addDays(todayIST(), 1))
    assert.equal(placed.status, 201, JSON.stringify(placed.body))
    const o = placed.body.data
    assert.equal(o.items[0].portion.mealsPerDay, 1)
    assert.equal(o.items[0].portion.dayPrice, 9700)
    assert.equal(o.settlement.totalAmount, 9700 + 2000)
    assert.match(o.items[0].dish.name, /Gravy \+ rice · 1 × 566 g a day/)

    // The invoice shows the trial day with delivery included, no separate delivery line.
    const inv = await issueInvoice(o.id, pool)
    assert.ok(!inv!.data.lines.some((l: any) => l.name === 'Delivery'))
    assert.equal(inv!.data.lines[0].amount, 11700)

    // Weekly, 1 meal: 7 × ₹97 = ₹679, −2% (₹13.58 → ₹14) = ₹665, + 7 × ₹20 = ₹805.
    const start = addDays(todayIST(), 1)
    const sub = await request(app).post('/api/customer/subscriptions/dish').set(auth(c)).send({ dishId: easybase, portion: oneMeal, term: 'WEEK', startDate: start })
    assert.equal(sub.status, 201, JSON.stringify(sub.body))
    assert.equal(sub.body.data.price, 80500)
    assert.equal(sub.body.data.portion.mealsPerDay, 1)
    const today2 = await request(app).post('/api/customer/subscriptions/dish').set(auth(c)).send({ dishId: easybase, portion: oneMeal, term: 'WEEK', startDate: todayIST() })
    assert.equal(today2.status, 400)

    await pool.query("UPDATE subscriptions SET status = 'ACTIVE' WHERE id = $1", [sub.body.data.id]) // paid and confirmed by the admin
    // Skip and pause cut-off is midnight: tomorrow can still be skipped today, today cannot.
    const patch = (body: any) => request(app).patch(`/api/customer/subscriptions/${sub.body.data.id}`).set(auth(c)).send(body)
    assert.equal((await patch({ action: 'skip', date: todayIST() })).status, 400)
    const skip = await patch({ action: 'skip', date: start })
    assert.equal(skip.status, 200)
    const pause = await patch({ action: 'pause' })
    assert.equal(pause.status, 200)
    assert.equal(pause.body.data.pausedFrom ?? start, start)

    // Public menu offers 1 or 2 meals.
    const pub = (await request(app).get(`/api/products/${easybase}`)).body.data
    assert.deepEqual(pub.sizing.mealOptions, [1, 2])
  })
})
