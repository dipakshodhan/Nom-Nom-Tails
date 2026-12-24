// Super admin: Dipak's owner account alone controls logins and access. Other owners keep everything else.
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

const app = createApp()
const auth = (t: string) => ({ Authorization: `Bearer ${t}` })
const login = async (email: string, password: string) => request(app).post('/api/auth/login').send({ email, password })
const t: Record<string, string> = {}
const id: Record<string, string> = {}

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await migrate(() => {})
  // Accounts exist before the super admin migration runs, as on the live database: run it again after adding them.
  await pool.query("DELETE FROM schema_migrations WHERE name = '011_super_admin.sql'")
  const hash = await hashPassword('owner-password')
  for (const [name, email] of [['Dipak Shodhan', 'NomNomTails@gmail.com'], ['Super Admin', 'superadmin@dogdash.com']]) {
    await pool.query(`INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, 'ADMIN') `, [name, email, hash])
  }
  await migrate(() => {})
  await pool.query(`INSERT INTO users (name, email, password_hash, role) VALUES ('Other Owner', 'other@example.com', $1, 'ADMIN')`, [hash])
  t.dipak = (await login('nomnomtails@gmail.com', 'owner-password')).body.data.token
  t.other = (await login('other@example.com', 'owner-password')).body.data.token
  const c = await request(app).post('/api/auth/register').send({ name: 'Asha Rao', email: 'asha@example.com', password: 'kindness123' })
  t.customer = c.body.data.token
  id.customer = c.body.data.user.id
})

after(() => pool.end())

describe('super admin', () => {
  test('the migration removes the old superadmin@dogdash.com owner', async () => {
    assert.equal((await pool.query("SELECT 1 FROM users WHERE lower(email) = 'superadmin@dogdash.com'")).rowCount, 0)
    assert.equal((await login('superadmin@dogdash.com', 'owner-password')).status, 401)
  })

  test('the migration makes nomnomtails@gmail.com the one super admin', async () => {
    const rows = (await pool.query('SELECT lower(email) AS email FROM users WHERE is_super_admin')).rows
    assert.deepEqual(rows.map((r) => r.email), ['nomnomtails@gmail.com'])
    const me = (await request(app).get('/api/admin/me').set(auth(t.dipak))).body.data
    assert.equal(me.isSuperAdmin, true)
    assert.ok(me.access.includes('super'))
    const other = (await request(app).get('/api/admin/me').set(auth(t.other))).body.data
    assert.equal(other.isSuperAdmin, false)
    assert.ok(!other.access.includes('super'))
    id.dipak = me.id
    id.other = other.id
    await assert.rejects(pool.query('UPDATE users SET is_super_admin = TRUE WHERE id = $1', [id.other]))
  })

  test('other owners keep the rest of the admin app but cannot manage logins', async () => {
    assert.equal((await request(app).get('/api/admin/orders').set(auth(t.other))).status, 200)
    assert.equal((await request(app).get('/api/admin/stats').set(auth(t.other))).status, 200)
    const tries = [
      request(app).get('/api/admin/staff').set(auth(t.other)),
      request(app).post('/api/admin/staff').set(auth(t.other)).send({ name: 'X', email: 'x@example.com', password: 'staff-pass-1', access: ['kitchen'] }),
      request(app).patch(`/api/admin/staff/${id.dipak}`).set(auth(t.other)).send({ isActive: false }),
      request(app).delete(`/api/admin/staff/${id.dipak}`).set(auth(t.other)),
      request(app).patch(`/api/admin/users/${id.customer}`).set(auth(t.other)).send({ role: 'ADMIN' }),
      request(app).patch(`/api/admin/users/${id.dipak}`).set(auth(t.other)).send({ role: 'CUSTOMER' }),
      request(app).patch(`/api/admin/users/${id.dipak}`).set(auth(t.other)).send({ isActive: false }),
      request(app).post('/api/admin/users').set(auth(t.other)).send({ name: 'Y', email: 'y@example.com', password: 'owner-pass-1', role: 'ADMIN' }),
    ]
    for (const res of await Promise.all(tries)) {
      assert.equal(res.status, 403, JSON.stringify(res.body))
      assert.match(res.body.error.message, /super admin/)
    }
    // Everyday customer edits still work for other owners.
    assert.equal((await request(app).patch(`/api/admin/users/${id.customer}`).set(auth(t.other)).send({ isLoyalty: true, isActive: false })).status, 200)
    assert.equal((await request(app).post('/api/admin/users').set(auth(t.other)).send({ name: 'Phone', email: 'phone@example.com', password: 'customer-1' })).status, 201)
  })

  test('the super admin adds owners and staff and changes their access', async () => {
    const owner = await request(app).post('/api/admin/staff').set(auth(t.dipak)).send({ name: 'Partner', email: 'partner@example.com', password: 'partner-pass', kind: 'OWNER' })
    assert.equal(owner.status, 201, JSON.stringify(owner.body))
    assert.equal(owner.body.data.role, 'ADMIN')
    const noSections = await request(app).post('/api/admin/staff').set(auth(t.dipak)).send({ name: 'Cook', email: 'cook@example.com', password: 'cook-pass-1' })
    assert.equal(noSections.status, 400)
    const cook = await request(app).post('/api/admin/staff').set(auth(t.dipak)).send({ name: 'Cook', email: 'cook@example.com', password: 'cook-pass-1', access: ['kitchen'] })
    assert.equal(cook.status, 201)

    // Turn another owner into delivery staff, then back.
    const demoted = await request(app).patch(`/api/admin/staff/${id.other}`).set(auth(t.dipak)).send({ kind: 'STAFF', access: ['delivery'] })
    assert.equal(demoted.status, 200, JSON.stringify(demoted.body))
    assert.equal(demoted.body.data.role, 'STAFF')
    assert.equal((await request(app).get('/api/admin/stats').set(auth(t.other))).status, 403)
    assert.equal((await request(app).patch(`/api/admin/staff/${id.other}`).set(auth(t.dipak)).send({ kind: 'OWNER' })).body.data.role, 'ADMIN')
    assert.equal((await request(app).get('/api/admin/stats').set(auth(t.other))).status, 200)
    assert.equal((await request(app).patch(`/api/admin/staff/${cook.body.data.id}`).set(auth(t.dipak)).send({ kind: 'OWNER' })).body.data.role, 'ADMIN')

    // Switching off an owner signs them out.
    assert.equal((await request(app).patch(`/api/admin/staff/${id.other}`).set(auth(t.dipak)).send({ isActive: false })).status, 200)
    assert.equal((await request(app).get('/api/admin/orders').set(auth(t.other))).status, 401)

    const list = (await request(app).get('/api/admin/staff').set(auth(t.dipak))).body.data
    assert.equal(list.owners[0].email.toLowerCase(), 'nomnomtails@gmail.com')
    assert.equal(list.owners[0].isSuperAdmin, true)
    assert.equal((await request(app).delete(`/api/admin/staff/${owner.body.data.id}`).set(auth(t.dipak))).status, 204)
  })

  test('every field of a staff login can be edited, email included', async () => {
    const r = await request(app).post('/api/admin/staff').set(auth(t.dipak)).send({ name: 'Runnr', email: 'runer@example.com', password: 'runner-pass', access: ['cf_delivery'] })
    assert.equal(r.status, 201)
    const sid = r.body.data.id
    // Typos fixed in place: name, email, phone, password and access in one save.
    const fixed = await request(app).patch(`/api/admin/staff/${sid}`).set(auth(t.dipak))
      .send({ name: 'Runner Ravi', email: ' Ravi@Example.com ', phone: '9900000000', password: 'new-runner-pass', access: ['cf_packing', 'cf_delivery'] })
    assert.equal(fixed.status, 200, JSON.stringify(fixed.body))
    assert.equal(fixed.body.data.email, 'ravi@example.com')
    assert.equal(fixed.body.data.name, 'Runner Ravi')
    assert.equal(fixed.body.data.phone, '9900000000')
    assert.deepEqual(fixed.body.data.access, ['cf_packing', 'cf_delivery'])
    assert.equal((await login('runer@example.com', 'runner-pass')).status, 401)
    const tok = (await login('ravi@example.com', 'new-runner-pass')).body.data.token
    assert.ok(tok)
    // Community food staff can't open pet food orders or kitchen.
    assert.equal((await request(app).get('/api/admin/orders').set(auth(tok))).status, 403)
    assert.equal((await request(app).get('/api/admin/kitchen').set(auth(tok))).status, 403)
    assert.equal((await request(app).get('/api/admin/community/packing').set(auth(tok))).status, 200)
    // Keeping the same email is fine; another login's or a customer's email is refused.
    assert.equal((await request(app).patch(`/api/admin/staff/${sid}`).set(auth(t.dipak)).send({ email: 'ravi@example.com' })).status, 200)
    assert.equal((await request(app).patch(`/api/admin/staff/${sid}`).set(auth(t.dipak)).send({ email: 'asha@example.com' })).status, 409)
    assert.equal((await request(app).patch(`/api/admin/staff/${sid}`).set(auth(t.dipak)).send({ email: 'nomnomtails@gmail.com' })).status, 409)
    assert.equal((await request(app).patch(`/api/admin/staff/${sid}`).set(auth(t.dipak)).send({ email: 'not-an-email' })).status, 400)
    // Only the super admin edits logins.
    assert.equal((await request(app).patch(`/api/admin/staff/${sid}`).set(auth(tok)).send({ email: 'x@example.com' })).status, 403)
  })

  test('a manager runs purchasing, stock, kitchen and community planning, but no orders or money', async () => {
    const r = await request(app).post('/api/admin/staff').set(auth(t.dipak)).send({ name: 'Priya', email: 'priya@example.com', password: 'manager-pass', access: ['manager'] })
    assert.equal(r.status, 201, JSON.stringify(r.body))
    assert.deepEqual(r.body.data.access, ['manager'])
    const tok = (await login('priya@example.com', 'manager-pass')).body.data.token
    const me = (await request(app).get('/api/admin/me').set(auth(tok))).body.data
    for (const a of ['manager', 'kitchen', 'cf_production', 'cf_packing']) assert.ok(me.access.includes(a), a)
    const get = async (path: string) => (await request(app).get(`/api/admin${path}`).set(auth(tok))).status
    for (const path of ['/kitchen', '/deliveries', '/runners', '/purchases', '/suppliers', '/stock', '/community/calendar', '/community/feeders',
      '/community/routes', '/community/purchasing', '/community/recipes', '/community/production', '/community/packing']) {
      assert.equal(await get(path), 200, path)
    }
    for (const path of ['/orders', '/payments', '/sales', '/stats', '/accounts/summary', '/money', '/community/bills', '/community/payroll',
      '/community/dashboard', '/staff', '/users/x', '/subscriptions']) {
      assert.equal(await get(path), 403, path)
    }
    // Planning only: the money a customer brought forward is for owners.
    await pool.query(`INSERT INTO cf_accounts (name, opening_balance_paise, opening_month) VALUES ('Asha', 12300, '2026-12')`)
    const opening = async (who: string) => (await request(app).get('/api/admin/community/feeders').set(auth(who))).body.data.accounts[0].openingBalancePaise
    assert.equal(await opening(tok), undefined)
    assert.equal(await opening(t.dipak), 12300)
    // Can add a supplier; can't make logins.
    assert.equal((await request(app).post('/api/admin/suppliers').set(auth(tok)).send({ name: 'Chicken Mart' })).status < 300, true)
    assert.equal((await request(app).post('/api/admin/staff').set(auth(tok)).send({ name: 'X', email: 'x@example.com', password: 'xxxxxxxx', access: ['manager'] })).status, 403)
  })

  test("the super admin's own access can't be removed", async () => {
    for (const body of [{ kind: 'STAFF', access: ['orders'] }, { isActive: false }]) {
      assert.equal((await request(app).patch(`/api/admin/staff/${id.dipak}`).set(auth(t.dipak)).send(body)).status, 403)
    }
    assert.equal((await request(app).delete(`/api/admin/staff/${id.dipak}`).set(auth(t.dipak))).status, 403)
    assert.equal((await request(app).patch(`/api/admin/users/${id.dipak}`).set(auth(t.dipak)).send({ role: 'CUSTOMER' })).status, 400)
    // Name and password can still be changed.
    assert.equal((await request(app).patch(`/api/admin/staff/${id.dipak}`).set(auth(t.dipak)).send({ name: 'Dipak S' })).status, 200)
    assert.equal((await request(app).get('/api/admin/me').set(auth(t.dipak))).body.data.isSuperAdmin, true)
  })
})
