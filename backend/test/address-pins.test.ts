// GPS pins on saved addresses: a stale pin is dropped when the street changes, pinning doesn't move
// meal plan deliveries to another address, and a new pin reaches orders not yet delivered.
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

const app = createApp()
const auth = (t: string) => ({ Authorization: `Bearer ${t}` })
let customer = ''
let other = ''

const home = { type: 'HOME', fullName: 'Ravi', phone: '9876543210', line1: 'No 5, 13th Cross', line2: '6th Main', city: 'Bengaluru', state: 'Karnataka', pin: '560003' }
const work = { ...home, type: 'WORK', line1: 'Office 2, MG Road', pin: '560001' }

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await migrate(() => {})
  customer = (await request(app).post('/api/auth/register').send({ name: 'Ravi', email: 'ravi@example.com', password: 'kindness123' })).body.data.token
  other = (await request(app).post('/api/auth/register').send({ name: 'Asha', email: 'asha@example.com', password: 'kindness123' })).body.data.token
})

after(() => pool.end())

describe('address GPS pins', () => {
  test('changing the street drops the old pin; moving with a fresh pin keeps it', async () => {
    const a = (await request(app).post('/api/me/addresses').set(auth(customer)).send({ ...home, lat: 12.99, lng: 77.57 })).body.data
    assert.equal(a.lat, 12.99)
    const moved = await request(app).patch(`/api/me/addresses/${a.id}`).set(auth(customer)).send({ ...home, line1: 'No 9, 2nd Cross', lat: 12.99, lng: 77.57 })
    assert.equal(moved.status, 200)
    assert.equal(moved.body.data.lat, null)
    assert.equal(moved.body.data.lng, null)
    const repinned = await request(app).patch(`/api/me/addresses/${a.id}`).set(auth(customer)).send({ ...home, line1: 'No 1, 4th Cross', lat: 13.01, lng: 77.6 })
    assert.equal(repinned.body.data.lat, 13.01)
    // A name or phone change keeps the pin.
    const renamed = await request(app).patch(`/api/me/addresses/${a.id}`).set(auth(customer)).send({ fullName: 'Ravi K' })
    assert.equal(renamed.body.data.lat, 13.01)
  })

  test('pinning an older address does not make it the meal plan delivery address', async () => {
    const first = (await request(app).post('/api/me/addresses').set(auth(other)).send(work)).body.data
    await new Promise((r) => setTimeout(r, 20))
    const latest = (await request(app).post('/api/me/addresses').set(auth(other)).send(home)).body.data
    const pinned = await request(app).patch(`/api/me/addresses/${first.id}`).set(auth(other)).send({ lat: 12.97, lng: 77.6 })
    assert.equal(pinned.status, 200)
    assert.equal(pinned.body.data.lat, 12.97)
    const top = (await pool.query('SELECT id FROM addresses WHERE user_id = (SELECT user_id FROM addresses WHERE id = $1) ORDER BY updated_at DESC LIMIT 1', [first.id])).rows[0]
    assert.equal(top.id, latest.id)
  })

  test('a new pin reaches undelivered orders to the same address, not delivered ones', async () => {
    const a = (await request(app).post('/api/me/addresses').set(auth(other)).send({ ...home, line1: 'No 7, 8th Cross' })).body.data
    const userId = (await pool.query('SELECT user_id FROM addresses WHERE id = $1', [a.id])).rows[0].user_id
    const copy = { line1: a.line1, line2: a.line2, city: a.city, state: a.state, pin: a.pin, lat: null, lng: null }
    const mk = async (status: string) =>
      (
        await pool.query(
          `INSERT INTO orders (user_id, delivery_date, address_id, address, total_amount, status) VALUES ($1, CURRENT_DATE + 1, $2, $3, 100, $4) RETURNING id`,
          [userId, a.id, copy, status],
        )
      ).rows[0].id
    const pending = await mk('PENDING')
    const delivered = await mk('DELIVERED')
    await request(app).patch(`/api/me/addresses/${a.id}`).set(auth(other)).send({ lat: 12.95, lng: 77.55 })
    const rows = (await pool.query('SELECT id, address FROM orders WHERE id = ANY($1)', [[pending, delivered]])).rows
    assert.equal(rows.find((r) => r.id === pending).address.lat, 12.95)
    assert.equal(rows.find((r) => r.id === delivered).address.lat, null)
    // Moving to another flat in the same building (line2 only), then pinning, leaves the old flat's order alone.
    await request(app).patch(`/api/me/addresses/${a.id}`).set(auth(other)).send({ line2: 'Flat 4B' })
    await request(app).patch(`/api/me/addresses/${a.id}`).set(auth(other)).send({ lat: 12.9, lng: 77.5 })
    const old = (await pool.query('SELECT address FROM orders WHERE id = $1', [pending])).rows[0]
    assert.equal(old.address.lat, 12.95)
  })

  test('another customer cannot edit the address', async () => {
    const a = (await request(app).post('/api/me/addresses').set(auth(customer)).send(work)).body.data
    const r = await request(app).patch(`/api/me/addresses/${a.id}`).set(auth(other)).send({ lat: 1, lng: 1 })
    assert.equal(r.status, 404)
  })
})
