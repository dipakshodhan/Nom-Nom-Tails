// EasyBase Veg Daily Fresh (migration 047): preloaded hidden from the veg master sheet, with rice only,
// 1 or 2 meals a day, prices and plans as on the sheet, kitchen weighs dry soya/moong and raw rice.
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
const { readSizing, ingredientGrams } = await import('../src/sizing.js')

const app = createApp()
const auth = (t: string) => ({ Authorization: `Bearer ${t}` })
let admin = ''
let customer = ''
let veg = ''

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

describe('EasyBase Veg Daily Fresh', () => {
  test('is preloaded hidden from the sheet: with rice, 7 sizes, 1 or 2 meals a day, 6 photos', async () => {
    const list = (await request(app).get('/api/admin/products').set(auth(admin))).body.data
    const p = list.find((x: any) => x.slug === 'easybase-veg')
    assert.ok(p)
    veg = p.id
    assert.equal(p.name, 'EasyBase Veg Daily Fresh Home-Made Dog Food (With Rice)')
    assert.equal(p.isActive, false)
    assert.deepEqual(p.sizing.offeredStyles, ['GRAVY_RICE'])
    assert.deepEqual(p.sizing.mealOptions, [1, 2])
    assert.equal(p.sizing.trial, true)
    assert.deepEqual(p.sizing.sizes.map((z: any) => z.options.GRAVY_RICE.mealPrice / 100), [58, 77, 96, 114, 130, 146, 161])
    assert.deepEqual(p.sizing.sizes.map((z: any) => z.options.GRAVY_RICE.grams), [275, 370, 460, 545, 625, 700, 775])
    assert.equal(p.price, 5800, 'menu from-price: Minis, 1 meal')
    assert.equal(p.images.length, 6)
    assert.equal(p.imageUrl, p.images[0].url)
    assert.deepEqual(p.allergens, ['dairy', 'soy', 'rice'])
    assert.match(p.description, /not a complete diet/)
    assert.match(p.description, /Not for growing puppies/)
    await request(app).patch(`/api/admin/products/${veg}`).set(auth(admin)).send({ isActive: true })
  })

  test('plans match the sheet for The Minis', async () => {
    const start = addDays(todayIST(), 3)
    const sub = (term: string, mealsPerDay: number) =>
      request(app)
        .post('/api/customer/subscriptions/dish')
        .set(auth(customer))
        .send({ dishId: veg, portion: { sizeId: 'up-to-10kg', style: 'GRAVY_RICE', mealsPerDay }, term, startDate: start })
    const prices: number[] = []
    for (const [term, meals] of [['WEEK', 1], ['MONTH', 1], ['WEEK', 2], ['MONTH', 2]] as const) {
      const r = await sub(term, meals)
      assert.equal(r.status, 201, JSON.stringify(r.body))
      prices.push(r.body.data.price / 100)
    }
    assert.deepEqual(prices, [538, 2253, 936, 3906])
  })

  test('kitchen weighs what the sheet says for 1 kg of finished meal', async () => {
    const { rows } = await pool.query(`SELECT sizing FROM products WHERE slug = 'easybase-veg'`)
    const s = readSizing(rows[0].sizing)!
    const lines = ingredientGrams(s, { style: 'GRAVY_RICE', baseGrams: 1000 }, 1)
    const g = (name: string) => Math.round(lines.find((l) => l.ingredient === name && !l.makes)!.grams * 10) / 10
    assert.equal(g('Soya chunks (dry)'), 64.5)
    assert.equal(g('Yellow moong dal (dry)'), 45.1)
    assert.equal(g('Paneer'), 100)
    assert.equal(g('Broken rice (raw)'), 69.5)
    const water = lines.find((l) => l.part === 'GRAVY' && l.water)!
    assert.equal(Math.round(water.grams), Math.round(0.45 * lines.filter((l) => l.part === 'GRAVY' && !l.water).reduce((n, l) => n + l.grams, 0)))
  })
})
