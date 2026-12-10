// Prices are always whole rupees: what the owner enters is rounded when saved, plan discounts and
// percentage coupons come off in whole rupees, and the migration rounds prices already saved.
// Run with TEST_DATABASE_URL=postgres://... npm test (the database is wiped first).
process.env.NODE_ENV = 'test'
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/nomnom_test'
process.env.UPLOAD_DIR = '/tmp/nomnom-test-uploads'
process.env.PUBLIC_URL = 'https://api.example.test'
process.env.CORS_ORIGINS = 'https://nomnomtails.in'

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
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
let addressId = ''
let easybase = ''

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
  easybase = (await pool.query("SELECT id FROM products WHERE sizing IS NOT NULL LIMIT 1")).rows[0].id
  await pool.query('UPDATE products SET is_active = true WHERE id = $1', [easybase])
})

after(() => pool.end())

describe('whole rupee prices', () => {
  test('EasyBase meal prices are whole rupees (Minis ₹58), and every plan total is whole rupees', async () => {
    const eb = (await request(app).get(`/api/products/${easybase}`)).body.data
    const minis = eb.sizing.sizes[0]
    assert.equal(minis.options.GRAVY_RICE.mealPrice, 5800)
    assert.equal(eb.price, 5800, 'from ₹58/day (one meal a day)')
    for (const z of eb.sizing.sizes) for (const o of Object.values<any>(z.options)) assert.equal(o.mealPrice % 100, 0)
    const sub = await request(app)
      .post('/api/customer/subscriptions/dish')
      .set(auth(customer))
      .send({ dishId: easybase, portion: { sizeId: minis.id, style: 'GRAVY_RICE' }, term: 'MONTH', startDate: addDays(todayIST(), 1) })
    assert.equal(sub.status, 201, JSON.stringify(sub.body))
    assert.equal(sub.body.data.price % 100, 0)
  })

  test('prices the owner types with paise are saved as whole rupees', async () => {
    const created = await request(app).post('/api/admin/products').set(auth(admin)).send({
      name: 'Paneer Bowl',
      price: 19938,
      addons: [{ name: 'Extras', options: [{ name: 'Extra paneer', price: 2549 }] }],
    })
    assert.equal(created.status, 201, JSON.stringify(created.body))
    assert.equal(created.body.data.price, 19900)
    assert.equal(created.body.data.addons[0].options[0].price, 2500)
    const meal = await request(app).put('/api/admin/community-meal').set(auth(admin)).send({ enabled: true, price: 1550 })
    assert.equal(meal.body.data.price, 1600)
  })

  test('a percentage coupon takes off whole rupees, and the order total is whole rupees', async () => {
    const bowl = (await pool.query("SELECT id FROM products WHERE name = 'Paneer Bowl'")).rows[0].id
    await request(app).post('/api/admin/coupons').set(auth(admin)).send({ code: 'SAVE7', kind: 'PERCENT', value: 7 })
    // 7% of ₹199 = ₹13.93 → ₹14
    const check = await request(app).post('/api/customer/coupons/check').set(auth(customer)).send({ code: 'SAVE7', subtotal: 19900 })
    assert.equal(check.body.data.discount, 1400)
    const flat = await request(app).post('/api/admin/coupons').set(auth(admin)).send({ code: 'TENOFF', kind: 'FLAT', value: 1049 })
    assert.equal(flat.body.data.value, 1000, 'a fixed amount is saved as whole rupees')
    const patched = await request(app).patch(`/api/admin/coupons/${flat.body.data.id}`).set(auth(admin)).send({ value: 1250 })
    assert.equal(patched.status, 200)
    assert.equal((await pool.query("SELECT value FROM coupons WHERE code = 'TENOFF'")).rows[0].value, 1300)
    const order = await request(app)
      .post('/api/customer/orders')
      .set(auth(customer))
      .send({ items: [{ dishId: bowl, quantity: 1 }], deliveryDate: addDays(todayIST(), 2), addressId, couponCode: 'SAVE7', communityMeals: 1 })
    assert.equal(order.status, 201, JSON.stringify(order.body))
    assert.equal(order.body.data.settlement.totalAmount, 19900 - 1400 + 1600)
  })

  test('the migration rounds prices saved before it, and leaves orders alone', async () => {
    const bowl = (await pool.query("SELECT id FROM products WHERE name = 'Paneer Bowl'")).rows[0].id
    await pool.query(
      `UPDATE products SET price = 19938, addons = '[{"id":"extras","name":"Extras","required":false,"multiple":true,"options":[{"id":"x","name":"X","price":2549,"grams":null,"ingredient":null,"isActive":true}]}]' WHERE id = $1`,
      [bowl],
    )
    await pool.query(`UPDATE products SET sizing = jsonb_set(sizing, '{sizes,0,options,GRAVY_RICE,mealPrice}', '5326') WHERE id = $1`, [easybase])
    await pool.query(`UPDATE settings SET value = '{"enabled": true, "price": 1449}' WHERE key = 'community_meal'`)
    await pool.query(`UPDATE order_items SET price = 19938`)
    await pool.query(await readFile(new URL('../migrations/015_whole_rupee_prices.sql', import.meta.url), 'utf8'))
    const p = (await pool.query('SELECT price, addons FROM products WHERE id = $1', [bowl])).rows[0]
    assert.equal(p.price, 19900)
    assert.equal(p.addons[0].options[0].price, 2500)
    const eb = (await pool.query('SELECT price, sizing FROM products WHERE id = $1', [easybase])).rows[0]
    assert.equal(eb.sizing.sizes[0].options.GRAVY_RICE.mealPrice, 5300)
    assert.equal(eb.price, 10600)
    assert.equal((await pool.query("SELECT value FROM settings WHERE key = 'community_meal'")).rows[0].value.price, 1400)
    assert.equal((await pool.query('SELECT price FROM order_items LIMIT 1')).rows[0].price, 19938, 'orders keep their amounts')
  })
})
