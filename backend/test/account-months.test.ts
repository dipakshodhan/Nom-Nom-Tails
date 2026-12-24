// Accounts dashboard: whole-month totals per category, the app's own figures behind them, and who can see it.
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
const { todayIST } = await import('../src/dates.js')
const { addMonths } = await import('../src/communityFood.js')

const app = createApp()
const now = todayIST().slice(0, 7)
const past = addMonths(now, -1)
const fyOf = (m: string) => Number(m.slice(0, 4)) - (m.slice(5) < '04' ? 1 : 0)
let owner = ''
let manager = ''
const get = (path: string, t = owner) => request(app).get(`/api/admin${path}`).set({ Authorization: `Bearer ${t}` })
const put = (path: string, body: object, t = owner) => request(app).put(`/api/admin${path}`).set({ Authorization: `Bearer ${t}` }).send(body)
const post = (path: string, body: object) => request(app).post(`/api/admin${path}`).set({ Authorization: `Bearer ${owner}` }).send(body)
const month = async (m: string) => (await get(`/accounts/year?fy=${fyOf(m)}`)).body.data.months.find((x: any) => x.month === m)
const cat = (m: any, c: string) => m.expenses.find((e: any) => e.category === c)
const empty = { billed: null, received: null, outstanding: null, kg: null, spots: null, savedAt: null as string | null, expenses: [] }

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await migrate(() => {})
  const hash = await hashPassword('owner-password')
  await pool.query(`INSERT INTO users (name, email, password_hash, role) VALUES ('Owner', 'owner@example.com', $1, 'ADMIN')`, [hash])
  await pool.query(`INSERT INTO users (name, email, password_hash, role, staff_access) VALUES ('Manager', 'manager@example.com', $1, 'STAFF', '{manager}')`, [hash])
  const login = async (email: string) => (await request(app).post('/api/auth/login').send({ email, password: 'owner-password' })).body.data.token
  owner = await login('owner@example.com')
  manager = await login('manager@example.com')
})
after(() => pool.end())

describe('accounts by month', () => {
  test('owner only', async () => {
    assert.equal((await get('/accounts/year', manager)).status, 403)
    assert.equal((await put(`/accounts/month/${past}`, empty, manager)).status, 403)
  })

  test('works out a month from entries and buying, old category names included', async () => {
    const d = `${past}-05`
    await post('/money', { kind: 'EXPENSE', category: 'Gas & fuel', amount: 100000, method: 'CASH', date: d })
    await post('/money', { kind: 'EXPENSE', category: 'Fuel', amount: 50000, method: 'CASH', date: d })
    await post('/money', { kind: 'EXPENSE', category: 'Owner drawings', amount: 900000, method: 'CASH', date: d })
    await post('/money', { kind: 'INCOME', category: 'Other sales', amount: 700000, method: 'UPI', date: d })
    await pool.query(`INSERT INTO cf_purchases (bought_on, ingredient_id, qty, total_paise) SELECT $1, id, 10, 250000 FROM cf_ingredients WHERE name = 'Broken rice'`, [d])
    const m = await month(past)
    assert.equal(cat(m, 'Fuel').amount, 150000)
    assert.equal(cat(m, 'Ingredients').amount, 250000)
    assert.equal(m.spent, 400000)
    assert.equal(m.sales.total, 700000)
    assert.equal(m.profit, 300000)
    assert.equal(m.sales.community, null)
  })

  test('a typed total is used instead of the app’s figure, never on top of it', async () => {
    const r = await put(`/accounts/month/${past}`, {
      ...empty, billed: 5000050, received: 4000000, kg: 1200.5, spots: 80,
      expenses: [{ category: 'Ingredients', amount: 3000000, details: 'Rice, chicken' }, { category: 'Staff', amount: 0 }, { category: 'Fuel', amount: null }],
    })
    assert.equal(r.status, 200)
    const m = await month(past)
    assert.deepEqual([cat(m, 'Ingredients').amount, cat(m, 'Ingredients').app, cat(m, 'Ingredients').typed, cat(m, 'Ingredients').details], [3000000, 250000, true, 'Rice, chicken'])
    assert.equal(cat(m, 'Staff').typed, true)
    assert.equal(cat(m, 'Fuel').amount, 150000)
    assert.equal(m.sales.total, 5000050 + 700000)
    assert.equal(m.profit, 5700050 - 3150000)
    assert.deepEqual([m.received, m.outstanding, m.kg, m.spots], [4000000, null, 1200.5, 80])
  })

  test('a form opened before someone else saved cannot undo that save', async () => {
    assert.equal((await put(`/accounts/month/${past}`, empty)).status, 409)
    assert.equal(cat(await month(past), 'Ingredients').amount, 3000000)
  })

  test('saving again replaces the month, and emptying it goes back to the app’s figures', async () => {
    await put(`/accounts/month/${past}`, { ...empty, savedAt: (await month(past)).savedAt, expenses: [{ category: 'Vehicles', amount: 435000 }] })
    let m = await month(past)
    assert.equal(cat(m, 'Ingredients').amount, 250000)
    assert.equal(cat(m, 'Vehicles').amount, 435000)
    await put(`/accounts/month/${past}`, { ...empty, savedAt: m.savedAt })
    m = await month(past)
    assert.equal(m.spent, 400000)
  })

  test('community sales and pay come from the community section from its first month', async () => {
    await pool.query(`INSERT INTO cf_accounts (id, name, opening_month, opening_balance_paise) VALUES ('a1', 'Feeder', $1, 10000)`, [past])
    await pool.query(`INSERT INTO cf_spots (id, account_id, name, item_id, price_paise) SELECT 's1', 'a1', 'Gate', id, 3500 FROM cf_items WHERE code = 'CLASSIC'`)
    await pool.query(`INSERT INTO cf_overrides (spot_id, date, kg) VALUES ('s1', $1, 10)`, [`${past}-10`])
    await pool.query(`INSERT INTO cf_payments (account_id, month, paid_on, amount_paise) VALUES ('a1', $1, $2, 15000)`, [past, `${past}-12`])
    await pool.query(`INSERT INTO cf_staff (id, name, salary_paise, joined_on) VALUES ('st', 'Cook', 2000000, $1)`, [`${past}-01`])
    const m = await month(past)
    assert.deepEqual([m.sales.community, m.received, m.outstanding, m.kg, m.spots], [35000, 15000, 30000, 10, 1])
    assert.equal(cat(m, 'Staff').amount, 2000000)
  })

  test('refuses months that have not started, unknown categories and bad amounts', async () => {
    assert.equal((await put(`/accounts/month/${addMonths(now, 1)}`, empty)).status, 400)
    assert.equal((await put('/accounts/month/2026-13', empty)).status, 404)
    assert.equal((await put(`/accounts/month/${past}`, { ...empty, expenses: [{ category: 'Snacks', amount: 1 }] })).status, 400)
    assert.equal((await put(`/accounts/month/${past}`, { ...empty, expenses: [{ category: 'Fuel', amount: 1 }, { category: 'Fuel', amount: 2 }] })).status, 400)
    assert.equal((await put(`/accounts/month/${past}`, { ...empty, billed: -1 })).status, 400)
    assert.equal((await get('/accounts/year?fy=abc')).status, 400)
  })
})
