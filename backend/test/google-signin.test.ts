// "Sign in with Google": off without GOOGLE_CLIENT_ID; with it, a valid Google ID token signs in an
// existing customer by email or creates a new one; bad tokens and admin accounts are refused.
// Run with TEST_DATABASE_URL=postgres://... npm test (the database is wiped first).
process.env.NODE_ENV = 'test'
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/nomnom_test'
process.env.UPLOAD_DIR = '/tmp/nomnom-test-uploads'
process.env.PUBLIC_URL = 'https://api.example.test'
process.env.CORS_ORIGINS = 'https://nomnomtails.in'
delete process.env.GOOGLE_CLIENT_ID

import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { after, before, describe, test } from 'node:test'
import jwt from 'jsonwebtoken'
import request from 'supertest'

const { pool } = await import('../src/db.js')
const { migrate } = await import('../src/migrate.js')
const { createApp } = await import('../src/app.js')
const { hashPassword } = await import('../src/auth.js')
const { setGoogleCertsForTest } = await import('../src/google.js')

const app = createApp()
const CLIENT_ID = 'test-client.apps.googleusercontent.com'
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })

const idToken = (claims: Record<string, unknown>, opts: { key?: crypto.KeyObject; aud?: string; kid?: string } = {}) =>
  jwt.sign({ email_verified: true, sub: 'g-123', ...claims }, opts.key ?? privateKey, {
    algorithm: 'RS256',
    audience: opts.aud ?? CLIENT_ID,
    issuer: 'https://accounts.google.com',
    expiresIn: '1h',
    keyid: opts.kid ?? 'k1',
  })

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await migrate(() => {})
  setGoogleCertsForTest({ k1: publicKey.export({ type: 'spki', format: 'pem' }).toString() })
  await pool.query(`INSERT INTO users (name, email, password_hash, role) VALUES ('Owner', 'owner@example.com', $1, 'ADMIN')`, [await hashPassword('owner-password')])
  await request(app).post('/api/auth/register').send({ name: 'Asha Rao', email: 'asha@example.com', password: 'kindness123' })
})
after(() => pool.end())

describe('Google sign-in', () => {
  test('is off until GOOGLE_CLIENT_ID is set', async () => {
    const cfg = await request(app).get('/api/auth/google/config')
    assert.deepEqual(cfg.body.data, { enabled: false, clientId: null })
    const r = await request(app).post('/api/auth/google').send({ credential: idToken({ email: 'asha@example.com' }) })
    assert.equal(r.status, 404)
    process.env.GOOGLE_CLIENT_ID = CLIENT_ID
    const on = await request(app).get('/api/auth/google/config')
    assert.deepEqual(on.body.data, { enabled: true, clientId: CLIENT_ID })
  })

  test('signs in an existing customer with the same email', async () => {
    const r = await request(app).post('/api/auth/google').send({ credential: idToken({ email: 'Asha@Example.com', name: 'Asha G' }) })
    assert.equal(r.status, 200)
    assert.equal(r.body.data.isNew, false)
    assert.equal(r.body.data.user.name, 'Asha Rao')
    const me = await request(app).get('/api/me').set('Authorization', `Bearer ${r.body.data.token}`)
    assert.equal(me.body.data.email, 'asha@example.com')
    assert.equal(r.body.data.user.emailVerified, true)
    // The email was never confirmed, so a password set by whoever signed up first stops working
    // (see account-security.test.ts). Google keeps working, and a reset sets a new password.
    const pw = await request(app).post('/api/auth/login').send({ email: 'asha@example.com', password: 'kindness123' })
    assert.equal(pw.status, 401)
  })

  test('creates a new customer for a new email', async () => {
    const r = await request(app).post('/api/auth/google').send({ credential: idToken({ email: 'ravi@gmail.com', name: 'Ravi K', sub: 'g-9' }) })
    assert.equal(r.status, 201)
    assert.equal(r.body.data.isNew, true)
    assert.equal(r.body.data.user.role, 'CUSTOMER')
    assert.equal(r.body.data.user.name, 'Ravi K')
    const again = await request(app).post('/api/auth/google').send({ credential: idToken({ email: 'ravi@gmail.com', sub: 'g-9' }) })
    assert.equal(again.status, 200)
    assert.equal(again.body.data.user.id, r.body.data.user.id)
  })

  test('a wrong invite code is shown, not dropped, for new accounts only', async () => {
    const bad = await request(app).post('/api/auth/google').send({ credential: idToken({ email: 'new@gmail.com', sub: 'g-5' }), referralCode: 'NOPE123' })
    assert.equal(bad.status, 400)
    assert.equal(bad.body.error.fields[0].path, 'referralCode')
    // An existing customer signing in isn't blocked by a stale code.
    const existing = await request(app).post('/api/auth/google').send({ credential: idToken({ email: 'asha@example.com' }), referralCode: 'NOPE123' })
    assert.equal(existing.status, 200)
  })

  test('refuses bad tokens, unverified emails and admin accounts', async () => {
    const send = (credential: string) => request(app).post('/api/auth/google').send({ credential })
    assert.equal((await send(idToken({ email: 'x@gmail.com' }, { aud: 'someone-else' }))).status, 401)
    assert.equal((await send(idToken({ email: 'x@gmail.com' }, { key: other.privateKey }))).status, 401)
    assert.equal((await send(idToken({ email: 'x@gmail.com', email_verified: false }))).status, 401)
    assert.equal((await send('not-a-real-token-at-all-xxxxxxxx')).status, 401)
    assert.equal((await send(idToken({ email: 'owner@example.com' }))).status, 403)
  })
})
