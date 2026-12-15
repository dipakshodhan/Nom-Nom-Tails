// Add-ons the owner sets up per dish (extra chicken, extra vegetables): admin editing, the menu,
// cart lines per add-on choice, order and subscription prices, invoices, kitchen sheet and stock.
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
const { planUsage } = await import('../src/stock.js')
const { issueInvoice } = await import('../src/invoices.js')

const app = createApp()
const auth = (t: string) => ({ Authorization: `Bearer ${t}` })
let admin = ''
let customer = ''
let bowl = ''
let easybase = ''
let addressId = ''
const deliveryDate = addDays(todayIST(), 2)
const classics = { sizeId: 'up-to-20kg', style: 'GRAVY_RICE' }

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await migrate(() => {})
  await pool.query(`INSERT INTO users (name, email, password_hash, role) VALUES ('Owner', 'owner@example.com', $1, 'ADMIN')`, [
    await hashPassword('owner-password'),
  ])
  admin = (await request(app).post('/api/auth/login').send({ email: 'owner@example.com', password: 'owner-password' })).body.data.token
  customer = (await request(app).post('/api/auth/register').send({ name: 'Asha', email: 'asha@example.com', password: 'kindness123' })).body.data.token
  addressId = (
    await request(app).post('/api/me/addresses').set(auth(customer)).send({
      fullName: 'Asha', phone: '9999999999', line1: '1 Main Rd', city: 'Bengaluru', state: 'Karnataka', pin: '560092',
    })
  ).body.data.id
})

after(() => pool.end())

const extras = [
  {
    name: 'Extras',
    required: false,
    multiple: true,
    options: [
      { name: 'Extra chicken', price: 4000, grams: 50, ingredient: 'Boneless chicken cubes' },
      { name: 'Extra vegetables', price: 2000, grams: 40 },
      { name: 'Paused one', price: 100, isActive: false },
    ],
  },
  { name: 'Bowl size', required: true, multiple: false, options: [{ name: 'Regular', price: 0 }, { name: 'Large', price: 5000, grams: 100, ingredient: 'Cooked broken rice' }] },
]

describe('dish add-ons', () => {
  test('owner adds add-on groups to a dish; ids are made from the names and kept on later edits', async () => {
    const made = await request(app).post('/api/admin/products').set(auth(admin)).send({ name: 'Chicken Bowl', price: 18000, addons: extras })
    assert.equal(made.status, 201)
    bowl = made.body.data.id
    const groups = made.body.data.addons
    assert.deepEqual(groups.map((g: any) => g.id), ['extras', 'bowl-size'])
    assert.deepEqual(groups[0].options.map((o: any) => o.id), ['extra-chicken', 'extra-vegetables', 'paused-one'])

    // Renaming keeps the id, so carts and orders that point at it still work.
    const renamed = structuredClone(groups)
    renamed[0].options[0].name = 'Double chicken'
    renamed[0].options.push({ name: 'Extra chicken', price: 4500 })
    const edited = await request(app).patch(`/api/admin/products/${bowl}`).set(auth(admin)).send({ addons: renamed })
    assert.equal(edited.status, 200)
    assert.deepEqual(edited.body.data.addons[0].options.map((o: any) => o.id), ['extra-chicken', 'extra-vegetables', 'paused-one', 'extra-chicken-2'])
    // Back to the original set.
    renamed[0].options[0].name = 'Extra chicken'
    renamed[0].options.pop()
    await request(app).patch(`/api/admin/products/${bowl}`).set(auth(admin)).send({ addons: renamed })

    const bad = await request(app).patch(`/api/admin/products/${bowl}`).set(auth(admin)).send({ addons: [{ name: 'Empty', options: [] }] })
    assert.equal(bad.status, 400)
    // Other edits leave add-ons alone.
    const other = await request(app).patch(`/api/admin/products/${bowl}`).set(auth(admin)).send({ description: 'Fresh' })
    assert.equal(other.body.data.addons.length, 2)
  })

  test('the menu shows add-ons on sale, without kitchen ingredient names', async () => {
    const pub = (await request(app).get(`/api/products/${bowl}`)).body.data
    assert.deepEqual(pub.addons[0].options.map((o: any) => o.name), ['Extra chicken', 'Extra vegetables'])
    assert.equal(pub.addons[0].options[0].ingredient, undefined)
    assert.equal(pub.addons[1].required, true)
    assert.equal(pub.addons[1].multiple, false)
  })

  test('cart: required groups, one pick per single-choice group, and one line per add-on choice', async () => {
    const add = (body: any) => request(app).post('/api/me/cart/items').set(auth(customer)).send({ dishId: bowl, quantity: 1, ...body })
    assert.equal((await add({})).status, 400, 'bowl size is required')
    assert.equal((await add({ addons: ['regular', 'large'] })).status, 400, 'only one bowl size')
    assert.equal((await add({ addons: ['regular', 'paused-one'] })).status, 400, 'paused add-on')
    assert.equal((await add({ addons: ['regular', 'nope'] })).status, 400)

    assert.equal((await add({ addons: ['regular'] })).status, 200)
    const cart = (await add({ quantity: 2, addons: ['extra-chicken', 'large', 'extra-vegetables'] })).body.data
    assert.equal(cart.length, 2)
    const fancy = cart.find((l: any) => l.key === 'extra-chicken,extra-vegetables,large')
    assert.equal(fancy.quantity, 2)
    assert.deepEqual(fancy.addons.map((a: any) => [a.name, a.price]), [['Extra chicken', 4000], ['Extra vegetables', 2000], ['Large', 5000]])

    // Removing one line leaves the other.
    await request(app).delete(`/api/me/cart/items/${bowl}?key=regular`).set(auth(customer))
    const left = (await request(app).get('/api/me/cart').set(auth(customer))).body.data
    assert.equal(left.length, 1)
    // Signing in merges a guest line with the same add-ons into it.
    const synced = (
      await request(app)
        .put('/api/me/cart/sync')
        .set(auth(customer))
        .send({ items: [{ dishId: bowl, quantity: 1, addons: ['large', 'extra-vegetables', 'extra-chicken'] }] })
    ).body.data
    assert.equal(synced.length, 1)
    assert.equal(synced[0].quantity, 3)
    await request(app).delete('/api/me/cart').set(auth(customer))
  })

  test('order: add-ons are priced per portion, named on the line and on the invoice', async () => {
    const placed = await request(app)
      .post('/api/customer/orders')
      .set(auth(customer))
      .send({
        items: [
          { dishId: bowl, quantity: 2, addons: ['extra-chicken', 'large'] },
          { dishId: bowl, quantity: 1, addons: ['regular'] },
        ],
        deliveryDate,
        addressId,
      })
    assert.equal(placed.status, 201, JSON.stringify(placed.body))
    const o = placed.body.data
    assert.equal(o.settlement.totalAmount, 2 * (18000 + 4000 + 5000) + 18000)
    const fancy = o.items.find((i: any) => i.quantity === 2)
    assert.equal(fancy.dish.name, 'Chicken Bowl · Extra chicken · Large')
    assert.equal(fancy.dish.price, 27000)
    assert.deepEqual(fancy.addons.map((a: any) => a.id), ['extra-chicken', 'large'])
    assert.equal(o.items.find((i: any) => i.quantity === 1).dish.name, 'Chicken Bowl · Regular')

    // Later price changes don't touch the order.
    const groups = (await request(app).get('/api/admin/products').set(auth(admin))).body.data.find((p: any) => p.id === bowl).addons
    groups[0].options[0].price = 9900
    await request(app).patch(`/api/admin/products/${bowl}`).set(auth(admin)).send({ addons: groups })
    const mine = (await request(app).get('/api/customer/orders').set(auth(customer))).body.data[0]
    assert.equal(mine.items.find((i: any) => i.quantity === 2).dish.price, 27000)
    groups[0].options[0].price = 4000
    await request(app).patch(`/api/admin/products/${bowl}`).set(auth(admin)).send({ addons: groups })

    const inv = await issueInvoice(o.id, pool)
    assert.ok(inv!.data.lines.some((l: any) => l.name === 'Chicken Bowl · Extra chicken · Large' && l.rate === 27000))
  })

  test('sized dish: add-on priced per meal and per size, in the trial day and the subscription', async () => {
    const list = (await request(app).get('/api/admin/products').set(auth(admin))).body.data
    easybase = list.find((p: any) => p.name === 'EasyBase Daily Fresh Home-Made Dog Food (With Rice)').id
    const saved = await request(app)
      .patch(`/api/admin/products/${easybase}`)
      .set(auth(admin))
      .send({
        isActive: true,
        addons: [
          {
            name: 'Extras',
            options: [{ name: 'Extra chicken', price: 1000, grams: 20, ingredient: 'Boneless chicken cubes', sizes: { 'up-to-20kg': { price: 1500, grams: 35 } } }],
          },
        ],
      })
    assert.equal(saved.status, 200)

    const trial = await request(app)
      .post('/api/customer/orders')
      .set(auth(customer))
      .send({ items: [{ dishId: easybase, quantity: 1, portion: classics, addons: ['extra-chicken'] }], deliveryDate, addressId })
    assert.equal(trial.status, 201, JSON.stringify(trial.body))
    const line = trial.body.data.items[0]
    // Classics with rice ₹97 a meal + ₹15 extra chicken, 2 meals, plus ₹20 delivery.
    assert.equal(line.portion.dayPrice, 2 * (9700 + 1500))
    assert.equal(trial.body.data.settlement.totalAmount, 2 * (9700 + 1500) + 2000)
    assert.match(line.dish.name, /Gravy \+ rice · 2 × 566 g a day · Extra chicken$/)

    const sub = await request(app)
      .post('/api/customer/subscriptions/dish')
      .set(auth(customer))
      .send({ dishId: easybase, portion: { sizeId: 'up-to-10kg', style: 'GRAVY_RICE' }, addons: ['extra-chicken'], term: 'WEEK', startDate: deliveryDate })
    assert.equal(sub.status, 201, JSON.stringify(sub.body))
    // Minis: ₹58 + ₹10 (no size price set, so the base price) a meal, 2 meals, 7 days, 2% weekly discount on the food, + ₹20 delivery a day.
    const food = 2 * (5800 + 1000) * 7
    assert.equal(sub.body.data.price, food - Math.round(food * 0.02 / 100) * 100 + 14000)
    assert.equal(sub.body.data.price % 100, 0, 'whole rupees')
    assert.equal(sub.body.data.portion.addons[0].grams, 20)
    assert.match(sub.body.data.mealPlanName, /Extra chicken$/)
  })

  test('kitchen sheet lists add-ons and their extra grams; stock takes them off', async () => {
    // Pet food is paid in advance: Kitchen shows an order once it's paid.
    for (const o of (await request(app).get('/api/admin/orders?status=PENDING&limit=500').set(auth(admin))).body.data) {
      if (o.settlement.status !== 'SETTLED') await request(app).patch(`/api/admin/orders/${o.id}`).set(auth(admin)).send({ paidAmount: o.settlement.totalAmount })
    }
    await pool.query("UPDATE subscriptions SET status = 'ACTIVE' WHERE status = 'PENDING'") // paid and confirmed by the admin
    const k = (await request(app).get(`/api/admin/kitchen?date=${deliveryDate}`).set(auth(admin))).body.data
    const byName = (n: string, dish: string) => k.addons.find((a: any) => a.name === n && a.dish === dish)
    assert.deepEqual(
      [byName('Extra chicken', 'Chicken Bowl').count, byName('Extra chicken', 'Chicken Bowl').grams],
      [2, 100],
    )
    assert.equal(byName('Large', 'Chicken Bowl').grams, 200)
    // Trial (2 meals × 35 g) and the weekly plan's first day (2 meals × 20 g).
    const eb = byName('Extra chicken', 'EasyBase Daily Fresh Home-Made Dog Food (With Rice)')
    assert.equal(eb.count, 4)
    assert.equal(eb.grams, 110)
    assert.equal(k.addonIngredients.find((i: any) => i.name === 'Boneless chicken cubes').grams, 210)
    assert.equal(k.addonIngredients.find((i: any) => i.name === 'Cooked broken rice').grams, 200)
    const card = k.batches.find((b: any) => b.trial)
    assert.deepEqual(card.addons, [{ name: 'Extra chicken', ingredient: 'Boneless chicken cubes', perMeal: 35, total: 70 }])
    assert.ok(k.dishes.some((d: any) => d.name === 'Chicken Bowl · Extra chicken · Large' && d.quantity === 2))
    assert.ok(k.sized.some((r: any) => r.addons === 'Extra chicken'))

    await request(app)
      .post('/api/admin/stock/items')
      .set(auth(admin))
      .send({ name: 'Boneless chicken', unit: 'kg', recipeNames: ['Boneless chicken cubes'], openingStock: 10, openingDate: todayIST() })
    const plan = await planUsage(deliveryDate)
    const chicken = plan.lines.find((l) => l.name === 'Boneless chicken')!
    assert.ok(chicken.sources.includes('Boneless chicken cubes (add-ons)'))
    // Recipe grams (24% of the base meal) plus 210 g of add-ons.
    const recipe = (2 * 460 + 2 * 275) * 0.24
    assert.equal(chicken.qty, Math.round(((recipe + 210) / 1000) * 1000) / 1000)
  })
})
