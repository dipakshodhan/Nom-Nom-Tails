// Automatic staff attendance (Dipak, 2026-12-17): a payroll person linked to an app login gets a day counted as
// worked when that login does work; pay = salary ÷ days in the month × days worked; the owner can change any day.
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
const cf = await import('../src/communityFood.js')
const { workKindOf, dayState } = await import('../src/staffWork.js')

const app = createApp()
const auth = (t: string) => ({ Authorization: `Bearer ${t}` })
const login = async (email: string) => (await request(app).post('/api/auth/login').send({ email, password: 'secret-password' })).body.data.token as string
const t: Record<string, string> = {}
const id: Record<string, string> = {}
const owner = () => auth(t.owner)
const today = todayIST()
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await migrate(() => {})
  const hash = await hashPassword('secret-password')
  await pool.query(
    `INSERT INTO users (name, email, password_hash, role, is_super_admin, staff_access) VALUES
       ('Owner', 'owner@example.com', $1, 'ADMIN', TRUE, '{}'),
       ('Cook', 'cook@example.com', $1, 'STAFF', FALSE, '{cf_production}'),
       ('Runner', 'runner@example.com', $1, 'STAFF', FALSE, '{cf_delivery}'),
       ('Buyer', 'buyer@example.com', $1, 'CUSTOMER', FALSE, '{}')`,
    [hash],
  )
  for (const n of ['owner', 'cook', 'runner']) t[n] = await login(`${n}@example.com`)
  for (const u of await pool.query(`SELECT id, lower(name) AS n FROM users`).then((r) => r.rows)) id[u.n] = u.id
})
after(() => pool.end())

describe('what counts as work', () => {
  test('calls are sorted into kinds of work; reading pages, the bell and location are not work', () => {
    assert.equal(workKindOf('GET', '/community/production', {}), null)
    assert.equal(workKindOf('POST', '/notifications/read', {}), null)
    assert.equal(workKindOf('POST', '/location', {}), null)
    assert.equal(workKindOf('POST', '/community/production/lock', {}), 'cook')
    assert.equal(workKindOf('POST', '/community/packed', {}), 'pack')
    assert.equal(workKindOf('POST', '/community/deliveries/s1/2026-12-17', { delivered: true }), 'deliver')
    assert.equal(workKindOf('POST', '/delivery-photos', {}), 'photo')
    assert.equal(workKindOf('PATCH', '/orders/o1', { status: 'DELIVERED' }), 'deliver')
    assert.equal(workKindOf('PATCH', '/orders/o1', { status: 'CONFIRMED' }), 'orders')
    assert.equal(workKindOf('POST', '/purchases', {}), 'office')
  })

  test('day states: work wins, only signed in = check, nothing = off, today waits, owner marks win', () => {
    const base = { linked: true, date: '2026-12-10', today: '2026-12-17' }
    assert.equal(dayState({ ...base, kinds: ['seen', 'cook'] }), 'work')
    assert.equal(dayState({ ...base, kinds: ['seen'] }), 'check')
    assert.equal(dayState({ ...base, kinds: [] }), 'off')
    assert.equal(dayState({ ...base, date: '2026-12-17', kinds: [] }), 'wait')
    assert.equal(dayState({ ...base, date: '2026-12-20', kinds: [] }), '')
    assert.equal(dayState({ ...base, kinds: ['cook'], mark: 'O' }), 'off')
    assert.equal(dayState({ ...base, kinds: [], mark: 'H' }), 'half')
    // No login: blank past days count as worked, as before.
    assert.equal(dayState({ ...base, linked: false, kinds: [] }), 'work')
  })
})

describe('linking and payroll', () => {
  test('a payroll person links to a staff login; not a customer, not two people on one login', async () => {
    const bad = await request(app).post('/api/admin/community/staff').set(owner()).send({ name: 'X', salaryPaise: 100, joinedOn: '2026-12-01', userId: id.buyer })
    assert.equal(bad.status, 400)
    const a = await request(app).post('/api/admin/community/staff').set(owner()).send({ name: 'Ravi', role: 'Cook', salaryPaise: 3100000, joinedOn: '2026-12-01', userId: id.cook })
    assert.equal(a.status, 201)
    id.ravi = a.body.data.id
    const dup = await request(app).post('/api/admin/community/staff').set(owner()).send({ name: 'Other', salaryPaise: 100, joinedOn: '2026-12-01', userId: id.cook })
    assert.equal(dup.status, 409)
    const s = await request(app).post('/api/admin/community/staff').set(owner()).send({ name: 'Suresh', salaryPaise: 3100000, joinedOn: '2026-12-01' })
    id.suresh = s.body.data.id
    // Link later with Edit; unlink with null keeps everything else.
    assert.equal((await request(app).patch(`/api/admin/community/staff/${id.suresh}`).set(owner()).send({ userId: id.runner })).status, 204)
    const logins = (await request(app).get('/api/admin/community/staff-logins').set(owner())).body.data
    assert.equal(logins.find((l: any) => l.id === id.runner).staffName, 'Suresh')
    assert.ok(!logins.some((l: any) => l.id === id.buyer))
    // Staff can't see payroll or logins.
    assert.equal((await request(app).get('/api/admin/community/staff-logins').set(auth(t.cook))).status, 403)
  })

  test('pay = salary ÷ days × days worked from the app; signed in only = to check; owner marks change it', async () => {
    // December 2026, "today" 10 Dec: the cook worked 1-8, only opened the app on the 9th; runner worked 1-3.
    // Linking sets linked_on to the day it was linked; these tests pretend both were linked on 1 Dec.
    const linked = (await pool.query(`SELECT linked_on FROM cf_staff WHERE id = $1`, [id.ravi])).rows[0].linked_on
    assert.equal(linked, todayIST())
    await pool.query(`UPDATE cf_staff SET linked_on = '2026-12-01'`)
    const add = (u: string, day: string, kind: string) => pool.query(`INSERT INTO staff_work (user_id, day, kind) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [u, day, kind])
    for (let d = 1; d <= 8; d++) await add(id.cook, `2026-12-0${d}`, 'cook')
    await add(id.cook, '2026-12-09', 'seen')
    for (let d = 1; d <= 3; d++) await add(id.runner, `2026-12-0${d}`, 'deliver')
    let p = await cf.payroll('2026-12', '2026-12-10')
    const ravi = () => p.rows.find((r: any) => r.id === id.ravi)!
    assert.equal(ravi().workedSoFar, 8)
    assert.equal(ravi().toCheck, 1)
    assert.equal(ravi().days['2026-12-09'].st, 'check')
    assert.equal(ravi().days['2026-12-10'].st, 'wait')
    assert.equal(ravi().earnedPaise, 8 * 100000) // ₹31,000 ÷ 31 = ₹1,000 a day
    assert.deepEqual(ravi().days['2026-12-01'].kinds, ['cook'])
    // Owner: the 9th was a half day, the 2nd was really a day off.
    await request(app).put('/api/admin/community/attendance').set(owner()).send({ staffId: id.ravi, date: '2026-12-09', status: 'H' })
    await request(app).put('/api/admin/community/attendance').set(owner()).send({ staffId: id.ravi, date: '2026-12-02', status: 'O' })
    p = await cf.payroll('2026-12', '2026-12-10')
    assert.equal(ravi().workedSoFar, 7.5)
    assert.equal(ravi().earnedPaise, 750000)
    assert.equal(ravi().days['2026-12-02'].own, true)
    // Back to what the app shows.
    await request(app).put('/api/admin/community/attendance').set(owner()).send({ staffId: id.ravi, date: '2026-12-02', status: 'AUTO' })
    p = await cf.payroll('2026-12', '2026-12-10')
    assert.equal(ravi().workedSoFar, 8.5)
    // Month estimate: same rate for the rest of the month (8.5 of 9 finished days).
    assert.equal(ravi().monthPaise, Math.round(100000 * (8.5 + 22 * (8.5 / 9))))
    // A finished month is exactly what they worked.
    const jan = await cf.payroll('2026-12', '2027-01-05')
    assert.equal(jan.rows.find((r: any) => r.id === id.suresh)!.monthPaise, 300000)
    // Day details for the pop-up.
    const day = (await request(app).get(`/api/admin/community/payroll/day?staffId=${id.ravi}&date=2026-12-09`).set(owner())).body.data
    assert.equal(day.mark, 'H')
    assert.equal(day.auto, 'check')
    assert.equal(day.work[0].kind, 'seen')
  })

  test('linking mid-month keeps the earlier days as before (blank = worked)', async () => {
    await pool.query(`UPDATE cf_staff SET linked_on = '2026-12-05' WHERE id = $1`, [id.suresh])
    await pool.query(`UPDATE cf_staff SET user_id = $2 WHERE id = $1`, [id.suresh, id.runner])
    const p = await cf.payroll('2026-12', '2026-12-10')
    const s = p.rows.find((r: any) => r.id === id.suresh)!
    // 1-3 delivered, 4 nothing but before linking = worked; 5-9 nothing = off.
    assert.equal(s.days['2026-12-04'].st, 'work')
    assert.equal(s.days['2026-12-05'].st, 'off')
    assert.equal(s.workedSoFar, 4)
  })

  test('people with no login still work the old way (blank day = worked)', async () => {
    const s = await request(app).post('/api/admin/community/staff').set(owner()).send({ name: 'Asha', salaryPaise: 3100000, joinedOn: '2026-12-01' })
    await request(app).put('/api/admin/community/attendance').set(owner()).send({ staffId: s.body.data.id, date: '2026-12-05', status: 'A' })
    const p = await cf.payroll('2026-12', '2026-12-10')
    const asha = p.rows.find((r: any) => r.id === s.body.data.id)!
    assert.equal(asha.workedSoFar, 9)
    assert.equal(asha.monthPaise, 30 * 100000)
    assert.equal(asha.login, null)
  })
})

describe('final pay', () => {
  test("the owner's final pay replaces the app's figure for To pay and the total; clearing it goes back", async () => {
    const before = await cf.payroll('2026-12', '2026-12-10')
    const ravi = (p: any) => p.rows.find((r: any) => r.id === id.ravi)
    assert.equal(ravi(before).finalPaise, null)
    const put = (amountPaise: number | null) => request(app).put('/api/admin/community/final-pay').set(owner()).send({ staffId: id.ravi, month: '2026-12', amountPaise, notes: 'Bonus for extra pots' })
    assert.equal((await put(1500000)).status, 204)
    const after = await cf.payroll('2026-12', '2026-12-10')
    assert.equal(ravi(after).finalPaise, 1500000)
    assert.equal(ravi(after).finalNote, 'Bonus for extra pots')
    assert.equal(ravi(after).appMonthPaise, ravi(before).monthPaise)
    assert.equal(ravi(after).monthPaise, 1500000)
    assert.equal(ravi(after).toPayPaise, 1500000 - ravi(after).paidPaise)
    assert.equal(after.totalPaise, before.totalPaise - ravi(before).monthPaise + 1500000)
    assert.equal((await put(null)).status, 204)
    assert.equal(ravi(await cf.payroll('2026-12', '2026-12-10')).finalPaise, null)
    // Staff can't set pay.
    assert.equal((await request(app).put('/api/admin/community/final-pay').set(auth(t.cook)).send({ staffId: id.ravi, month: '2026-12', amountPaise: 1 })).status, 403)
  })
})

describe('staff phones', () => {
  test('work done in the app is noted for today; their own days show without money', async () => {
    let me = (await request(app).get('/api/admin/work/me').set(auth(t.cook))).body.data
    assert.equal(me.linked, true)
    assert.equal(me.todayCounted, false)
    assert.equal(me.days[today], 'wait')
    assert.equal(JSON.stringify(me).includes('aise'), false) // no salary/pay fields
    // Ticking a pot done (kept on the phone) tells the server.
    assert.equal((await request(app).post('/api/admin/work').set(auth(t.cook)).send({ kind: 'cook' })).status, 200)
    me = (await request(app).get('/api/admin/work/me').set(auth(t.cook))).body.data
    assert.equal(me.todayCounted, true)
    assert.equal(me.firstKind, 'cook')
    // Starting cooking through the normal screen is noted too (after the call succeeds).
    await request(app).post('/api/admin/community/production/lock').set(auth(t.cook)).send({ date: today, locked: true })
    await wait(50)
    const rows = (await pool.query(`SELECT kind, n FROM staff_work WHERE user_id = $1 AND day = $2 ORDER BY kind`, [id.cook, today])).rows
    assert.ok(rows.some((r) => r.kind === 'cook' && r.n === 2))
    assert.ok(rows.some((r) => r.kind === 'seen'))
    // A refused call is not work.
    await request(app).post('/api/admin/community/packed').set(auth(t.cook)).send({})
    await wait(50)
    assert.ok(!(await pool.query(`SELECT 1 FROM staff_work WHERE user_id = $1 AND kind = 'pack'`, [id.cook])).rows.length)
    // Someone not on the payroll just gets linked:false; only cook/kitchen/pack can be sent.
    await pool.query('UPDATE cf_staff SET user_id = NULL WHERE user_id = $1', [id.runner])
    assert.equal((await request(app).get('/api/admin/work/me').set(auth(t.runner))).body.data.linked, false)
    assert.equal((await request(app).post('/api/admin/work').set(auth(t.runner)).send({ kind: 'office' })).status, 400)
    // A login can only tick work from its own sections.
    assert.equal((await request(app).post('/api/admin/work').set(auth(t.runner)).send({ kind: 'cook' })).status, 403)
    assert.equal((await request(app).post('/api/admin/work').set(auth(t.cook)).send({ kind: 'kitchen' })).status, 403)
  })
})
