// Runner live location: a runner's phone sends where they are, ticked drops are noted, only the owner sees the map.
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

const app = createApp()
const auth = (t: string) => ({ Authorization: `Bearer ${t}` })
const login = async (email: string) => (await request(app).post('/api/auth/login').send({ email, password: 'staff-pass-1' })).body.data.token as string
const tokens: Record<string, string> = {}
const ids: Record<string, string> = {}

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await migrate(() => {})
  await pool.query(`INSERT INTO users (name, email, password_hash, role, is_super_admin) VALUES ('Owner', 'owner@example.com', $1, 'ADMIN', TRUE)`, [
    await hashPassword('staff-pass-1'),
  ])
  tokens.owner = await login('owner@example.com')
  for (const [key, access] of [
    ['ravi', ['cf_delivery']],
    ['manju', ['delivery']],
    ['cook', ['kitchen']],
  ] as const) {
    const res = await request(app).post('/api/admin/staff').set(auth(tokens.owner)).send({ name: key, email: `${key}@example.com`, password: 'staff-pass-1', access })
    ids[key] = res.body.data.id
    tokens[key] = await login(`${key}@example.com`)
  }
})

after(() => pool.end())

describe('runner location', () => {
  test('runners send their spot; kitchen staff and customers cannot', async () => {
    const send = (who: string, body: object) => request(app).post('/api/admin/location').set(auth(tokens[who])).send(body)
    assert.equal((await send('ravi', { lat: 13.0358, lng: 77.6293, accuracy: 18.4 })).status, 204)
    assert.equal((await send('manju', { lat: 12.9352, lng: 77.6245 })).status, 204)
    assert.equal((await send('cook', { lat: 12.9, lng: 77.6 })).status, 403)
    assert.equal((await send('ravi', { lat: 123, lng: 77.6 })).status, 400)
    // A second spot within 20 seconds moves the pin but doesn't add a trail point.
    assert.equal((await send('ravi', { lat: 13.036, lng: 77.6301, accuracy: 18.4 })).status, 204)
    const trail = await pool.query('SELECT count(*)::int AS n FROM staff_track WHERE user_id = $1', [ids.ravi])
    assert.equal(trail.rows[0].n, 1)
  })

  test('only the owner sees the map', async () => {
    assert.equal((await request(app).get('/api/admin/runners').set(auth(tokens.ravi))).status, 403)
    const res = await request(app).get('/api/admin/runners').set(auth(tokens.owner))
    assert.equal(res.status, 200)
    const names = res.body.data.runners.map((r: any) => r.name)
    assert.deepEqual(names.sort(), ['manju', 'ravi'])
    const ravi = res.body.data.runners.find((r: any) => r.name === 'ravi')
    assert.equal(ravi.sharing, true)
    assert.equal(ravi.position.lat, 13.036)
    assert.equal(ravi.position.accuracy, 18)
    assert.equal(ravi.position.minutesAgo, 0)
  })

  test('a ticked community drop is noted with where the runner was', async () => {
    const owner = auth(tokens.owner)
    const route = (await request(app).post('/api/admin/community/routes').set(owner).send({ name: 'Route 1', defaultRunnerId: ids.ravi })).body.data.id
    const item = (await request(app).get('/api/admin/community/feeders').set(owner)).body.data.items[0].id
    const spot = await request(app).post('/api/admin/community/spots').set(owner).send({
      name: 'Ejipura gate', area: 'Ejipura', routeId: route, itemId: item, pricePaise: 3500,
      schedule: { startDate: todayIST(), rules: [{ kind: 'DAILY', kg: 8 }] },
    })
    assert.equal(spot.status, 201, JSON.stringify(spot.body))
    // Staff photograph the drop before ticking it delivered.
    const photo = await request(app).post('/api/admin/delivery-photos').set(auth(tokens.ravi))
      .field('kind', 'cf').field('ref', spot.body.data.id).field('date', todayIST())
      .attach('file', Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(60)]), { filename: 'photo.jpg', contentType: 'image/jpeg' })
    assert.equal(photo.status, 201, JSON.stringify(photo.body))
    await request(app).post('/api/admin/community/packed').set(owner).send({ date: todayIST(), kind: 'cf', id: spot.body.data.id, packed: true }).expect(204)
    const tick = await request(app).post(`/api/admin/community/deliveries/${spot.body.data.id}/${todayIST()}`).set(auth(tokens.ravi)).send({ delivered: true })
    assert.equal(tick.status, 204)
    // A repeated tap (or retry) is not a second drop.
    const again = await request(app).post(`/api/admin/community/deliveries/${spot.body.data.id}/${todayIST()}`).set(auth(tokens.ravi)).send({ delivered: true })
    assert.equal(again.status, 204)
    const ravi = (await request(app).get('/api/admin/runners').set(owner)).body.data.runners.find((r: any) => r.name === 'ravi')
    assert.equal(ravi.drops.length, 1)
    assert.equal(ravi.drops[0].name, 'Ejipura gate')
    assert.equal(ravi.drops[0].lat, 13.036)
  })

  test('stop sharing keeps the last spot, marked as stopped', async () => {
    assert.equal((await request(app).post('/api/admin/location/stop').set(auth(tokens.ravi))).status, 204)
    const ravi = (await request(app).get('/api/admin/runners').set(auth(tokens.owner))).body.data.runners.find((r: any) => r.name === 'ravi')
    assert.equal(ravi.sharing, false)
    assert.equal(ravi.position.lat, 13.036)
  })
})
