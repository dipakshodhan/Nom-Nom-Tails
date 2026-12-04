// Security hardening: image uploads must be real images, uploaded files can't run as pages,
// tokens only use HS256, and one account's password can't be guessed many times.
// Run with TEST_DATABASE_URL=postgres://... npm test (the database is wiped first).
process.env.NODE_ENV = 'test'
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/nomnom_test'
process.env.UPLOAD_DIR = '/tmp/nomnom-test-uploads'
process.env.PUBLIC_URL = 'https://api.example.test'
process.env.CORS_ORIGINS = 'https://nomnomtails.in'

import assert from 'node:assert/strict'
import { existsSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'
import jwt from 'jsonwebtoken'
import request from 'supertest'

const { pool } = await import('../src/db.js')
const { migrate } = await import('../src/migrate.js')
const { createApp } = await import('../src/app.js')
const { hashPassword } = await import('../src/auth.js')
const { sniffImage } = await import('../src/imageType.js')

const app = createApp()
const auth = (t: string) => ({ Authorization: `Bearer ${t}` })
const login = (email: string, password: string) => request(app).post('/api/auth/login').send({ email, password })

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)])
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40)])
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 '), Buffer.alloc(30)])
const AVIF = Buffer.concat([Buffer.from([0, 0, 0, 0x1c]), Buffer.from('ftypavif'), Buffer.alloc(4), Buffer.from('avifmif1miaf'), Buffer.alloc(20)])
const HTML = Buffer.from('<html><script>alert(document.domain)</script></html>')

let owner = ''
let ownerId = ''
let customerId = ''

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await migrate(() => {})
  ownerId = (
    await pool.query(`INSERT INTO users (name, email, password_hash, role, is_super_admin) VALUES ('Owner', 'owner@example.com', $1, 'ADMIN', TRUE) RETURNING id`, [
      await hashPassword('owner-password'),
    ])
  ).rows[0].id
  owner = (await login('owner@example.com', 'owner-password')).body.data.token
  const c = await request(app).post('/api/auth/register').send({ name: 'Asha', email: 'asha@example.com', password: 'kindness123' })
  customerId = c.body.data.user.id
})

after(() => pool.end())

describe('image uploads', () => {
  test('recognises real image bytes', () => {
    assert.equal(sniffImage(PNG), '.png')
    assert.equal(sniffImage(JPG), '.jpg')
    assert.equal(sniffImage(WEBP), '.webp')
    assert.equal(sniffImage(AVIF), '.avif')
    assert.equal(sniffImage(Buffer.from('GIF89a......')), '.gif')
    assert.equal(sniffImage(HTML), null)
    assert.equal(sniffImage(Buffer.alloc(0)), null)
  })

  test('a web page sent as an image is refused and not kept', async () => {
    const dir = path.join('/tmp/nomnom-test-uploads', 'uploads')
    const before = existsSync(dir) ? readdirSync(dir).length : 0
    const res = await request(app).post('/api/admin/uploads').set(auth(owner)).attach('file', HTML, { filename: 'page.html', contentType: 'image/png' })
    assert.equal(res.status, 400)
    assert.equal(readdirSync(dir).length, before)
  })

  test('a real image is saved with the extension of its real type', async () => {
    const res = await request(app).post('/api/admin/uploads').set(auth(owner)).attach('file', PNG, { filename: 'photo.html', contentType: 'image/png' })
    assert.equal(res.status, 201, JSON.stringify(res.body))
    assert.match(res.body.data.path, /^\/storage\/uploads\/\d+-[0-9a-f]{12}\.png$/)
    const served = await request(app).get(res.body.data.path)
    assert.equal(served.status, 200)
    assert.match(served.headers['content-type'], /^image\/png/)
    assert.equal(served.headers['x-content-type-options'], 'nosniff')
    assert.match(served.headers['content-security-policy'], /sandbox/)
  })

  test('customers cannot upload', async () => {
    const c = (await login('asha@example.com', 'kindness123')).body.data.token
    const res = await request(app).post('/api/admin/uploads').set(auth(c)).attach('file', PNG, { filename: 'a.png', contentType: 'image/png' })
    assert.equal(res.status, 403)
  })
})

describe('sign-in tokens', () => {
  test('a token signed with another algorithm is refused', async () => {
    const forged = jwt.sign({ sub: ownerId, sv: 0 }, 'dev-only-secret-change-me', { algorithm: 'HS512' })
    assert.equal((await request(app).get('/api/me').set(auth(forged))).status, 401)
    const unsigned = jwt.sign({ sub: ownerId, sv: 0 }, '', { algorithm: 'none' } as jwt.SignOptions)
    assert.equal((await request(app).get('/api/me').set(auth(unsigned))).status, 401)
  })

  test('a customer cannot open the admin API or another customer\'s data', async () => {
    const c = (await login('asha@example.com', 'kindness123')).body.data.token
    assert.equal((await request(app).get('/api/admin/orders').set(auth(c))).status, 403)
    assert.equal((await request(app).get(`/api/admin/users/${customerId}`).set(auth(c))).status, 403)
  })
})

describe('password guessing', () => {
  test('ten wrong passwords pause that account, and the right one then waits too', async () => {
    await request(app).post('/api/auth/register').send({ name: 'Ravi', email: 'ravi@example.com', password: 'right-password' })
    for (let i = 0; i < 10; i++) assert.equal((await login('ravi@example.com', `wrong-${i}`)).status, 401)
    const blocked = await login('ravi@example.com', 'right-password')
    assert.equal(blocked.status, 429)
    // Other accounts are not affected.
    assert.equal((await login('asha@example.com', 'kindness123')).status, 200)
  })

  test('a correct password clears earlier mistakes', async () => {
    for (let i = 0; i < 5; i++) await login('owner@example.com', 'nope')
    assert.equal((await login('owner@example.com', 'owner-password')).status, 200)
    for (let i = 0; i < 5; i++) await login('owner@example.com', 'nope')
    assert.equal((await login('owner@example.com', 'owner-password')).status, 200)
  })
})
