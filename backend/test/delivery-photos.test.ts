// Delivery proof: a photo at each stop before Delivered, kept 30 days; packed ticks shared so a route opens when packed.
// Run with TEST_DATABASE_URL=postgres://... npm test (the database is wiped first).
process.env.NODE_ENV = 'test'
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/nomnom_test'
process.env.UPLOAD_DIR = '/tmp/nomnom-test-uploads'
process.env.PUBLIC_URL = 'https://api.example.test'
process.env.CORS_ORIGINS = 'https://nomnomtails.in'

import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'
import request from 'supertest'

const { pool } = await import('../src/db.js')
const { migrate } = await import('../src/migrate.js')
const { createApp } = await import('../src/app.js')
const { hashPassword } = await import('../src/auth.js')
const { addDays, todayIST } = await import('../src/dates.js')
const { prunePhotos } = await import('../src/routes/adminPhotos.js')

const app = createApp()
const today = todayIST()
const auth = (t: string) => ({ Authorization: `Bearer ${t}` })
const login = async (email: string) => (await request(app).post('/api/auth/login').send({ email, password: 'staff-pass-1' })).body.data.token as string
const tokens: Record<string, string> = {}
const ids: Record<string, string> = {}
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)])
const snap = (who: string, ref: string, file: Buffer = JPEG, kind = 'cf') =>
  request(app).post('/api/admin/delivery-photos').set(auth(tokens[who]))
    .field('kind', kind).field('ref', ref).field('date', today)
    .attach('file', file, { filename: 'photo.jpg', contentType: 'image/jpeg' })
const tick = (who: string, spot: string, delivered = true) =>
  request(app).post(`/api/admin/community/deliveries/${spot}/${today}`).set(auth(tokens[who])).send({ delivered })
const pack = (who: string, id: string, packed = true) =>
  request(app).post('/api/admin/community/packed').set(auth(tokens[who])).send({ date: today, kind: 'cf', id, packed })
const packing = async (who: string) => (await request(app).get(`/api/admin/community/packing?date=${today}`).set(auth(tokens[who]))).body.data

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await migrate(() => {})
  await pool.query(`INSERT INTO users (name, email, password_hash, role, is_super_admin) VALUES ('Owner', 'owner@example.com', $1, 'ADMIN', TRUE)`, [
    await hashPassword('staff-pass-1'),
  ])
  tokens.owner = await login('owner@example.com')
  for (const [key, access] of [
    ['ravi', ['cf_delivery']],
    ['sunil', ['cf_delivery']],
    ['packer', ['cf_packing']],
    ['cook', ['kitchen']],
  ] as const) {
    const res = await request(app).post('/api/admin/staff').set(auth(tokens.owner)).send({ name: key, email: `${key}@example.com`, password: 'staff-pass-1', access })
    ids[key] = res.body.data.id
    tokens[key] = await login(`${key}@example.com`)
  }
  const owner = auth(tokens.owner)
  const route = (await request(app).post('/api/admin/community/routes').set(owner).send({ name: 'Route 1', defaultRunnerId: ids.ravi })).body.data.id
  const item = (await request(app).get('/api/admin/community/feeders').set(owner)).body.data.items[0].id
  for (const name of ['Ejipura gate', 'Forum lane']) {
    const spot = await request(app).post('/api/admin/community/spots').set(owner).send({
      name, area: 'Koramangala', routeId: route, itemId: item, pricePaise: 3500,
      schedule: { startDate: today, rules: [{ kind: 'DAILY', kg: 6 }] },
    })
    assert.equal(spot.status, 201, JSON.stringify(spot.body))
    ids[name] = spot.body.data.id
  }
})

after(() => pool.end())

describe('delivery photos', () => {
  test('packed ticks are shared: the runner sees how many bags on the route are packed', async () => {
    assert.equal((await pack('ravi', ids['Ejipura gate'])).status, 403)
    assert.equal((await pack('packer', ids['Ejipura gate'])).status, 204)
    assert.equal((await pack('packer', ids['Ejipura gate'])).status, 204)
    let mine = await packing('ravi')
    assert.equal(mine.drops.find((d: any) => d.name === 'Ejipura gate').packed, true)
    assert.deepEqual(Object.values(mine.routePack), [{ done: 1, total: 2 }])
    assert.equal((await pack('packer', ids['Forum lane'])).status, 204)
    mine = await packing('ravi')
    assert.deepEqual(Object.values(mine.routePack), [{ done: 2, total: 2 }])
    // Un-ticking works too.
    assert.equal((await pack('packer', ids['Forum lane'], false)).status, 204)
    assert.deepEqual(Object.values((await packing('ravi')).routePack), [{ done: 1, total: 2 }])
  })

  test('staff need a photo before Delivered; only the runner of the drop can take it', async () => {
    const spot = ids['Ejipura gate']
    assert.equal((await tick('ravi', spot)).status, 400)
    assert.equal((await snap('sunil', spot)).status, 403)
    assert.equal((await snap('cook', spot)).status, 403)
    assert.equal((await snap('ravi', spot, Buffer.from('<html>not a photo</html>'))).status, 400)
    const first = await snap('ravi', spot)
    assert.equal(first.status, 201, JSON.stringify(first.body))
    // Taking it again replaces the photo (one per stop per day) and deletes the old file.
    const second = await snap('ravi', spot)
    assert.equal(second.status, 201)
    const rows = (await pool.query('SELECT id, file FROM delivery_photos')).rows
    assert.equal(rows.length, 1)
    assert.equal(rows[0].id, second.body.data.id)
    const files = (await import('node:fs')).readdirSync('/tmp/nomnom-test-uploads/delivery-photos')
    assert.ok(!files.some((f) => f.startsWith(first.body.data.id)))
    assert.equal((await tick('ravi', spot)).status, 204)
    const drop = (await packing('ravi')).drops.find((d: any) => d.spotId === spot)
    assert.equal(drop.photo.id, second.body.data.id)
    assert.ok(drop.deliveredAt)
  })

  test('the photo goes to the customer on WhatsApp: a public token link, and the send is noted', async () => {
    let drop = (await packing('ravi')).drops.find((d: any) => d.spotId === ids['Ejipura gate'])
    assert.ok(drop.photo.token && drop.photo.token.length >= 20)
    assert.equal(drop.photo.sentAt, null)
    const pub = await request(app).get(`/api/p/${drop.photo.token}`)
    assert.equal(pub.status, 200)
    assert.equal(pub.headers['content-type'], 'image/jpeg')
    assert.equal((await request(app).get('/api/p/not-a-real-token-at-all-xx')).status, 404)
    assert.equal((await request(app).post(`/api/admin/delivery-photos/${drop.photo.id}/sent`).set(auth(tokens.sunil))).status, 403)
    assert.equal((await request(app).post(`/api/admin/delivery-photos/${drop.photo.id}/sent`).set(auth(tokens.cook))).status, 403)
    assert.equal((await request(app).post(`/api/admin/delivery-photos/${drop.photo.id}/sent`).set(auth(tokens.ravi))).status, 204)
    drop = (await packing('ravi')).drops.find((d: any) => d.spotId === ids['Ejipura gate'])
    assert.ok(drop.photo.sentAt)
    // Taking the photo again (after undoing Delivered) gives a new link that must be sent again; the old link stops working.
    const old = drop.photo.token
    assert.equal((await tick('ravi', ids['Ejipura gate'], false)).status, 204)
    assert.equal((await snap('ravi', ids['Ejipura gate'])).status, 201)
    drop = (await packing('ravi')).drops.find((d: any) => d.spotId === ids['Ejipura gate'])
    assert.notEqual(drop.photo.token, old)
    assert.equal(drop.photo.sentAt, null)
    assert.equal((await request(app).get(`/api/p/${old}`)).status, 404)
  })

  test('a bag packed at one kg must be packed again when the kg changes', async () => {
    const spot = ids['Forum lane']
    const packAt = (kg: number) => request(app).post('/api/admin/community/packed').set(auth(tokens.packer)).send({ date: today, kind: 'cf', id: spot, packed: true, kg })
    assert.equal((await packAt(6)).status, 204)
    let drop = (await packing('packer')).drops.find((d: any) => d.spotId === spot)
    assert.equal(drop.packed, true)
    assert.equal(drop.repack, null)
    assert.equal((await packAt(4)).status, 204)
    drop = (await packing('packer')).drops.find((d: any) => d.spotId === spot)
    assert.equal(drop.packed, false)
    assert.deepEqual(drop.repack, { kg: 4 })
    assert.deepEqual(Object.values((await packing('ravi')).routePack), [{ done: 1, total: 2 }])
    assert.equal((await packAt(6)).status, 204)
    assert.deepEqual(Object.values((await packing('ravi')).routePack), [{ done: 2, total: 2 }])
  })

  test('the server holds Delivered until the bag is packed at today\'s kg and the photo is sent on WhatsApp', async () => {
    const owner = auth(tokens.owner)
    const route = (await request(app).get('/api/admin/community/routes').set(owner)).body.data
    const item = (await request(app).get('/api/admin/community/feeders').set(owner)).body.data.items[0].id
    const spot = (await request(app).post('/api/admin/community/spots').set(owner).send({
      name: 'Koramangala park', area: 'Koramangala', routeId: route.routes?.[0]?.id ?? null, itemId: item, pricePaise: 3500, phone: '9876543210',
      schedule: { startDate: today, rules: [{ kind: 'DAILY', kg: 5 }] },
    })).body.data.id
    await request(app).put('/api/admin/community/deliveries/runner').set(owner).send({ date: today, spotIds: [spot], runnerId: ids.ravi }).expect(204)
    const packAt = (kg: number) => request(app).post('/api/admin/community/packed').set(auth(tokens.packer)).send({ date: today, kind: 'cf', id: spot, packed: true, kg })
    assert.equal((await packAt(3)).status, 204)
    assert.equal((await snap('ravi', spot)).status, 201)
    const t1 = await tick('ravi', spot)
    assert.equal(t1.status, 400)
    assert.match(t1.body.error.message, /not packed/)
    assert.equal((await packAt(5)).status, 204)
    const t2 = await tick('ravi', spot)
    assert.equal(t2.status, 400)
    assert.match(t2.body.error.message, /WhatsApp/)
    const photo = (await packing('ravi')).drops.find((d: any) => d.spotId === spot).photo
    assert.equal((await request(app).post(`/api/admin/delivery-photos/${photo.id}/sent`).set(auth(tokens.ravi))).status, 204)
    assert.equal((await tick('ravi', spot)).status, 204)
    // Once Delivered the customer has the link: a new photo would break it, so staff can't retake.
    const retake = await snap('ravi', spot)
    assert.equal(retake.status, 400)
    assert.match(retake.body.error.message, /already marked Delivered/)
  })

  test("staff can't photograph a later day's stop, or mark another login's photo as sent", async () => {
    const ahead = await request(app).post('/api/admin/delivery-photos').set(auth(tokens.ravi))
      .field('kind', 'cf').field('ref', ids['Forum lane']).field('date', addDays(today, 1))
      .attach('file', JPEG, { filename: 'photo.jpg', contentType: 'image/jpeg' })
    assert.equal(ahead.status, 400)
    assert.match(ahead.body.error.message, /delivery day/)
    // The packer may photograph a drop, but only the login that took a photo marks it sent.
    assert.equal((await snap('packer', ids['Forum lane'])).status, 201)
    const photo = (await packing('owner')).drops.find((d: any) => d.spotId === ids['Forum lane']).photo
    assert.equal((await request(app).post(`/api/admin/delivery-photos/${photo.id}/sent`).set(auth(tokens.ravi))).status, 403)
    assert.equal((await request(app).post(`/api/admin/delivery-photos/${photo.id}/sent`).set(auth(tokens.packer))).status, 204)
  })

  test('the owner can tick Delivered without a photo', async () => {
    assert.equal((await tick('owner', ids['Forum lane'])).status, 204)
  })

  test('office staff with the Orders section can still mark an order delivered from the Orders page', async () => {
    const { requirePhoto } = await import('../src/routes/adminPhotos.js')
    const req = (access: string[]) => ({ user: { role: 'STAFF', staff_access: access } }) as any
    await requirePhoto(req(['orders']), 'order', 'no-photo', null)
    await assert.rejects(requirePhoto(req(['delivery']), 'order', 'no-photo', null), /Take a photo/)
    await assert.rejects(requirePhoto(req(['orders']), 'subscription', 'no-photo', today), /Take a photo/)
  })

  test('photos are private: signed-in delivery logins only, never on the public storage link', async () => {
    const row = (await pool.query('SELECT id, file FROM delivery_photos')).rows[0]
    const get = (t?: string) => (t ? request(app).get(`/api/admin/delivery-photos/${row.id}`).set(auth(t)) : request(app).get(`/api/admin/delivery-photos/${row.id}`))
    const res = await get(tokens.owner)
    assert.equal(res.status, 200)
    assert.equal(res.headers['content-type'], 'image/jpeg')
    assert.match(res.headers['cache-control'], /private/)
    assert.equal((await get(tokens.ravi)).status, 200)
    assert.equal((await get(tokens.packer)).status, 200)
    assert.equal((await get(tokens.cook)).status, 403)
    assert.equal((await get()).status, 401)
    assert.equal((await request(app).get(`/storage/delivery-photos/${row.file}`)).status, 404)
  })

  test('photos are deleted after 30 days', async () => {
    const row = (await pool.query('SELECT id, file FROM delivery_photos')).rows[0]
    const file = path.join('/tmp/nomnom-test-uploads/delivery-photos', row.file)
    assert.ok(existsSync(file))
    await pool.query(`UPDATE delivery_photos SET taken_at = now() - interval '29 days'`)
    assert.equal(await prunePhotos(), 0)
    const all = (await pool.query('SELECT count(*)::int AS n FROM delivery_photos')).rows[0].n
    await pool.query(`UPDATE delivery_photos SET taken_at = now() - interval '31 days'`)
    assert.equal(await prunePhotos(), all)
    assert.ok(!existsSync(file))
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM delivery_photos')).rows[0].n, 0)
    assert.equal((await request(app).get(`/api/admin/delivery-photos/${row.id}`).set(auth(tokens.owner))).status, 404)
  })
})
