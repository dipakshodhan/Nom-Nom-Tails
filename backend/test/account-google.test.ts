// Google sign-in on an account whose email was never confirmed (someone may have signed up first
// with another person's email): the Google owner gets in and that password stops working.
// Run with TEST_DATABASE_URL=postgres://... npm test (the database is wiped first).
process.env.NODE_ENV = 'test'
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/nomnom_test'
process.env.UPLOAD_DIR = '/tmp/nomnom-test-uploads'
process.env.PUBLIC_URL = 'https://api.example.test'
process.env.CORS_ORIGINS = 'https://nomnomtails.in'
process.env.GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.com'

import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { after, before, describe, test } from 'node:test'
import jwt from 'jsonwebtoken'
import request from 'supertest'

const { pool } = await import('../src/db.js')
const { migrate } = await import('../src/migrate.js')
const { createApp } = await import('../src/app.js')
const { setGoogleCertsForTest } = await import('../src/google.js')

const app = createApp()
const auth = (t: string) => ({ Authorization: `Bearer ${t}` })
const login = (email: string, password: string) => request(app).post('/api/auth/login').send({ email, password })

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
const googleToken = (email: string) =>
  jwt.sign({ email_verified: true, sub: `g-${email}`, email, name: 'Google Person' }, privateKey, {
    algorithm: 'RS256',
    audience: process.env.GOOGLE_CLIENT_ID,
    issuer: 'https://accounts.google.com',
    expiresIn: '1h',
    keyid: 'k1',
  })

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await migrate(() => {})
  setGoogleCertsForTest({ k1: publicKey.export({ type: 'spki', format: 'pem' }).toString() })
})

after(() => pool.end())

describe('Google sign-in on an account nobody confirmed', () => {
  test('someone pre-registered the email: Google owner gets in, the squatter is locked out', async () => {
    const squatter = await request(app).post('/api/auth/register').send({ name: 'Squatter', email: 'victim@example.com', password: 'squatter-pass' })
    const g = await request(app).post('/api/auth/google').send({ credential: googleToken('victim@example.com') })
    assert.equal(g.status, 200, JSON.stringify(g.body))
    assert.equal(g.body.data.user.emailVerified, true)
    assert.equal((await request(app).get('/api/me').set(auth(squatter.body.data.token))).status, 401)
    assert.equal((await login('victim@example.com', 'squatter-pass')).status, 401)
  })

  test('a confirmed account keeps its password when its owner uses Google', async () => {
    const c = await request(app).post('/api/auth/register').send({ name: 'Meera', email: 'meera@example.com', password: 'by-email-pass' })
    await pool.query(`UPDATE users SET email_verified_at = now() WHERE id = $1`, [c.body.data.user.id])
    const g = await request(app).post('/api/auth/google').send({ credential: googleToken('meera@example.com') })
    assert.equal(g.status, 200)
    const { checkPassword } = await import('../src/auth.js')
    const row = (await pool.query(`SELECT password_hash FROM users WHERE email = 'meera@example.com'`)).rows[0]
    assert.equal(await checkPassword('by-email-pass', row.password_hash), true)
  })
})
