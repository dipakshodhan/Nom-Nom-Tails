// Bugs found in the full checkup of 25 Dec 2026: owner pauses, pauses before a plan starts, edits that wiped fields, password guessing.
process.env.NODE_ENV = 'test'
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/nomnom_test'
process.env.JWT_SECRET = 'test-secret'

import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import request from 'supertest'

const { createApp } = await import('../src/app.js')
const { pool } = await import('../src/db.js')
const { migrate } = await import('../src/migrate.js')
const { hashPassword } = await import('../src/auth.js')
const { addDays, todayIST, weekdayOf } = await import('../src/dates.js')
const { subscriptionDeliveriesOn } = await import('../src/schedule.js')
const { pinFromText } = await import('../src/geo.js')

const app = createApp()
const auth = (t: string) => ({ Authorization: `Bearer ${t}` })
const tomorrow = addDays(todayIST(), 1)
let admin = ''
let customer = ''
let dish = ''
let plan = ''

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;')
  await migrate(() => {})
  await pool.query(`INSERT INTO users (name, email, password_hash, role) VALUES ('Owner', 'owner@example.com', $1, 'ADMIN')`, [await hashPassword('owner-password')])
  admin = (await request(app).post('/api/auth/login').send({ email: 'owner@example.com', password: 'owner-password' })).body.data.token
  customer = (await request(app).post('/api/auth/register').send({ name: 'Ravi', email: 'ravi@example.com', password: 'kindness123' })).body.data.token
  dish = (await request(app).post('/api/admin/products').set(auth(admin)).send({ name: 'Bowl', price: 10000 })).body.data.id
  plan = (await request(app).post('/api/admin/meal-plans').set(auth(admin)).send({ name: 'Weekly bowl', description: 'Fresh', price: 100000, sortOrder: 3, dishIds: [dish] })).body.data.id
})
after(() => pool.end())

/** A paid plan delivering every week on its start day. */
async function paidPlan(startDate: string) {
  const res = await request(app).post('/api/customer/subscriptions').set(auth(customer)).send({ mealPlanId: plan, deliveryDay: weekdayOf(startDate), startDate, endDate: addDays(startDate, 28) })
  assert.equal(res.status, 201)
  const id = res.body.data.id
  assert.equal((await setPlan(id, { paidAmount: res.body.data.price })).body.data.status, 'ACTIVE')
  return { id, endDate: res.body.data.endDate as string }
}
const setPlan = (id: string, body: object) => request(app).patch(`/api/admin/subscriptions/${id}`).set(auth(admin)).send(body)
const mine = (id: string, body: object) => request(app).patch(`/api/customer/subscriptions/${id}`).set(auth(customer)).send(body)
const delivers = async (id: string, date: string) => (await subscriptionDeliveriesOn(date)).some((s) => s.id === id)

describe('pausing plans', () => {
  test('a plan the owner pauses is not cooked, and comes back with its missed deliveries when resumed', async () => {
    const p = await paidPlan(tomorrow)
    assert.equal(await delivers(p.id, tomorrow), true)
    let res = await setPlan(p.id, { status: 'PAUSED' })
    assert.equal(res.body.data.pausedFrom, tomorrow)
    assert.equal(await delivers(p.id, tomorrow), false)
    // Two weeks later (two deliveries missed), the owner starts it again.
    await pool.query('UPDATE subscriptions SET start_date = start_date - 14, end_date = end_date - 14, paused_from = paused_from - 14 WHERE id = $1', [p.id])
    res = await setPlan(p.id, { status: 'ACTIVE' })
    assert.equal(res.body.data.pausedFrom, null)
    assert.equal(res.body.data.endDate, p.endDate)
    assert.equal(await delivers(p.id, tomorrow), true)
  })

  test('the owner can resume a plan its customer paused', async () => {
    const p = await paidPlan(tomorrow)
    await mine(p.id, { action: 'pause', resumeOn: addDays(tomorrow, 14) })
    const res = await setPlan(p.id, { status: 'ACTIVE' })
    assert.equal(res.body.data.endDate, p.endDate)
    assert.equal(await delivers(p.id, tomorrow), true)
  })

  test('a pause before the plan starts adds no free deliveries', async () => {
    const p = await paidPlan(addDays(tomorrow, 21))
    let res = await mine(p.id, { action: 'pause', resumeOn: addDays(tomorrow, 20) })
    assert.equal(res.body.data.endDate, p.endDate)
    await mine(p.id, { action: 'resume' })
    // Paused past the start: only the delivery it really misses is added.
    res = await mine(p.id, { action: 'pause', resumeOn: addDays(tomorrow, 22) })
    assert.equal(res.body.data.endDate, addDays(p.endDate, 7))
  })

  test('a skipped delivery comes back only after the plan is resumed, so none is lost', async () => {
    const p = await paidPlan(tomorrow)
    await mine(p.id, { action: 'skip', date: tomorrow })
    await mine(p.id, { action: 'pause', resumeOn: addDays(tomorrow, 7) })
    assert.equal((await mine(p.id, { action: 'unskip', date: tomorrow })).status, 400)
  })
})

test('switching something off in admin keeps its other details', async () => {
  const patch = (path: string, body: object) => request(app).patch(`/api/admin/${path}`).set(auth(admin)).send(body)
  const post = async (path: string, body: object) => (await request(app).post(`/api/admin/${path}`).set(auth(admin)).send(body)).body.data
  const p = (await patch(`meal-plans/${plan}`, { isActive: false })).body.data
  assert.deepEqual([p.isActive, p.description, p.sortOrder, p.items?.length ?? p.dishes?.length], [false, 'Fresh', 3, 1])
  const c = await post('campaigns', { name: 'Winter', description: 'Blankets', costAmount: 5000 })
  assert.equal((await patch(`campaigns/${c.id}`, { isActive: false })).body.data.description, 'Blankets')
  const s = await post('suppliers', { name: 'Farm', address: 'Yelahanka', notes: 'Call first' })
  const s2 = (await patch(`suppliers/${s.id}`, { phone: '9900000000' })).body.data
  assert.deepEqual([s2.address, s2.notes], ['Yelahanka', 'Call first'])
  const i = await post('stock/items', { name: 'Rice', unit: 'kg', reorderLevel: 20, gstRate: 5, recipeNames: ['Rice'] })
  const i2 = (await patch(`stock/items/${i.id}`, { name: 'Raw rice' })).body.data
  assert.deepEqual([i2.reorderLevel, i2.gstRate, i2.recipeNames], [20, 5, ['Rice']])
})

test('the last address stays while a meal plan is delivered to it', async () => {
  const add = () => request(app).post('/api/me/addresses').set(auth(customer)).send({ type: 'HOME', fullName: 'Ravi', phone: '+919900000000', line1: '1 Main Road', city: 'Bengaluru', state: 'Karnataka', pin: '560064' })
  const a = (await add()).body.data
  const del = (id: string) => request(app).delete(`/api/me/addresses/${id}`).set(auth(customer))
  assert.equal((await del(a.id)).status, 400)
  await add()
  assert.equal((await del(a.id)).status, 204)
  for (let i = 0; i < 19; i++) assert.equal((await add()).status, 201)
  assert.equal((await add()).status, 400) // 20 is the most
})

test('the current password can be tried 10 times, then has to wait', async () => {
  const change = (currentPassword: string) => request(app).patch('/api/me').set(auth(customer)).send({ currentPassword, newPassword: 'new-password-1' })
  for (let i = 0; i < 10; i++) assert.equal((await change('wrong')).status, 400)
  assert.equal((await change('kindness123')).status, 429)
  // Other profile edits still work.
  assert.equal((await request(app).patch('/api/me').set(auth(customer)).send({ name: 'Ravi K' })).status, 200)
})

test('a map link with a stray % is read as it is', () => {
  assert.equal(pinFromText('https://example.com/50%zz'), null)
  assert.deepEqual(pinFromText('https://www.google.com/maps/@12.97,77.59,17z?x=%zz'), { lat: 12.97, lng: 77.59 })
})
