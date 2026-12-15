// Community dog food operations: calendar rules and overrides, production and vessels, packing
// with runners, staff access, bills carried forward, month close, import from the sheet, stock and payroll.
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
const login = async (email: string) => (await request(app).post('/api/auth/login').send({ email, password: 'secret-password' })).body.data.token as string
const today = todayIST()
const cur = cf.monthOf(today)
const prev = cf.addMonths(cur, -1)
const t: Record<string, string> = {}
const id: Record<string, string> = {}

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await migrate(() => {})
  const hash = await hashPassword('secret-password')
  await pool.query(
    `INSERT INTO users (name, email, password_hash, role, is_super_admin, staff_access) VALUES
       ('Owner', 'owner@example.com', $1, 'ADMIN', TRUE, '{}'),
       ('Cook', 'cook@example.com', $1, 'STAFF', FALSE, '{cf_production}'),
       ('Packer', 'packer@example.com', $1, 'STAFF', FALSE, '{cf_packing}'),
       ('Prem', 'prem@example.com', $1, 'STAFF', FALSE, '{cf_delivery}'),
       ('Yuvraj', 'yuvraj@example.com', $1, 'STAFF', FALSE, '{cf_delivery}')`,
    [hash],
  )
  for (const n of ['owner', 'cook', 'packer', 'prem', 'yuvraj']) t[n] = await login(`${n}@example.com`)
  for (const u of await pool.query(`SELECT id, lower(name) AS n FROM users`).then((r) => r.rows)) id[u.n] = u.id
})
after(() => pool.end())

const owner = () => auth(t.owner)
const items = async () => (await request(app).get('/api/admin/community/feeders').set(owner())).body.data.items as any[]

describe('schedule rules', () => {
  test('every day, weekdays, alternate days and month days; newest start date wins; kg add up', () => {
    const base = { spot_id: 's', start_date: '2026-12-01', end_date: null, days: [], every_n: 1, anchor_date: null }
    const daily = { ...base, kind: 'DAILY' as const, kg: 5 }
    const mwf = { ...base, kind: 'WEEKDAYS' as const, days: [1, 3, 5], kg: 3 }
    assert.equal(cf.scheduledKg([daily], '2026-12-02'), 5)
    assert.equal(cf.scheduledKg([daily], '2026-11-30'), 0)
    assert.equal(cf.scheduledKg([mwf], '2026-12-07'), 3) // Monday
    assert.equal(cf.scheduledKg([mwf], '2026-12-08'), 0)
    const odd = { ...base, kind: 'EVERY_N' as const, every_n: 2, anchor_date: '2026-12-01', kg: 25 }
    const even = { ...odd, anchor_date: '2026-12-02', kg: 45 }
    assert.equal(cf.scheduledKg([odd, even], '2026-12-03'), 25)
    assert.equal(cf.scheduledKg([odd, even], '2026-12-04'), 45)
    const later = { ...base, start_date: '2026-12-16', kind: 'DAILY' as const, kg: 10 }
    assert.equal(cf.scheduledKg([daily, later], '2026-12-15'), 5)
    assert.equal(cf.scheduledKg([daily, later], '2026-12-16'), 10)
    assert.equal(cf.scheduledKg([{ ...base, kind: 'MONTH_DAYS', days: [1, 15], kg: 7 }], '2026-12-15'), 7)
  })

  test('the sheet import guesses the schedule', () => {
    const fazal = Array.from({ length: 31 }, (_, i) => (i % 2 === 0 ? 25 : 45))
    const rules = cf.inferRules('2026-12', fazal)
    assert.equal(rules.length, 2)
    for (let d = 1; d <= 31; d++) assert.equal(cf.scheduledKg(rules.map((r) => ({ ...r, spot_id: '' })), `2026-12-${String(d).padStart(2, '0')}`), fazal[d - 1])
    // Asha: every day but Sunday.
    const asha = Array.from({ length: 31 }, (_, i) => (new Date(Date.UTC(2026, 11, i + 1)).getUTCDay() === 0 ? 0 : 5))
    const r2 = cf.inferRules('2026-12', asha)
    assert.equal(r2[0].kind, 'WEEKDAYS')
    assert.deepEqual(r2[0].days, [1, 2, 3, 4, 5, 6])
    assert.deepEqual(cf.inferRules('2026-12', Array(31).fill(0)), [])
  })

  test('packets: 26 kg in 5 kg packets', () => {
    assert.deepEqual(cf.packets(26, [5]), { parts: [{ size: 5, count: 5 }], loose: 1 })
    assert.deepEqual(cf.packets(8, [3.5, 1]), { parts: [{ size: 3.5, count: 2 }, { size: 1, count: 1 }], loose: 0 })
    assert.equal(cf.packets(3, []), null)
  })
})

describe('feeders, calendar and production', () => {
  test('routes, a bill with two spots, schedules', async () => {
    const r0 = await request(app).post('/api/admin/community/routes').set(owner()).send({ name: 'Route 0', defaultRunnerId: id.prem })
    assert.equal(r0.status, 201)
    id.r0 = r0.body.data.id
    id.r1 = (await request(app).post('/api/admin/community/routes').set(owner()).send({ name: 'Route 1' })).body.data.id
    const its = await items()
    id.classic = its.find((i) => i.shortName === 'Classic').id
    id.basic = its.find((i) => i.shortName === 'Basic').id
    const a = await request(app).post('/api/admin/community/spots').set(owner()).send({
      name: 'Avipsa 1', area: 'Thanisandra', phone: '8356896398', routeId: id.r0, itemId: id.classic, pricePaise: 3500, packetSizes: [2],
      schedule: { startDate: cf.monthStart(prev), rules: [{ kind: 'DAILY', kg: 14 }] },
    })
    assert.equal(a.status, 201, JSON.stringify(a.body))
    id.avipsa1 = a.body.data.id
    const acc = await pool.query('SELECT account_id FROM cf_spots WHERE id = $1', [id.avipsa1])
    id.avipsa = acc.rows[0].account_id
    await pool.query('UPDATE cf_accounts SET opening_month = $2 WHERE id = $1', [id.avipsa, prev])
    const b = await request(app).post('/api/admin/community/spots').set(owner()).send({
      accountId: id.avipsa, name: 'Avipsa 2', area: 'Thanisandra', routeId: id.r0, itemId: id.classic, pricePaise: 3500,
      schedule: { startDate: today, rules: [{ kind: 'DAILY', kg: 10 }] },
    })
    assert.equal(b.status, 201)
    id.avipsa2 = b.body.data.id
    const s = await request(app).post('/api/admin/community/spots').set(owner()).send({
      name: 'Sahil', area: 'Yelahanka', routeId: id.r1, itemId: id.basic, pricePaise: 3200, packingNote: 'Two bags',
      schedule: { startDate: cf.monthStart(cur), rules: [{ kind: 'DAILY', kg: 20 }] },
    })
    id.sahil = s.body.data.id
    const f = (await request(app).get('/api/admin/community/feeders').set(owner())).body.data
    const avipsa = f.accounts.find((x: any) => x.id === id.avipsa)
    assert.equal(avipsa.spots.length, 2)
    assert.equal(avipsa.spots[0].schedule[0].text, '14 kg every day')
  })

  test('a short-notice change shows on the calendar and in the log; after lock it is late', async () => {
    const lock = await request(app).post('/api/admin/community/production/lock').set(auth(t.cook)).send({ date: today })
    assert.equal(lock.status, 204)
    const c = await request(app).put('/api/admin/community/calendar').set(owner()).send({ spotIds: [id.sahil], from: today, kg: 25, note: 'called' })
    assert.equal(c.status, 204)
    const cal = (await request(app).get(`/api/admin/community/calendar?month=${cur}`).set(owner())).body.data
    const row = cal.rows.find((r: any) => r.spotId === id.sahil)
    const i = cal.dates.indexOf(today)
    assert.deepEqual(row.days[i], { kg: 25, o: 1 })
    assert.match(cal.changes[0].summary, /20 → 25 kg · called/)
    assert.equal(cal.changes[0].late, true)
  })

  test('production: totals per item, recipe scaled from 42.2 kg, split into vessels', async () => {
    const p = (await request(app).get(`/api/admin/community/production?date=${today}`).set(auth(t.cook))).body.data
    assert.equal(p.total, 49) // 14 + 10 Classic, 25 Basic
    assert.equal(p.items.find((x: any) => x.shortName === 'Classic').kg, 24)
    const feet = p.items.find((x: any) => x.shortName === 'Classic').lines.find((l: any) => l.name === 'Chicken feet')
    assert.equal(feet.qty, cf.r3((5.6 * 24) / 42.2))
    assert.equal(p.vessels.count, 3)
    assert.equal(p.vessels.kgEach, cf.r2(49 / 3))
    assert.ok(p.locked)
    assert.equal(p.lateChanges.length, 1)
    // The sheet's day: 234.5 kg Classic → 31.118 kg chicken feet.
    const items = await cf.loadItems()
    const classic = items.find((i) => i.code === 'CLASSIC')!
    const sheetFeet = cf.ingredientsFor(classic, 234.5).find((l) => l.qty > 31 && l.qty < 32)!
    assert.equal(cf.r3(sheetFeet.qty), 31.118)
    const pdf = await request(app).get(`/api/admin/community/production.pdf?date=${today}`).set(auth(t.cook))
    assert.equal(pdf.status, 200)
    assert.equal(pdf.headers['content-type'], 'application/pdf')
  })
})

describe('packing, runners and staff access', () => {
  test('owner assigns runners; a runner sees and ticks only their drops', async () => {
    const own = (await request(app).get(`/api/admin/community/packing?date=${today}`).set(owner())).body.data
    assert.equal(own.drops.length, 3)
    const a1 = own.drops.find((d: any) => d.spotId === id.avipsa1)
    assert.equal(a1.runner, 'Prem') // the route's usual runner
    assert.deepEqual(a1.packets, { parts: [{ size: 2, count: 7 }], loose: 0 })
    assert.equal(own.drops.find((d: any) => d.spotId === id.sahil).late.length, 1)
    // Give Avipsa 2 to Yuvraj for today only.
    const r = await request(app).put('/api/admin/community/deliveries/runner').set(owner()).send({ date: today, spotIds: [id.avipsa2], runnerId: id.yuvraj })
    assert.equal(r.status, 204)
    const prem = (await request(app).get(`/api/admin/community/packing?date=${today}`).set(auth(t.prem))).body.data
    assert.deepEqual(prem.drops.map((d: any) => d.name), ['Avipsa 1'])
    assert.equal(prem.mine, true)
    assert.equal((await request(app).post(`/api/admin/community/deliveries/${id.avipsa2}/${today}`).set(auth(t.prem)).send({ delivered: true })).status, 403)
    assert.equal((await request(app).post(`/api/admin/community/deliveries/${id.avipsa1}/${today}`).set(auth(t.prem)).send({ delivered: true })).status, 204)
    const packer = (await request(app).get(`/api/admin/community/packing?date=${today}`).set(auth(t.packer))).body.data
    assert.equal(packer.drops.length, 3)
    assert.ok(packer.drops.find((d: any) => d.spotId === id.avipsa1).deliveredAt)
    assert.equal((await request(app).get(`/api/admin/community/packing.pdf?date=${today}`).set(auth(t.packer))).status, 200)
  })

  test('staff only open the community pages they were given', async () => {
    assert.equal((await request(app).get(`/api/admin/community/bills?month=${cur}`).set(auth(t.packer))).status, 403)
    assert.equal((await request(app).get(`/api/admin/community/production?date=${today}`).set(auth(t.prem))).status, 403)
    assert.equal((await request(app).get(`/api/admin/community/packing?date=${today}`).set(auth(t.cook))).status, 403)
    assert.equal((await request(app).put('/api/admin/community/calendar').set(auth(t.packer)).send({ spotIds: [id.sahil], from: today, kg: 1 })).status, 403)
    assert.equal((await request(app).post('/api/admin/community/production/lock').set(auth(t.cook)).send({ date: today, locked: false })).status, 403)
    const me = (await request(app).get('/api/admin/me').set(auth(t.prem))).body.data
    assert.deepEqual(me.access, ['cf_delivery'])
    // The super admin can give a login the community sections.
    const login = await request(app).post('/api/admin/staff').set(owner()).send({ name: 'Runner 3', email: 'r3@example.com', password: 'secret-password', access: ['cf_delivery', 'cf_packing'] })
    assert.equal(login.status, 201)
  })

  test('routes: reorder drops and move a drop to another route', async () => {
    const r = await request(app).put('/api/admin/community/routes-order').set(owner()).send({
      routes: [{ id: id.r1, spotIds: [id.sahil, id.avipsa2] }, { id: id.r0, spotIds: [id.avipsa1] }],
    })
    assert.equal(r.status, 204)
    const list = (await request(app).get('/api/admin/community/routes').set(owner())).body.data
    assert.deepEqual(list.routes.map((x: any) => x.name), ['Route 1', 'Route 0'])
    const a2 = list.spots.find((s: any) => s.id === id.avipsa2)
    assert.equal(a2.routeId, id.r1)
    assert.equal(a2.dropOrder, 2)
    assert.equal((await request(app).delete(`/api/admin/community/routes/${id.r0}`).set(owner())).status, 409)
  })
})

describe('bills, payments and balances', () => {
  test('last month carries forward by itself; payments, credit, statuses and reminders', async () => {
    await pool.query('UPDATE cf_accounts SET opening_balance_paise = 50 WHERE id = $1', [id.avipsa])
    const prevDays = cf.daysInMonth(prev)
    const pay = await request(app).post('/api/admin/community/payments').set(owner()).send({ accountId: id.avipsa, month: prev, paidOn: today, amountPaise: 14 * prevDays * 3500 })
    assert.equal(pay.status, 201)
    const b = (await request(app).get(`/api/admin/community/bills?month=${cur}`).set(owner())).body.data
    const row = b.rows.find((r: any) => r.accountId === id.avipsa)
    // Last month fully paid, so only the opening ₹0.50 comes forward.
    assert.equal(row.broughtForwardPaise, 50)
    const days = cf.daysInMonth(cur)
    const left = days - Number(today.slice(8)) + 1
    assert.equal(row.bill.kg, 14 * days + 10 * left)
    assert.equal(row.bill.foodPaise, Math.round((14 * days + 10 * left) * 3500))
    assert.equal(row.status, 'PENDING')
    assert.match(row.reminder, /Hello Avipsa 1/)
    assert.match(row.reminder, /Avipsa 2/)
    await request(app).post('/api/admin/community/payments').set(owner()).send({ accountId: id.avipsa, month: cur, paidOn: today, amountPaise: 100000 })
    const b2 = (await request(app).get(`/api/admin/community/bills?month=${cur}`).set(owner())).body.data
    assert.equal(b2.rows.find((r: any) => r.accountId === id.avipsa).status, 'PARTIAL')
  })

  test('closing a month freezes its bill', async () => {
    const before = (await request(app).get(`/api/admin/community/bills?month=${prev}`).set(owner())).body.data.rows.find((r: any) => r.accountId === id.avipsa)
    assert.equal((await request(app).post(`/api/admin/community/months/${prev}/close`).set(owner())).status, 204)
    await request(app).patch(`/api/admin/community/spots/${id.avipsa1}`).set(owner()).send({ pricePaise: 9900 })
    const after = (await request(app).get(`/api/admin/community/bills?month=${prev}`).set(owner())).body.data
    assert.equal(after.closed, true)
    assert.equal(after.rows.find((r: any) => r.accountId === id.avipsa).bill.totalPaise, before.bill.totalPaise)
    const edit = await request(app).put('/api/admin/community/calendar').set(owner()).send({ spotIds: [id.avipsa1], from: cf.monthStart(prev), kg: 1 })
    assert.equal(edit.status, 409)
    await request(app).patch(`/api/admin/community/spots/${id.avipsa1}`).set(owner()).send({ pricePaise: 3500 })
  })
})

describe('import from the sheet', () => {
  test('creates spots, schedules and day changes, balances and payments; re-import does not double payments', async () => {
    const body = {
      month: cur,
      rows: [
        { name: 'Fazal', area: 'Kalyan Nagar', phone: '9845343615', item: 'Classic Chicken Bowl', route: 'Route 1', packing: '2 Kg Packets', pricePaise: 3500, days: Array.from({ length: cf.daysInMonth(cur) }, (_, i) => (i % 2 === 0 ? 25 : 45)) },
        { name: 'Vasundhara', area: 'Hebbal', item: '2 X Extra Chicken Bowl', route: 'Route 2', packing: '5 Kg Packets', pricePaise: 3600, days: Array.from({ length: cf.daysInMonth(cur) }, (_, i) => (i < 11 ? 21 : 22)) },
      ],
      balances: [{ name: 'Fazal', amountPaise: 652500 }],
      payments: [{ name: 'Vasundhara', paidOn: today, amountPaise: 2415600, method: 'UPI' }, { name: 'Nobody', paidOn: today, amountPaise: 100 }],
    }
    const r = await request(app).post('/api/admin/community/import').set(owner()).send(body)
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.equal(r.body.data.spotsAdded, 2)
    assert.equal(r.body.data.routes, 1) // Route 2 is new
    assert.equal(r.body.data.payments, 1)
    assert.deepEqual(r.body.data.unknown, ['Nobody'])
    const cal = (await request(app).get(`/api/admin/community/calendar?month=${cur}`).set(owner())).body.data
    const vas = cal.rows.find((x: any) => x.name === 'Vasundhara')
    assert.deepEqual(vas.days.map((d: any) => d.kg), body.rows[1].days)
    assert.equal(vas.days.filter((d: any) => d.o).length, 11) // the early 21 kg days
    const fazal = cal.rows.find((x: any) => x.name === 'Fazal')
    assert.equal(fazal.days.filter((d: any) => d.o).length, 0)
    const again = await request(app).post('/api/admin/community/import').set(owner()).send(body)
    assert.equal(again.body.data.payments, 0)
    assert.equal(again.body.data.skippedPayments, 1)
    const bills = (await request(app).get(`/api/admin/community/bills?month=${cur}`).set(owner())).body.data
    assert.equal(bills.rows.find((x: any) => x.name === 'Fazal').broughtForwardPaise, 652500)
  })

  test('staff payroll tab: staff, salary, absences; someone with no marks is not working', async () => {
    const n = cf.daysInMonth(cur)
    const r = await request(app).post('/api/admin/community/import').set(owner()).send({
      month: cur,
      staff: [
        { name: 'Eshwar', role: 'Admin and Food Production', salaryPaise: 3500000, days: Array.from({ length: n }, (_, i) => (i === 1 ? 'A' : i === 2 ? 'H' : 'P')) },
        { name: 'Gowtham', role: 'Packing and Delivery', salaryPaise: 2000000, days: Array.from({ length: n }, () => '') },
      ],
    })
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.equal(r.body.data.staff, 2)
    assert.equal(r.body.data.absences, 2)
    const p = (await request(app).get(`/api/admin/community/payroll?month=${cur}`).set(owner())).body.data
    const e = p.rows.find((x: any) => x.name === 'Eshwar')
    assert.equal(e.absences, 1.5)
    assert.ok(!p.rows.some((x: any) => x.name === 'Gowtham'))
  })
})

describe('purchasing, stock and payroll', () => {
  test('what to buy: chicken 2 days ahead, rice 5 days ahead, minus stock', async () => {
    const p0 = (await request(app).get('/api/admin/community/purchasing').set(owner())).body.data
    const feet0 = p0.stock.find((s: any) => s.name === 'Chicken feet')
    assert.equal(feet0.buyDays, 2)
    assert.ok(feet0.need > 0)
    assert.equal(feet0.toBuy, feet0.need)
    const feetId = p0.ingredients.find((g: any) => g.name === 'Chicken feet').id
    await request(app).post('/api/admin/community/stock-counts').set(owner()).send({ countedOn: today, counts: [{ ingredientId: feetId, qty: 5 }] })
    const pu = await request(app).post('/api/admin/community/purchases').set(owner()).send({ boughtOn: addDays(today, 1), supplier: 'Shaik', ingredientId: feetId, qty: 10, ratePaise: 2500 })
    assert.equal(pu.status, 201)
    const p1 = (await request(app).get('/api/admin/community/purchasing').set(owner())).body.data
    const feet1 = p1.stock.find((s: any) => s.name === 'Chicken feet')
    assert.equal(feet1.onHand, 5) // tomorrow's purchase isn't in yet
    assert.equal(feet1.toBuy, cf.r3(feet1.need - 5))
    const rice = p1.stock.find((s: any) => s.name === 'Ration rice')
    assert.equal(rice.buyDays, 5)
  })

  test('payroll: absences and half days lower pay; advances are taken off', async () => {
    const s = await request(app).post('/api/admin/community/staff').set(owner()).send({ name: 'Vishnu', role: 'Food Production', salaryPaise: 2500000, joinedOn: '2026-01-01' })
    assert.equal(s.status, 201)
    const first = cf.monthStart(cur)
    await request(app).put('/api/admin/community/attendance').set(owner()).send({ staffId: s.body.data.id, date: first, status: 'A' })
    await request(app).post('/api/admin/community/staff-payments').set(owner()).send({ staffId: s.body.data.id, month: cur, paidOn: first, amountPaise: 200000, kind: 'ADVANCE' })
    const p = (await request(app).get(`/api/admin/community/payroll?month=${cur}`).set(owner())).body.data
    const v = p.rows.find((x: any) => x.id === s.body.data.id)
    const daysSoFar = Number(today.slice(8))
    assert.equal(v.absences, 1)
    assert.equal(v.earnedPaise, Math.round((2500000 / p.days) * (daysSoFar - 1)))
    assert.equal(v.toPayPaise, v.earnedPaise - 200000)
  })

  test('dashboard adds it up', async () => {
    const d = await request(app).get(`/api/admin/community/dashboard?month=${cur}`).set(owner())
    assert.equal(d.status, 200, JSON.stringify(d.body))
    assert.equal(d.body.data.trend.length, 6)
    assert.ok(d.body.data.stats.kg > 0)
    assert.ok(d.body.data.economics.find((e: any) => e.item === 'Classic').ingredientPerKgPaise > 1300)
  })
})

describe('stopping, switching off and "no runner"', () => {
  test('"No runner" for a day sticks instead of falling back to the route runner', async () => {
    const r = await request(app).put('/api/admin/community/deliveries/runner').set(owner()).send({ date: today, spotIds: [id.avipsa1], runnerId: null })
    assert.equal(r.status, 204)
    const own = (await request(app).get(`/api/admin/community/packing?date=${today}`).set(owner())).body.data
    assert.equal(own.drops.find((d: any) => d.spotId === id.avipsa1).runner, null)
    const prem = (await request(app).get(`/api/admin/community/packing?date=${today}`).set(auth(t.prem))).body.data
    assert.ok(!prem.drops.some((d: any) => d.spotId === id.avipsa1))
    // Ticking a drop the route runner does not have today is refused.
    assert.equal((await request(app).post(`/api/admin/community/deliveries/${id.avipsa1}/${today}`).set(auth(t.prem)).send({ delivered: false })).status, 403)
  })

  test('stopping a schedule from a date ends the earlier rules', async () => {
    const from = addDays(today, 1)
    const r = await request(app).put(`/api/admin/community/spots/${id.avipsa1}/schedule`).set(owner()).send({ startDate: from, rules: [] })
    assert.equal(r.status, 204, JSON.stringify(r.body))
    const s = await cf.loadSchedule(cf.monthStart(prev), addDays(today, 5))
    assert.equal(s.kg(id.avipsa1, cf.monthStart(prev)), 14)
    assert.equal(s.kg(id.avipsa1, from), 0)
    assert.equal(s.kg(id.avipsa1, addDays(today, 5)), 0)
  })

  test('a switched-off spot gets nothing from today on, past days stay billed', async () => {
    const before = await cf.loadSchedule(cf.monthStart(cur), today)
    const pastKg = before.kg(id.sahil, cf.monthStart(cur))
    const r = await request(app).patch(`/api/admin/community/spots/${id.sahil}`).set(owner()).send({ isActive: false })
    assert.equal(r.status, 204, JSON.stringify(r.body))
    const s = await cf.loadSchedule(cf.monthStart(cur), addDays(today, 2))
    assert.equal(s.kg(id.sahil, today), 0)
    assert.equal(s.kg(id.sahil, addDays(today, 2)), 0)
    if (cf.monthStart(cur) < today) assert.equal(s.kg(id.sahil, cf.monthStart(cur)), pastKg)
    const own = (await request(app).get(`/api/admin/community/packing?date=${today}`).set(owner())).body.data
    assert.ok(!own.drops.some((d: any) => d.spotId === id.sahil))
    const f = (await request(app).get('/api/admin/community/feeders').set(owner())).body.data
    assert.equal(f.accounts.flatMap((a: any) => a.spots).find((x: any) => x.id === id.sahil).todayKg, 0)
  })

  test('days a spot stays off are not billed later, and switching back on keeps them at 0 kg', async () => {
    // Sahil was switched off above; pretend that was 3 days ago.
    const offDay = addDays(today, -3)
    const rules = (await pool.query('SELECT * FROM cf_patterns WHERE spot_id = $1', [id.sahil])).rows.map((r: any) => ({
      ...r, kg: Number(r.kg), days: (r.days ?? []).map(Number), every_n: Number(r.every_n),
    }))
    await pool.query('DELETE FROM cf_overrides WHERE spot_id = $1 AND date >= $2', [id.sahil, offDay])
    await pool.query('UPDATE cf_spots SET off_from = $2 WHERE id = $1', [id.sahil, offDay])
    const offDays = [offDay, addDays(today, -2), addDays(today, -1)]
    assert.ok(offDays.some((d) => cf.scheduledKg(rules, d) > 0), 'Sahil is due on some of the off days')
    let s = await cf.loadSchedule(addDays(today, -5), today)
    for (const d of offDays) assert.equal(s.kg(id.sahil, d), 0, `off on ${d}`)
    assert.equal(s.kg(id.sahil, addDays(today, -4)), cf.scheduledKg(rules, addDays(today, -4)))
    // Back on: the off days stay at 0 kg, from today the schedule carries on.
    const r = await request(app).patch(`/api/admin/community/spots/${id.sahil}`).set(owner()).send({ isActive: true })
    assert.equal(r.status, 204, JSON.stringify(r.body))
    s = await cf.loadSchedule(addDays(today, -5), addDays(today, 1))
    for (const d of offDays) assert.equal(s.kg(id.sahil, d), 0, `still 0 on ${d}`)
    assert.equal(s.kg(id.sahil, addDays(today, 1)), cf.scheduledKg(rules, addDays(today, 1)))
    assert.equal((await pool.query('SELECT off_from FROM cf_spots WHERE id = $1', [id.sahil])).rows[0].off_from, null)
  })

  test('switching a whole bill off and on works the same way', async () => {
    const acc = (await pool.query('SELECT account_id FROM cf_spots WHERE id = $1', [id.sahil])).rows[0].account_id
    assert.equal((await request(app).patch(`/api/admin/community/accounts/${acc}`).set(owner()).send({ isActive: false })).status, 204)
    assert.equal((await pool.query('SELECT off_from FROM cf_accounts WHERE id = $1', [acc])).rows[0].off_from, today)
    await pool.query('UPDATE cf_accounts SET off_from = $2 WHERE id = $1', [acc, addDays(today, -2)])
    assert.equal((await cf.loadSchedule(addDays(today, -2), today)).kg(id.sahil, addDays(today, -2)), 0)
    assert.equal((await request(app).patch(`/api/admin/community/accounts/${acc}`).set(owner()).send({ isActive: true })).status, 204)
    const s = await cf.loadSchedule(addDays(today, -2), today)
    assert.equal(s.kg(id.sahil, addDays(today, -2)), 0)
    assert.equal(s.kg(id.sahil, addDays(today, -1)), 0)
  })

  test('map links must be web links; a spot with kg on its calendar cannot be deleted', async () => {
    const bad = await request(app).patch(`/api/admin/community/spots/${id.sahil}`).set(owner()).send({ mapUrl: 'javascript:alert(1)' })
    assert.equal(bad.status, 400)
    assert.equal((await request(app).patch(`/api/admin/community/spots/${id.sahil}`).set(owner()).send({ routeId: 'no-such-route' })).status, 400)
    const it = (await items())[0]
    const made = await request(app).post('/api/admin/community/spots').set(owner()).send({ name: 'Calendar only spot', itemId: it.id, pricePaise: 3500 })
    assert.equal(made.status, 201, JSON.stringify(made.body))
    await request(app).put('/api/admin/community/calendar').set(owner()).send({ spotIds: [made.body.data.id], from: today, kg: 4 })
    assert.equal((await request(app).delete(`/api/admin/community/spots/${made.body.data.id}`).set(owner())).status, 409)
  })
})

describe('Google Sheet sync', () => {
  test('off by default; owner turns it on; the key opens one month of calendar and payments', async () => {
    assert.equal((await request(app).get(`/api/community-sheet/${cur}`).set('x-sheet-key', 'anything')).status, 404)
    assert.equal((await request(app).get('/api/admin/community/sheet-sync').set(auth(t.cook))).status, 403)
    const on = (await request(app).post('/api/admin/community/sheet-sync').set(owner())).body.data
    assert.equal(on.on, true)
    assert.ok(on.key.length >= 30)
    assert.equal((await request(app).get(`/api/community-sheet/${cur}`)).status, 404)
    assert.equal((await request(app).get(`/api/community-sheet/${cur}`).set('x-sheet-key', on.key + 'x')).status, 404)
    const r = await request(app).get(`/api/community-sheet/${cur}`).set('x-sheet-key', on.key)
    assert.equal(r.status, 200)
    const d = r.body.data
    assert.equal(d.dates.length, cf.daysInMonth(cur))
    assert.equal(d.title, cf.monthName(cur))
    const cal = (await request(app).get(`/api/admin/community/calendar?month=${cur}`).set(owner())).body.data
    for (const row of cal.rows) {
      const s = d.rows.find((x: any) => x.name === row.name)
      assert.ok(s, row.name)
      assert.deepEqual(s.days, row.days.map((x: any) => x.kg))
    }
    assert.ok(d.rows.every((x: any) => typeof x.price === 'number' && x.item))
    const pays = (await pool.query('SELECT count(*)::int AS n FROM cf_payments WHERE month = $1', [cur])).rows[0].n
    assert.equal(d.payments.length, pays)
    assert.ok((await request(app).get('/api/admin/community/sheet-sync').set(owner())).body.data.lastPullAt)
    // A new key stops the old one; switching off stops all.
    const again = (await request(app).post('/api/admin/community/sheet-sync').set(owner())).body.data
    assert.equal((await request(app).get(`/api/community-sheet/${cur}`).set('x-sheet-key', on.key)).status, 404)
    assert.equal((await request(app).get(`/api/community-sheet/${cur}`).set('x-sheet-key', again.key)).status, 200)
    assert.equal((await request(app).delete('/api/admin/community/sheet-sync').set(owner())).status, 204)
    assert.equal((await request(app).get(`/api/community-sheet/${cur}`).set('x-sheet-key', again.key)).status, 404)
  })
})
