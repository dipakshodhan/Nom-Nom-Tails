// Tests scripts/import-legacy.ts against a small copy of the old database (test/fixtures/legacy.sql).
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import pg from 'pg'

const admin = process.env.TEST_ADMIN_URL ?? 'postgres://postgres:postgres@localhost:5432/postgres'
const base = admin.replace(/\/[^/]*$/, '')

async function freshDb(name: string) {
  const c = new pg.Client({ connectionString: admin })
  await c.connect()
  await c.query(`DROP DATABASE IF EXISTS ${name}`)
  await c.query(`CREATE DATABASE ${name}`)
  await c.end()
  return `${base}/${name}`
}

test('imports the old database and old passwords still work', async () => {
  const legacyUrl = await freshDb('nnt_legacy_fixture')
  const targetUrl = await freshDb('nnt_import_target')
  const l = new pg.Client({ connectionString: legacyUrl })
  await l.connect()
  await l.query(readFileSync(new URL('./fixtures/legacy.sql', import.meta.url), 'utf8'))
  await l.end()

  const env = { ...process.env, NODE_ENV: 'test', DATABASE_URL: targetUrl, LEGACY_DATABASE_URL: legacyUrl }
  const out = execFileSync('npx', ['tsx', 'scripts/import-legacy.ts'], { env, encoding: 'utf8' })
  assert.match(out, /orders: 2/)
  assert.match(out, /chef@example.com was CHEF/)
  // Running again copies nothing new
  const again = execFileSync('npx', ['tsx', 'scripts/import-legacy.ts'], { env, encoding: 'utf8' })
  assert.doesNotMatch(again, /orders: \d/)

  const t = new pg.Client({ connectionString: targetUrl })
  await t.connect()
  const q = async (sql: string) => (await t.query(sql)).rows
  assert.equal((await q('SELECT COUNT(*)::int n FROM users'))[0].n, 3)
  assert.equal((await q(`SELECT role FROM users WHERE email = 'boss@example.com'`))[0].role, 'ADMIN')
  assert.equal((await q(`SELECT email FROM users WHERE id = 'cuidcust1'`))[0].email, 'priya@example.com')
  // Migration 008 adds EasyBase (the only sized dish); the import brings the other two.
  assert.equal((await q('SELECT COUNT(*)::int n FROM products WHERE sizing IS NULL'))[0].n, 2)
  assert.equal((await q(`SELECT image_url FROM products WHERE id = 'dish1'`))[0].image_url, '/storage/dog-dash/products/dish1/a.avif')
  const o1 = (await q(`SELECT * FROM orders WHERE id = 'ord1'`))[0]
  assert.equal(o1.total_amount, 26900)
  assert.equal(o1.payment_status, 'SETTLED')
  assert.equal(o1.payment_method, 'UPI')
  assert.equal(o1.address.city, 'Bengaluru')
  const o2 = (await q(`SELECT status, delivery_date::text d FROM orders WHERE id = 'ord2'`))[0]
  assert.equal(o2.status, 'PENDING')
  assert.equal(o2.d, '2026-11-09') // stored as IST midnight
  assert.equal((await q(`SELECT COUNT(*)::int n FROM order_items`))[0].n, 3)
  assert.equal((await q(`SELECT display_name FROM current_locations`))[0].display_name, 'Sahakar Nagar')
  assert.equal((await q(`SELECT COUNT(*)::int n FROM addresses`))[0].n, 1)
  assert.equal((await q(`SELECT start_date FROM subscriptions`))[0].start_date.toISOString().slice(0, 10), '2026-11-01')
  await t.end()

  // An imported customer signs in with their old password through the API
  process.env.DATABASE_URL = targetUrl
  process.env.NODE_ENV = 'test'
  const { createApp } = await import('../src/app.js')
  const { pool } = await import('../src/db.js')
  const request = (await import('supertest')).default
  const res = await request(createApp()).post('/api/auth/login').send({ email: 'priya@example.com', password: 'oldpass123' })
  assert.equal(res.status, 200)
  const orders = await request(createApp()).get('/api/customer/orders').set('Authorization', `Bearer ${res.body.data.token}`)
  assert.equal(orders.body.data.length, 2)
  const cart = await request(createApp()).get('/api/me/cart').set('Authorization', `Bearer ${res.body.data.token}`)
  assert.equal(cart.body.data[0].dish.id, 'dish1')
  await pool.end()
})
