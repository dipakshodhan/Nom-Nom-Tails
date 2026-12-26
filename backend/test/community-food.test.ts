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
/** Staff photograph a stop before ticking it Delivered (delivery proof); tests add the photo directly. */
const addPhoto = (kind: string, ref: string, day: string) =>
  pool.query(`INSERT INTO delivery_photos (id, day, kind, ref, file) VALUES (gen_random_uuid()::text, $1, $2, $3, 'test.jpg') ON CONFLICT DO NOTHING`, [day, kind, ref])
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
    assert.equal(p.vessels.kgEach, 8) // Classic only: Basic has a vessel of its own
    assert.deepEqual(p.vessels.items, ['Classic'])
    assert.ok(p.locked)
    assert.equal(p.lateChanges.length, 1)
    // The same lasting change is not late on later days (Dipak: it showed every day).
    const next = (await request(app).get(`/api/admin/community/production?date=${addDays(today, 1)}`).set(auth(t.cook))).body.data
    assert.equal(next.lateChanges.length, 0)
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

describe('Basic cooks in its own vessel, never mixed with the others', () => {
  const day = addDays(today, 40) // nothing else happens that day
  const production = async () => (await request(app).get(`/api/admin/community/production?date=${day}`).set(auth(t.cook))).body.data
  const feet = (lines: any[]) => lines.find((l) => l.name === 'Chicken feet').qty
  const patchBasic = (body: any) => request(app).patch(`/api/admin/community/items/${id.basic}`).set(owner()).send(body)
  const basicKg = (kg: number) => request(app).put('/api/admin/community/calendar').set(owner()).send({ spotIds: [id.sahil], from: day, to: day, kg })

  test('its own recipe and kg; both sides add up to the day', async () => {
    assert.equal((await basicKg(25)).status, 204)
    const p = await production()
    assert.deepEqual(p.separate.map((x: any) => [x.shortName, x.vessel, x.count, x.kgEach]), [['Basic', true, 1, 25]])
    assert.equal(feet(p.separate[0].lines), cf.r3((5.064 * 25) / 42.2))
    assert.ok(p.separate[0].lines.every((l: any) => l.qty > 0)) // Basic has no Pet Fiest: no 0 kg row
    assert.equal(feet(p.vessels.lines), cf.r3((5.6 * 24) / 42.2 / 3))
    assert.ok(Math.abs(feet(p.vessels.lines) * 3 + feet(p.separate[0].lines) - feet(p.dayTotal)) < 0.003)
  })

  test('a second Basic vessel only when one is full; a day with only Basic has no shared vessels', async () => {
    const cap = (await production()).vessels.capacityKg
    assert.equal((await basicKg(cap)).status, 204)
    assert.equal((await production()).separate[0].count, 1)
    assert.equal((await basicKg(cap + 10)).status, 204)
    const over = (await production()).separate[0]
    assert.deepEqual([over.count, over.kgEach], [2, (cap + 10) / 2])
    assert.equal((await basicKg(25)).status, 204)
    assert.equal((await request(app).put('/api/admin/community/calendar').set(owner()).send({ spotIds: [id.avipsa1, id.avipsa2], from: day, to: day, kg: 0 })).status, 204)
    const only = await production()
    assert.deepEqual([only.vessels.count, only.vessels.items, only.separate.length], [0, [], 1])
    assert.equal((await request(app).get(`/api/admin/community/production.pdf?date=${day}`).set(auth(t.cook))).status, 200)
    assert.equal((await request(app).put('/api/admin/community/calendar').set(owner()).send({ spotIds: [id.avipsa1], from: day, to: day, kg: 14 })).status, 204)
    assert.equal((await request(app).put('/api/admin/community/calendar').set(owner()).send({ spotIds: [id.avipsa2], from: day, to: day, kg: 10 })).status, 204)
  })

  test('the owner can put it back in the shared vessels; other edits leave it alone', async () => {
    assert.equal((await patchBasic({ ownVessel: false })).status, 204)
    const p = await production()
    assert.deepEqual([p.separate.length, p.vessels.kgEach], [0, cf.r2(49 / 3)])
    assert.equal((await patchBasic({ ownVessel: true })).status, 204)
    assert.equal((await patchBasic({ shortName: 'Basic' })).status, 204)
    assert.equal((await production()).separate.length, 1)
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
    assert.equal((await request(app).post(`/api/admin/community/deliveries/${id.avipsa1}/${today}`).set(auth(t.prem)).send({ delivered: true })).status, 400)
    await addPhoto('cf', id.avipsa1, today)
    // The bag must be packed before the runner can tick it delivered.
    const notPacked = await request(app).post(`/api/admin/community/deliveries/${id.avipsa1}/${today}`).set(auth(t.prem)).send({ delivered: true })
    assert.equal(notPacked.status, 400)
    assert.match(notPacked.body.error.message, /not packed/)
    await request(app).post('/api/admin/community/packed').set(auth(t.packer)).send({ date: today, kind: 'cf', id: id.avipsa1, packed: true }).expect(204)
    assert.equal((await request(app).post(`/api/admin/community/deliveries/${id.avipsa1}/${today}`).set(auth(t.prem)).send({ delivered: true })).status, 204)
    const packer = (await request(app).get(`/api/admin/community/packing?date=${today}`).set(auth(t.packer))).body.data
    assert.equal(packer.drops.length, 3)
    assert.ok(packer.drops.find((d: any) => d.spotId === id.avipsa1).deliveredAt)
    assert.equal((await request(app).get(`/api/admin/community/packing.pdf?date=${today}`).set(auth(t.packer))).status, 200)
  })

  test('runners move their own stops up and down; packers any stop on the route; cooks cannot', async () => {
    const order = async () => (await pool.query('SELECT id FROM cf_spots WHERE route_id = $1 ORDER BY drop_order', [id.r0])).rows.map((r) => r.id)
    const put = (who: string, keys: string[]) => request(app).put(`/api/admin/community/routes/${id.r0}/order`).set(auth(t[who])).send({ date: today, keys })
    // Avipsa 2 rides with Yuvraj today, so Prem can't move it.
    assert.equal((await put('prem', [id.avipsa2, id.avipsa1])).status, 403)
    assert.equal((await put('prem', [])).status, 403)
    assert.equal((await put('cook', [id.avipsa1])).status, 403)
    assert.equal((await put('prem', [id.avipsa1])).status, 204)
    assert.deepEqual(await order(), [id.avipsa1, id.avipsa2])
    assert.equal((await put('packer', [id.avipsa2, id.avipsa1])).status, 204)
    assert.deepEqual(await order(), [id.avipsa2, id.avipsa1])
    assert.equal((await put('packer', [id.avipsa1, id.avipsa2])).status, 204)
    assert.deepEqual(await order(), [id.avipsa1, id.avipsa2])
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
    // The dashboard shows the closed month's frozen bills too, not today's prices.
    const dash = (await request(app).get(`/api/admin/community/dashboard?month=${cur}`).set(owner())).body.data
    assert.equal(dash.trend.find((x: any) => x.month === prev).billedPaise, after.rows.reduce((n: number, r: any) => n + (r.bill?.totalPaise ?? 0), 0))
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

describe('route planning: pins, scooter trips, shop deliveries, inactive months', () => {
  test('map links give pins; only Google Maps hosts are followed; short links are followed to the place', async () => {
    const geo = await import('../src/geo.js')
    assert.deepEqual(geo.pinFromText('https://www.google.com/maps/place/Hebbal/@13.0358,77.597,17z/data=!3d13.0361!4d77.5972'), { lat: 13.0361, lng: 77.5972 })
    assert.deepEqual(geo.pinFromText('https://maps.google.com/?q=12.97,77.59'), { lat: 12.97, lng: 77.59 })
    assert.deepEqual(geo.pinFromText('https://www.google.com/maps/search/13.01,+77.6'), { lat: 13.01, lng: 77.6 })
    assert.equal(geo.pinFromText('https://maps.app.goo.gl/abc'), null)
    assert.equal(geo.isMapsLink('https://evil.example/maps'), false)
    assert.equal(geo.isMapsLink('http://maps.app.goo.gl/x'), false)
    // A stranger's site whose name starts with "google." is never fetched.
    assert.equal(geo.isMapsLink('https://google.example.com/maps'), false)
    assert.equal(geo.isMapsLink('https://www.google.co.in/maps/place/X'), true)
    assert.equal(geo.isMapsLink('https://maps.google.com/?q=1,2'), true)
    const seen: string[] = []
    const fake = async (url: string) => {
      seen.push(url)
      return new Response(null, { status: 302, headers: { location: 'https://www.google.com/maps/place/X/@13.05,77.6,17z' } })
    }
    assert.deepEqual(await geo.resolvePin('https://maps.app.goo.gl/abc', fake as any), { lat: 13.05, lng: 77.6 })
    assert.equal(await geo.resolvePin('https://evil.example/abc', fake as any), null)
    assert.equal(seen.length, 1)
    // Links shared from the Maps app land on a place page with no coordinates in the link: read the page.
    const page = (html: string) => async (url: string) =>
      url.includes('goo.gl')
        ? new Response(null, { status: 302, headers: { location: 'https://www.google.com/maps/place/Elite+Homes,+Bengaluru/data=!4m2!3m1!1s0x3bae:0xc9c6' } })
        : new Response(html, { status: 200 })
    assert.deepEqual(await geo.resolvePin('https://maps.app.goo.gl/x?g_st=ac', page('<meta content="https://maps.google.com/maps/api/staticmap?center=13.0608571%2C77.638799&amp;zoom=17" property="og:image">') as any), { lat: 13.0608571, lng: 77.638799 })
    assert.deepEqual(await geo.resolvePin('https://maps.app.goo.gl/x', page('x;window.APP_INITIALIZATION_STATE=[[[3886.6,77.638799,13.0608571],[0,0,0]') as any), { lat: 13.0608571, lng: 77.638799 })
    assert.deepEqual(await geo.resolvePin('https://maps.app.goo.gl/x', page('"https://www.google.com/maps/vt/sxforms?v" … !1s0x3bae!8m2!3d13.06!4d77.63') as any), { lat: 13.06, lng: 77.63 })
    assert.equal(await geo.resolvePin('https://maps.app.goo.gl/x', page('<html>no place here</html>') as any), null)
    // A page with no exact place opens on the viewer's own area (the server's: Mumbai): never a pin.
    assert.equal(await geo.resolvePin('https://maps.app.goo.gl/x', page('x;window.APP_INITIALIZATION_STATE=[[[3886.6,72.87835265,19.08150745],[0,0,0]') as any), null)
    assert.deepEqual(await geo.resolvePin('https://maps.app.goo.gl/x', page('x;window.APP_INITIALIZATION_STATE=[[[3886.6,72.878,19.081],[0,0,0]];<meta content="https://maps.google.com/maps/api/staticmap?center=13.0608571%2C77.638799&amp;zoom=17" property="og:image">') as any), { lat: 13.0608571, lng: 77.638799 })
    assert.equal(await geo.resolvePin('https://www.google.com/maps/place/X/@19.08,72.87,17z', fake as any), null)
    assert.equal(geo.inServiceArea({ lat: 13.06, lng: 77.59 }), true)
    // ...and then the address in the link is looked up on OpenStreetMap instead.
    const osmAsked: string[] = []
    const withOsm = async (url: string) => {
      if (url.includes('goo.gl')) return new Response(null, { status: 302, headers: { location: 'https://www.google.com/maps/place/315,+Sneha+Nagar,+Byatarayanapura,+Bengaluru,+Karnataka+560092/data=!4m2!3m1!1s0x3bae:0xf50d' } })
      if (url.includes('nominatim')) { osmAsked.push(decodeURIComponent(url.split('q=')[1])); return Response.json(osmAsked.length === 1 ? [] : [{ lat: '13.0637', lon: '77.5938' }]) }
      return new Response('x;window.APP_INITIALIZATION_STATE=[[[3886.6,72.878,19.081],[0,0,0]]', { status: 200 })
    }
    assert.deepEqual(await geo.resolvePin('https://maps.app.goo.gl/p1', withOsm as any), { lat: 13.0637, lng: 77.5938 })
    assert.deepEqual(osmAsked, ['315, Sneha Nagar, Byatarayanapura, Bengaluru, Karnataka 560092', 'Sneha Nagar, Byatarayanapura, Bengaluru, Karnataka 560092'])
    // Never just the city/PIN (that is the city centre); then the first part (the locality) in Bengaluru.
    const asked: string[] = []
    const none = async (url: string) => { asked.push(decodeURIComponent(url.split('q=')[1])); return Response.json(asked.length === 3 ? [{ lat: '13.0579', lon: '77.6722' }] : []) }
    assert.deepEqual(await geo.pinFromAddress('Byrathi, Rammana Layout, Bengaluru, Karnataka 560077', none as any), { lat: 13.0579, lng: 77.6722 })
    assert.deepEqual(asked, ['Byrathi, Rammana Layout, Bengaluru, Karnataka 560077', 'Rammana Layout, Bengaluru, Karnataka 560077', 'Byrathi, Bengaluru'])
    // Busy, "unusual traffic" or unreachable: try again later, never "not readable".
    const busy = async () => new Response(null, { status: 302, headers: { location: 'https://www.google.com/sorry/index?continue=x' } })
    await assert.rejects(geo.resolvePin('https://maps.app.goo.gl/x', busy as any), geo.PinRetryLater)
    await assert.rejects(geo.resolvePin('https://maps.app.goo.gl/x', (async () => new Response('', { status: 429 })) as any), geo.PinRetryLater)
    await assert.rejects(geo.resolvePin('https://maps.app.goo.gl/x', (async () => { throw new TypeError('fetch failed') }) as any), geo.PinRetryLater)
    const start = { lat: 13.0, lng: 77.6 }
    // Scooter trips: 150 kg on a 120 kg scooter needs two trips; dropping the near one first and
    // reloading is shorter than carrying the first two out together.
    const line = [{ pin: { lat: 13.01, lng: 77.6 }, kg: 50 }, { pin: { lat: 13.02, lng: 77.6 }, kg: 50 }, { pin: { lat: 13.03, lng: 77.6 }, kg: 50 }]
    assert.deepEqual(geo.splitTrips(start, line, 120), [1, 2, 2])
    assert.deepEqual(geo.splitTrips(start, line, 200), [1, 1, 1])
    // A drop heavier than the scooter gets a trip of its own.
    assert.deepEqual(geo.splitTrips(start, [{ pin: line[0].pin, kg: 150 }, line[1]], 120), [1, 2])
  })

  test('map pins: one lookup per shared link; a busy Google leaves the drop to try again', async () => {
    const { ensurePins } = await import('../src/communityRoutes.js')
    const geo = await import('../src/geo.js')
    const mk = async (name: string, mapUrl: string) => {
      const r = await request(app).post('/api/admin/community/spots').set(owner()).send({ name, area: 'Hebbal', itemId: id.classic, pricePaise: 3500, mapUrl, schedule: { startDate: today, rules: [] } })
      assert.equal(r.status, 201, JSON.stringify(r.body))
      return r.body.data.id as string
    }
    const a = await mk('Shared A', 'https://maps.app.goo.gl/shared1')
    const b = await mk('Shared B', 'https://maps.app.goo.gl/shared1')
    const c = await mk('Busy C', 'https://maps.app.goo.gl/busy1')
    let calls = 0
    let busy = true
    const fake = async (url: string) => {
      calls++
      if (url.includes('busy1') && busy) throw new geo.PinRetryLater('slow down')
      return { lat: 13.05, lng: 77.61 }
    }
    const first = await ensurePins([a, b, c], 150, fake)
    assert.deepEqual([first.found, first.retryLater, calls], [2, 1, 2])
    const pinOf = async (x: string) => (await pool.query('SELECT lat, pin_from, map_url FROM cf_spots WHERE id = $1', [x])).rows[0]
    assert.equal(Number((await pinOf(b)).lat), 13.05)
    const cRow = await pinOf(c)
    assert.equal(cRow.lat, null)
    assert.notEqual(cRow.pin_from, cRow.map_url) // still "to look up"
    busy = false
    const again = await ensurePins([a, b, c], 150, fake)
    assert.deepEqual([again.checked, again.found, calls], [1, 1, 3])
  })

  test('route order is set by hand and keeps drops with no food in their places; shop orders wait off-route until placed', async () => {
    const day = addDays(today, 2)
    const ra = (await request(app).post('/api/admin/community/routes').set(owner()).send({ name: 'Plan A', defaultRunnerId: id.prem })).body.data.id
    const rb = (await request(app).post('/api/admin/community/routes').set(owner()).send({ name: 'Plan B' })).body.data.id
    const mk = async (name: string, lat: number, routeId: string, rules: any[]) => {
      const r = await request(app).post('/api/admin/community/spots').set(owner()).send({
        name, area: 'Hebbal', routeId, itemId: id.classic, pricePaise: 3500, mapUrl: `https://www.google.com/maps/place/${encodeURIComponent(name)}/@${lat},77.6,17z`,
        schedule: { startDate: today, rules },
      })
      assert.equal(r.status, 201, JSON.stringify(r.body))
      return r.body.data.id as string
    }
    const far = await mk('Far', 13.04, ra, [{ kind: 'DAILY', kg: 2 }])
    const none = await mk('Nothing today', 13.02, ra, [])
    const near = await mk('Near', 13.01, ra, [{ kind: 'DAILY', kg: 3 }])
    const mid = await mk('Mid', 13.03, ra, [{ kind: 'DAILY', kg: 1 }])
    const other = await mk('Other road', 12.5, rb, [{ kind: 'DAILY', kg: 1 }])
    await request(app).put('/api/admin/community/kitchen').set(owner()).send({ mapUrl: 'https://maps.google.com/?q=13.0,77.6' }).expect(200)
    const pins = (await request(app).post('/api/admin/community/pins').set(owner())).body.data
    assert.equal(pins.found, 5)
    // A shop order for the day: it stays off every route until the owner places it.
    const u = (await pool.query(`INSERT INTO users (name, email, password_hash, role) VALUES ('Shop Buyer', 'buyer@example.com', 'x', 'CUSTOMER') RETURNING id`)).rows[0].id
    const order = (await pool.query(
      `INSERT INTO orders (user_id, delivery_date, address, total_amount, paid_amount, payment_status, status) VALUES ($1, $2, $3, 25000, 0, 'UNSETTLED', 'CONFIRMED') RETURNING id`,
      [u, day, { line1: '1 Main Rd', city: 'Bengaluru', pin: '560024', phone: '9000000002', lat: 13.031, lng: 77.6 }],
    )).rows[0].id

    const r = (await request(app).get(`/api/admin/community/routes?date=${day}`).set(owner())).body.data
    assert.equal(r.kitchen.set, true)
    const shop = r.shop.find((x: any) => x.id === order)
    assert.equal(shop.routeId, null)
    assert.equal(shop.placed, false)
    assert.equal(r.spots.find((s: any) => s.id === none).monthKg, 0) // inactive this month
    assert.equal(r.spots.find((s: any) => s.id === far).pinned, true)

    // The owner sets Plan A's order by hand, with the shop stop right after Mid.
    await request(app).put(`/api/admin/community/routes/${ra}/order`).set(owner()).send({ date: day, keys: [near, mid, `order:${order}`, far] }).expect(204)
    const order2 = (await pool.query('SELECT name FROM cf_spots WHERE route_id = $1 ORDER BY drop_order', [ra])).rows.map((x) => x.name)
    assert.deepEqual(order2, ['Near', 'Nothing today', 'Mid', 'Far']) // "Nothing today" kept its place
    const placedNow = (await request(app).get(`/api/admin/community/routes?date=${day}`).set(owner())).body.data.shop.find((x: any) => x.id === order)
    assert.deepEqual([placedNow.routeId, placedNow.placed], [ra, true])
    // The route optimiser is gone.
    assert.equal((await request(app).get(`/api/admin/community/routes/${ra}/suggest?date=${day}`).set(owner())).status, 404)

    // The runner of Plan A sees the shop stop and can mark it delivered. Runners never handle money:
    // they see only that something is still to pay (no amount), and can't record a payment.
    const mine = (await request(app).get(`/api/admin/community/packing?date=${day}`).set(auth(t.prem))).body.data
    const stop = mine.shop.find((x: any) => x.id === order)
    assert.ok(stop, 'shop stop on the runner list')
    assert.equal(stop.amountDue, 1)
    assert.equal(stop.totalAmount, 0)
    assert.equal((await request(app).get(`/api/admin/community/packing?date=${day}`).set(owner())).body.data.shop.find((x: any) => x.id === order).amountDue, 25000)
    assert.equal((await request(app).get(`/api/admin/community/packing?date=${day}`).set(auth(t.yuvraj))).body.data.shop.length, 0)
    await addPhoto('order', order, day)
    const cash = await request(app).patch(`/api/admin/orders/${order}`).set(auth(t.prem)).send({ status: 'DELIVERED', paidAmount: 25000, paymentMethod: 'CASH' })
    assert.equal(cash.status, 403)
    assert.equal((await pool.query('SELECT paid_amount FROM orders WHERE id = $1', [order])).rows[0].paid_amount, 0)
    // Another runner can't mark it: it isn't on their run.
    assert.equal((await request(app).patch(`/api/admin/orders/${order}`).set(auth(t.yuvraj)).send({ status: 'DELIVERED' })).status, 403)
    const done = await request(app).patch(`/api/admin/orders/${order}`).set(auth(t.prem)).send({ status: 'DELIVERED' })
    assert.equal(done.status, 200, JSON.stringify(done.body))
    assert.equal((await request(app).patch(`/api/admin/orders/${order}`).set(auth(t.prem)).send({ status: 'CANCELLED' })).status, 403)

    // The owner moves the shop stop to Plan B.
    await request(app).put('/api/admin/community/shop-stops').set(owner()).send({ date: day, kind: 'order', id: order, routeId: rb }).expect(204)
    const moved = (await request(app).get(`/api/admin/community/routes?date=${day}`).set(owner())).body.data.shop.find((x: any) => x.id === order)
    assert.equal(moved.routeId, rb)
    assert.equal(moved.placed, true)
    // The pick is kept for that customer: their next order, another day, goes on Plan B too.
    const day2 = addDays(day, 1)
    const order3 = (await pool.query(
      `INSERT INTO orders (user_id, delivery_date, address, total_amount, paid_amount, payment_status, status) VALUES ($1, $2, $3, 25000, 25000, 'SETTLED', 'CONFIRMED') RETURNING id`,
      [u, day2, { line1: '1 Main Rd', city: 'Bengaluru', pin: '560024', phone: '9000000002', lat: 13.031, lng: 77.6 }],
    )).rows[0].id
    const next = (await request(app).get(`/api/admin/community/routes?date=${day2}`).set(owner())).body.data.shop.find((x: any) => x.id === order3)
    assert.deepEqual([next.routeId, next.placed], [rb, true])
    // Put back on Plan A after Mid by the route order: it stays right after Mid on later days.
    await request(app).put(`/api/admin/community/routes/${ra}/order`).set(owner()).send({ date: day2, keys: [near, mid, `order:${order3}`, far] }).expect(204)
    const back = (await request(app).get(`/api/admin/community/routes?date=${day2}`).set(owner())).body.data
    const b3 = back.shop.find((x: any) => x.id === order3)
    assert.equal(b3.routeId, ra)
    assert.ok(b3.pos > back.spots.find((x: any) => x.id === mid).dropOrder && b3.pos < back.spots.find((x: any) => x.id === far).dropOrder)
    assert.ok(other)
    // A small scooter (4 kg a trip) splits Plan A's 6 kg into two trips with a reload in between.
    const k4 = await request(app).put('/api/admin/community/kitchen').set(owner()).send({ mapUrl: 'https://maps.google.com/?q=13.0,77.6', capacityKg: 4 })
    assert.equal(k4.body.data.capacityKg, 4)
    assert.equal(k4.body.data.set, true)
    const packed = (await request(app).get(`/api/admin/community/packing?date=${day}`).set(owner())).body.data
    assert.equal(packed.capacityKg, 4)
    const planA = packed.drops.filter((x: any) => x.routeId === ra)
    assert.equal(Math.max(...planA.map((x: any) => x.trip)), 2)
    for (const tr of [1, 2]) assert.ok(planA.filter((x: any) => x.trip === tr).reduce((n: number, x: any) => n + x.kg, 0) <= 4)
    assert.equal((await request(app).get(`/api/admin/community/packing.pdf?date=${day}`).set(owner())).status, 200)
  })
})

describe('full check (2026-12-16): edits keep what they leave out, amounts, dates and runners', () => {
  test('an edit that sends only some fields keeps the rest', async () => {
    const a = await request(app).post('/api/admin/community/accounts').set(owner()).send({ name: 'Keep Me', phone: '9000000009', notes: 'gate 2', deliveryChargePaise: 1000, openingBalancePaise: 2500 })
    assert.equal(a.status, 201)
    await request(app).patch(`/api/admin/community/accounts/${a.body.data.id}`).set(owner()).send({ isActive: false }).expect(204)
    const acc = (await pool.query('SELECT phone, notes, delivery_charge_paise, opening_balance_paise FROM cf_accounts WHERE id = $1', [a.body.data.id])).rows[0]
    assert.deepEqual(acc, { phone: '9000000009', notes: 'gate 2', delivery_charge_paise: 1000, opening_balance_paise: 2500 })
    // A spot switched off keeps its route, area and map link.
    const r = (await pool.query('SELECT route_id, area, map_url FROM cf_spots WHERE id = $1', [id.avipsa2])).rows[0]
    await request(app).patch(`/api/admin/community/spots/${id.avipsa2}`).set(owner()).send({ notes: 'ring the bell' }).expect(204)
    assert.deepEqual((await pool.query('SELECT route_id, area, map_url FROM cf_spots WHERE id = $1', [id.avipsa2])).rows[0], r)
    // A purchase with a total typed by hand keeps it when only the notes change.
    const ing = (await request(app).get('/api/admin/community/recipes').set(owner())).body.data.ingredients[0].id
    const p = (await request(app).post('/api/admin/community/purchases').set(owner()).send({ boughtOn: today, ingredientId: ing, qty: 2, ratePaise: 10000, totalPaise: 19500, supplier: 'Sri Ram' })).body.data.id
    await request(app).patch(`/api/admin/community/purchases/${p}`).set(owner()).send({ qty: 2, ratePaise: 10000, notes: 'discount' }).expect(204)
    assert.deepEqual((await pool.query('SELECT total_paise, supplier FROM cf_purchases WHERE id = $1', [p])).rows[0], { total_paise: 19500, supplier: 'Sri Ram' })
    // Changing the quantity works the total out again.
    await request(app).patch(`/api/admin/community/purchases/${p}`).set(owner()).send({ qty: 3 }).expect(204)
    assert.deepEqual((await pool.query('SELECT total_paise, rate_paise, supplier FROM cf_purchases WHERE id = $1', [p])).rows[0], { total_paise: 30000, rate_paise: 10000, supplier: 'Sri Ram' })
    await request(app).delete(`/api/admin/community/purchases/${p}`).set(owner()).expect(204)
  })

  test('amounts too big, far-off years and removed things get a plain message, not a crash', async () => {
    const big = await request(app).post('/api/admin/community/payments').set(owner()).send({ accountId: id.avipsa, month: cur, paidOn: today, amountPaise: 99999999999 })
    assert.equal(big.status, 400)
    assert.match(big.body.error.message, /too big/)
    const future = await request(app).post('/api/admin/community/payments').set(owner()).send({ accountId: id.avipsa, month: cur, paidOn: '2062-12-01', amountPaise: 100 })
    assert.equal(future.status, 400)
    assert.match(future.body.error.message, /future/)
    assert.equal((await request(app).get('/api/admin/community/dashboard?month=0026-12').set(owner())).status, 400)
    assert.equal((await request(app).patch(`/api/admin/community/spots/${id.avipsa1}`).set(owner()).send({ pricePaise: 1e12 })).status, 400)
    const ing = (await request(app).get('/api/admin/community/recipes').set(owner())).body.data.ingredients[0].id
    assert.equal((await request(app).post('/api/admin/community/purchases').set(owner()).send({ boughtOn: today, ingredientId: ing, qty: 100000, ratePaise: 100000000 })).status, 400)
    const item = (await items())[0].id
    assert.equal((await request(app).patch(`/api/admin/community/items/${item}`).set(owner()).send({ recipe: [{ ingredientId: 'gone', qty: 1 }] })).status, 400)
    assert.equal((await request(app).put('/api/admin/community/routes-order').set(owner()).send({ routes: [{ id: 'gone', spotIds: [] }] })).status, 400)
    assert.equal((await request(app).post('/api/admin/community/import').set(owner()).send({ month: cur, balances: [{ name: 'Avipsa', amountPaise: 1e12 }] })).status, 400)
  })

  test('only owners and community runners can be given a route or a drop', async () => {
    const cust = (await pool.query(`INSERT INTO users (name, email, password_hash, role) VALUES ('Buyer 2', 'buyer2@example.com', 'x', 'CUSTOMER') RETURNING id`)).rows[0].id
    const route = (await pool.query('SELECT route_id FROM cf_spots WHERE id = $1', [id.avipsa1])).rows[0].route_id
    assert.equal((await request(app).patch(`/api/admin/community/routes/${route}`).set(owner()).send({ defaultRunnerId: cust })).status, 400)
    assert.equal((await request(app).patch(`/api/admin/community/routes/${route}`).set(owner()).send({ defaultRunnerId: id.cook })).status, 400)
    assert.equal((await request(app).put('/api/admin/community/deliveries/runner').set(owner()).send({ date: today, spotIds: [id.avipsa1], runnerId: cust })).status, 400)
    assert.equal((await request(app).post('/api/admin/community/routes').set(owner()).send({ name: 'Ghost', defaultRunnerId: 'gone' })).status, 400)
  })

  test("a runner can't tick a drop for a later day", async () => {
    const tomorrow = addDays(today, 1)
    await addPhoto('cf', id.avipsa1, tomorrow)
    await request(app).post('/api/admin/community/packed').set(auth(t.packer)).send({ date: tomorrow, kind: 'cf', id: id.avipsa1, packed: true }).expect(204)
    const r = await request(app).post(`/api/admin/community/deliveries/${id.avipsa1}/${tomorrow}`).set(auth(t.packer)).send({ delivered: true })
    assert.equal(r.status, 400)
    assert.match(r.body.error.message, /later day/)
  })
})

describe('Veg Bowl: cooked on its own, never in the chicken vessels', () => {
  const day = addDays(today, 45)
  const production = async (d: string) => (await request(app).get(`/api/admin/community/production?date=${d}`).set(auth(t.cook))).body.data
  test('own batches, chicken vessels unchanged, both count in the day total and the bill price', async () => {
    const before = await production(day)
    assert.deepEqual(before.separate.map((x: any) => x.shortName), ['Basic'])
    const veg = (await items()).find((i) => i.shortName === 'Veg')
    assert.equal(veg.pricePaise, 4600)
    const s = await request(app).post('/api/admin/community/spots').set(owner()).send({
      name: 'Veg spot', itemId: veg.id, pricePaise: veg.pricePaise, schedule: { startDate: day, rules: [{ kind: 'DAILY', kg: 3 }] },
    })
    assert.equal(s.status, 201, JSON.stringify(s.body))
    const p = await production(day)
    assert.equal(p.total, cf.r2(before.total + 3))
    assert.deepEqual(p.vessels, before.vessels)
    p.separate = p.separate.filter((x: any) => !x.vessel)
    assert.equal(p.separate.length, 1)
    assert.deepEqual([p.separate[0].count, p.separate[0].kgEach], [1, 3])
    const of = (lines: any[], n: string) => lines.find((l) => l.name === n)?.qty
    assert.equal(of(p.separate[0].lines, 'Ghee'), 0.009)
    assert.equal(of(p.separate[0].lines, 'Masoor dal'), 0.25)
    assert.equal(of(p.separate[0].lines, 'Soya chunks'), undefined)
    assert.equal(of(p.dayTotal, 'Ghee'), 0.009)
    // Each side is rounded to a gram, so allow for that.
    assert.ok(Math.abs(of(p.dayTotal, 'Broken rice') - (of(before.dayTotal, 'Broken rice') ?? 0) - 0.18) < 0.0021)
    // More than one cooker load: equal batches.
    await request(app).put('/api/admin/community/calendar').set(owner()).send({ spotIds: [s.body.data.id], from: day, kg: 5 })
    const big = (await production(day)).separate.find((x: any) => !x.vessel)
    assert.deepEqual([big.count, big.kgEach], [2, 2.5])
    assert.equal(of(big.lines, 'Ghee'), cf.r3((0.009 * 2.5) / 3))
    assert.equal((await request(app).get(`/api/admin/community/production.pdf?date=${day}`).set(auth(t.cook))).status, 200)
  })
  test('ingredient cost matches the sheet, and the owner can edit how it is cooked', async () => {
    const recipes = async () => (await request(app).get('/api/admin/community/recipes').set(owner())).body.data.items.find((i: any) => i.code === 'VEG')
    const v = await recipes()
    assert.equal(v.costPerKgPaise, 2326) // sheet ₹23.38 with broken rice at ₹40; the app's shared rate is ₹38
    assert.equal(v.batchKg, 3)
    const patch = (b: object) => request(app).patch(`/api/admin/community/items/${v.id}`).set(owner()).send(b)
    assert.equal((await patch({ pricePaise: 6300 })).status, 204)
    assert.equal((await recipes()).batchKg, 3) // left alone when not sent
    assert.equal((await patch({ batchKg: null })).status, 204)
    assert.equal((await production(day)).separate.filter((x: any) => !x.vessel).length, 0)
    assert.equal((await patch({ batchKg: 3, pricePaise: 4600 })).status, 204)
  })
})

describe('one customer, several delivery spots', () => {
  const api = (path: string, body: object) => request(app).post(`/api/admin/community${path}`).set(owner()).send(body)
  const bill = async (name: string) => (await request(app).get(`/api/admin/community/bills?month=${cur}`).set(owner())).body.data.rows.find((r: any) => r.name === name)
  const spotRow = async (name: string) => (await pool.query('SELECT s.*, a.name AS bill FROM cf_spots s JOIN cf_accounts a ON a.id = s.account_id WHERE s.name = $1', [name])).rows[0]
  /** A customer with their own bill since last month: food every day, a balance brought in and a payment this month. */
  const customer = async (name: string, routeId: string, kg: number, opening: number, paid: number, phone = '9000000001') => {
    await request(app).delete(`/api/admin/community/months/${prev}/close`).set(owner())
    const s = await api('/spots', { newAccount: true, name, phone, routeId, itemId: id.classic, pricePaise: 3500, schedule: { startDate: cf.monthStart(prev), rules: [{ kind: 'DAILY', kg }] } })
    assert.equal(s.status, 201, JSON.stringify(s.body))
    const accountId = (await spotRow(name)).account_id as string
    await pool.query('UPDATE cf_accounts SET opening_month = $2, opening_balance_paise = $3 WHERE id = $1', [accountId, prev, opening])
    assert.equal((await api('/payments', { accountId, month: cur, paidOn: today, amountPaise: paid })).status, 201)
    return accountId
  }

  test('merge: one bill with both spots, payments and balances; routes stay; money owed is the same', async () => {
    const one = await customer('Merge 1', id.r0, 10, 5000, 100000)
    const two = await customer('Merge 2', id.r1, 2, -700, 20000, '9000000002')
    // Last month is closed, so its frozen bills have to be joined too.
    assert.equal((await api(`/months/${prev}/close`, {})).status, 204)
    const [a, b] = [await bill('Merge 1'), await bill('Merge 2')]
    const r = await api(`/accounts/${one}/merge`, { fromId: two, name: 'Merge' })
    assert.equal(r.status, 204, JSON.stringify(r.body))
    const m = await bill('Merge')
    assert.equal(m.balancePaise, a.balancePaise + b.balancePaise)
    assert.equal(m.bill.totalPaise, a.bill.totalPaise + b.bill.totalPaise)
    assert.equal(m.broughtForwardPaise, a.broughtForwardPaise + b.broughtForwardPaise)
    assert.equal(m.receivedPaise, 120000)
    assert.deepEqual(m.bill.lines.map((l: any) => l.spot).sort(), ['Merge 1', 'Merge 2'])
    assert.equal(await bill('Merge 2'), undefined)
    assert.match(m.reminder, new RegExp(`${cf.daysInMonth(cur)} days`)) // both spots every day: a month of days, not two
    const [s1, s2] = [await spotRow('Merge 1'), await spotRow('Merge 2')]
    assert.equal(s1.route_id, id.r0)
    assert.equal(s2.route_id, id.r1)
    assert.equal(s2.phone, '9000000002')
    assert.equal((await pool.query('SELECT lines FROM cf_bills WHERE account_id = $1 AND month = $2', [one, prev])).rows[0].lines.length, 2)
  })

  test('merge: a switched-off customer keeps its spot off; bad picks change nothing', async () => {
    const on = await customer('Join 1', id.r0, 3, 0, 1000)
    const off = await customer('Join 2', id.r1, 4, 0, 1000)
    assert.equal((await api(`/accounts/${on}/merge`, { fromId: on, name: 'Join' })).status, 400)
    assert.equal((await api(`/accounts/${on}/merge`, { fromId: off, name: 'Merge' })).status, 409)
    await pool.query('UPDATE cf_accounts SET delivery_charge_paise = 1000 WHERE id = $1', [off])
    assert.equal((await api(`/accounts/${on}/merge`, { fromId: off, name: 'Join' })).status, 409)
    assert.equal((await spotRow('Join 2')).bill, 'Join 2')
    await pool.query('UPDATE cf_accounts SET delivery_charge_paise = 0 WHERE id = $1', [off])
    await request(app).patch(`/api/admin/community/accounts/${off}`).set(owner()).send({ isActive: false })
    assert.equal((await api(`/accounts/${off}/merge`, { fromId: on, name: 'Join' })).status, 409)
    assert.equal((await request(app).post(`/api/admin/community/accounts/${on}/merge`).set(auth(t.packer)).send({ fromId: off, name: 'Join' })).status, 403)
    const r = await api(`/accounts/${on}/merge`, { fromId: off, name: 'Join' })
    assert.equal(r.status, 204, JSON.stringify(r.body))
    assert.equal((await spotRow('Join 1')).is_active, true)
    assert.equal((await spotRow('Join 2')).is_active, false)
    assert.equal((await spotRow('Join 2')).off_from, today)
  })

  test('import: Bill To puts new rows on one bill, adds their balances, and reports a row on another bill', async () => {
    const row = (name: string, billTo: string, route: string) => ({ name, billTo, item: 'Classic Chicken Bowl', route, pricePaise: 3500, days: [1] })
    const body = {
      month: cur, rows: [row('Two 1', 'Two', 'Route 0'), row('Two 2', 'Two', 'Route 1'), row('Join 1', 'Someone', 'Route 0')],
      balances: [{ name: 'Two 1', amountPaise: 100 }, { name: 'Two 2', amountPaise: 50 }], payments: [{ name: 'Two', paidOn: today, amountPaise: 200 }],
    }
    const r = await api('/import', body)
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.deepEqual(r.body.data.otherBill, ['Join 1 (sheet: Someone, app: Join)'])
    assert.equal((await spotRow('Join 1')).bill, 'Join')
    const b = await bill('Two')
    assert.equal(b.spots, 2)
    assert.equal(b.broughtForwardPaise, 150)
    assert.equal(b.receivedPaise, 200)
  })
})
