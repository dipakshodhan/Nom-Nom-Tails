// Getting next month ready: schedules carry on by themselves; spots whose month ended differently
// (day-by-day changes) are listed with a suggested schedule from the 1st.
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
const cf = await import('../src/communityFood.js')

const app = createApp()
const auth = (t: string) => ({ Authorization: `Bearer ${t}` })
const today = todayIST()
const cur = cf.monthOf(today)
const next = cf.addMonths(cur, 1)
const nextStart = cf.monthStart(next)
const tail = (n: number) => cf.datesBetween(addDays(nextStart, -n), addDays(nextStart, -1))
const t: Record<string, string> = {}
const id: Record<string, string> = {}
const owner = () => auth(t.owner)

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await migrate(() => {})
  const hash = await hashPassword('secret-password')
  await pool.query(
    `INSERT INTO users (name, email, password_hash, role, is_super_admin, staff_access) VALUES
       ('Owner', 'owner@example.com', $1, 'ADMIN', TRUE, '{}'), ('Cook', 'cook@example.com', $1, 'STAFF', FALSE, '{cf_production}')`,
    [hash],
  )
  for (const n of ['owner', 'cook']) t[n] = (await request(app).post('/api/auth/login').send({ email: `${n}@example.com`, password: 'secret-password' })).body.data.token
})
after(() => pool.end())

const spot = async (name: string, rules: any[], start = cf.monthStart(cur)) => {
  const its = (await request(app).get('/api/admin/community/feeders').set(owner())).body.data.items
  const r = await request(app).post('/api/admin/community/spots').set(owner()).send({
    name, itemId: its[0].id, pricePaise: 3500, ...(rules.length ? { schedule: { startDate: start, rules } } : {}),
  })
  assert.equal(r.status, 201, JSON.stringify(r.body))
  return r.body.data.id as string
}
const setDays = (spotId: string, from: string, to: string, kg: number) =>
  request(app).put('/api/admin/community/calendar').set(owner()).send({ spotIds: [spotId], from, to, kg }).expect(204)

describe('fitting a schedule to the end of a month', () => {
  test('weekdays and weekends with different kg', () => {
    const dates = cf.datesBetween('2026-12-11', '2026-12-31')
    // 7 kg Mon to Fri, 9 kg at weekends, one 12 kg Saturday.
    const vals = dates.map((d) => (d === '2026-12-26' ? 12 : [0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay()) ? 9 : 7))
    const fit = cf.fitRules(dates, vals, '2027-01-01')
    assert.equal(fit.misses, 1)
    const at = (d: string) => cf.scheduledKg(fit.rules.map((r) => ({ ...r, spot_id: '' })), d)
    assert.equal(at('2027-01-04'), 7) // Monday
    assert.equal(at('2027-01-09'), 9) // Saturday
    assert.equal(at('2027-01-10'), 9) // Sunday
    assert.ok(fit.rules.every((r) => r.start_date === '2027-01-01'))
  })
  test('weekdays in words, Monday first', () => {
    assert.equal(cf.weekdayText([1, 2, 3, 4, 5]), 'Mon to Fri')
    assert.equal(cf.weekdayText([0, 6]), 'on Sat & Sun')
    assert.equal(cf.weekdayText([1, 3, 5, 6]), 'on Mon, Wed, Fri, Sat')
    assert.equal(cf.weekdayText([1, 2, 3, 4, 5, 6]), 'Mon to Sat')
    assert.equal(cf.weekdayText([0, 1, 2, 3]), 'on Mon to Wed & Sun')
  })
  test('a change in the last two weeks wins over the old amount', () => {
    const dates = cf.datesBetween('2026-12-11', '2026-12-31')
    const vals = dates.map((d) => (d >= '2026-12-16' ? 20 : 14))
    const fit = cf.fitRules(dates, vals, '2027-01-01')
    assert.deepEqual(fit.rules.map((r) => [r.kind, r.kg]), [['DAILY', 20]])
  })
})

describe('get next month ready', () => {
  test('lists only spots whose month ended differently, with suggestions', async () => {
    id.same = await spot('Steady', [{ kind: 'DAILY', kg: 5 }])
    id.changed = await spot('Changed', [{ kind: 'DAILY', kg: 14 }])
    await setDays(id.changed, tail(16)[0], addDays(nextStart, -1), 20)
    id.added = await spot('Added day by day', [])
    for (const d of tail(21)) if ([1, 3, 5].includes(new Date(`${d}T00:00:00Z`).getUTCDay())) await setDays(id.added, d, d, 2)
    id.stopped = await spot('Stopped', [{ kind: 'DAILY', kg: 15 }])
    await setDays(id.stopped, tail(12)[0], addDays(nextStart, -1), 0)
    id.oneoff = await spot('One-off', [])
    await setDays(id.oneoff, tail(3)[0], tail(3)[0], 5)

    const c = (await request(app).get('/api/admin/community/new-month').set(owner()).expect(200)).body.data
    assert.equal(c.month, next)
    const look = Object.fromEntries(c.look.map((x: any) => [x.name, x]))
    assert.deepEqual(Object.keys(look).sort(), ['Added day by day', 'Changed', 'Stopped'])
    assert.equal(look.Changed.suggestion.text, 'Carry on: 20 kg every day')
    assert.equal(look['Added day by day'].suggestion.text, 'Carry on: 2 kg on Mon, Wed, Fri')
    assert.equal(look['Added day by day'].reason.startsWith('Nothing planned'), true)
    assert.equal(look.Stopped.suggestion.action, 'stop')
    assert.ok(c.same.some((x: any) => x.name === 'Steady'))
    assert.ok(c.same.some((x: any) => x.name === 'One-off'))
    assert.equal(c.look[0].nowWeek.length, 7)

    // Staff can't open it, and only next month can be got ready.
    assert.equal((await request(app).get('/api/admin/community/new-month').set(auth(t.cook))).status, 403)
    assert.equal((await request(app).post(`/api/admin/community/new-month/${cur}/apply`).set(owner()).send({ spotIds: [id.changed] })).status, 400)
    // Not ready while customers still need a look.
    assert.equal((await request(app).post(`/api/admin/community/new-month/${next}/ready`).set(owner())).status, 409)
    // The calendar of next month carries a banner.
    const cal = (await request(app).get(`/api/admin/community/calendar?month=${next}`).set(owner())).body.data
    assert.deepEqual(cal.newMonth, { month: next, look: 3, ready: false })
  })

  test('accepting suggestions sets schedules from the 1st; keep stops asking', async () => {
    const r = await request(app).post(`/api/admin/community/new-month/${next}/apply`).set(owner()).send({ spotIds: [id.changed, id.stopped, id.same] })
    assert.equal(r.status, 200)
    assert.equal(r.body.data.applied, 2) // Steady needed nothing
    const sched = await cf.loadSchedule(nextStart, cf.monthEnd(next))
    assert.equal(sched.kg(id.changed, nextStart), 20)
    assert.equal(sched.kg(id.stopped, addDays(nextStart, 3)), 0)
    // This month is untouched.
    assert.equal((await cf.loadSchedule(addDays(nextStart, -1), addDays(nextStart, -1))).kg(id.changed, addDays(nextStart, -1)), 20)

    await request(app).post(`/api/admin/community/new-month/${next}/keep`).set(owner()).send({ spotId: id.added }).expect(204)
    const c = (await request(app).get('/api/admin/community/new-month').set(owner())).body.data
    assert.equal(c.look.length, 0)
    assert.ok(c.same.find((x: any) => x.name === 'Added day by day').kept)
    await request(app).post(`/api/admin/community/new-month/${next}/ready`).set(owner()).expect(204)
    assert.ok((await request(app).get('/api/admin/community/new-month').set(owner())).body.data.readyAt)
    // A change after keeping asks again.
    await setDays(id.added, addDays(nextStart, -2), addDays(nextStart, -2), 3)
    assert.equal((await request(app).get('/api/admin/community/new-month').set(owner())).body.data.look.length, 1)
  })
})
