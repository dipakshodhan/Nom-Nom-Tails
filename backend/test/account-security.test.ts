// Forgot password (email link + owner's WhatsApp link), signing out other devices on a password
// change, email confirmation, and Google sign-in taking over a never-confirmed password account.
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
const { hashPassword } = await import('../src/auth.js')
const { sentMailForTest } = await import('../src/mailer.js')
const { setGoogleCertsForTest } = await import('../src/google.js')

const app = createApp()
const auth = (t: string) => ({ Authorization: `Bearer ${t}` })
const login = (email: string, password: string) => request(app).post('/api/auth/login').send({ email, password })
const lastLink = (to: string, path: string) => {
  const mail = [...sentMailForTest()].reverse().find((m) => m.to === to && m.text.includes(path))
  return mail ? new URL(/https:\/\/\S+/.exec(mail.text.slice(mail.text.indexOf(path) - 40))![0]).searchParams.get('token')! : null
}

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
const googleToken = (email: string) =>
  jwt.sign({ email_verified: true, sub: `g-${email}`, email, name: 'Google Person' }, privateKey, {
    algorithm: 'RS256',
    audience: process.env.GOOGLE_CLIENT_ID,
    issuer: 'https://accounts.google.com',
    expiresIn: '1h',
    keyid: 'k1',
  })

let owner = ''
let staffOwner = ''

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await migrate(() => {})
  setGoogleCertsForTest({ k1: publicKey.export({ type: 'spki', format: 'pem' }).toString() })
  await pool.query(`INSERT INTO users (name, email, password_hash, role, is_super_admin) VALUES ('Owner', 'owner@example.com', $1, 'ADMIN', TRUE)`, [
    await hashPassword('owner-password'),
  ])
  await pool.query(`INSERT INTO users (name, email, password_hash, role) VALUES ('Second Owner', 'owner2@example.com', $1, 'ADMIN')`, [await hashPassword('owner2-password')])
  owner = (await login('owner@example.com', 'owner-password')).body.data.token
  staffOwner = (await login('owner2@example.com', 'owner2-password')).body.data.token
})

after(() => pool.end())

describe('with email switched off', () => {
  test('forgot password says to use WhatsApp, and the config says email is off', async () => {
    process.env.MAIL_TEST_ENABLED = '0'
    assert.equal((await request(app).get('/api/auth/config')).body.data.email, false)
    const res = await request(app).post('/api/auth/forgot-password').send({ email: 'nobody@example.com' })
    assert.equal(res.status, 503)
    assert.match(res.body.error.message, /WhatsApp/)
  })

  test('the owner makes a one-time reset link for a customer', async () => {
    const c = await request(app).post('/api/auth/register').send({ name: 'Meera K', email: 'meera@example.com', password: 'old-password-1' })
    const id = c.body.data.user.id
    const oldToken = c.body.data.token
    const r = await request(app).post(`/api/admin/users/${id}/reset-link`).set(auth(owner))
    assert.equal(r.status, 201, JSON.stringify(r.body))
    const token = new URL(r.body.data.url).searchParams.get('token')!
    assert.match(r.body.data.url, /^https:\/\/nomnomtails\.in\/reset-password\?token=/)
    const reset = await request(app).post('/api/auth/reset-password').send({ token, password: 'brand-new-pass' })
    assert.equal(reset.status, 200, JSON.stringify(reset.body))
    // A link sent on WhatsApp doesn't prove the email.
    assert.equal(reset.body.data.user.emailVerified, false)
    assert.equal((await request(app).get('/api/me').set(auth(oldToken))).status, 401, 'old devices are signed out')
    assert.equal((await request(app).get('/api/me').set(auth(reset.body.data.token))).status, 200)
    assert.equal((await login('meera@example.com', 'brand-new-pass')).status, 200)
    assert.equal((await login('meera@example.com', 'old-password-1')).status, 401)
    // Works once.
    assert.equal((await request(app).post('/api/auth/reset-password').send({ token, password: 'another-pass-1' })).status, 400)
  })

  test('only the super admin can make links for owner logins; customers and staff cannot make any', async () => {
    const ownerId = (await pool.query(`SELECT id FROM users WHERE email = 'owner2@example.com'`)).rows[0].id
    const superId = (await pool.query(`SELECT id FROM users WHERE email = 'owner@example.com'`)).rows[0].id
    assert.equal((await request(app).post(`/api/admin/users/${superId}/reset-link`).set(auth(staffOwner))).status, 403)
    assert.equal((await request(app).post(`/api/admin/users/${ownerId}/reset-link`).set(auth(owner))).status, 201)
    const meera = (await login('meera@example.com', 'brand-new-pass')).body.data.token
    assert.equal((await request(app).post(`/api/admin/users/${ownerId}/reset-link`).set(auth(meera))).status, 403)
  })

  test('a WhatsApp link still does not confirm the email after the owner who made it is removed', async () => {
    await pool.query(`INSERT INTO users (name, email, password_hash, role) VALUES ('Temp Owner', 'temp@example.com', $1, 'ADMIN')`, [await hashPassword('temp-password')])
    const temp = (await login('temp@example.com', 'temp-password')).body.data.token
    const c = await request(app).post('/api/auth/register').send({ name: 'Kiran', email: 'kiran@example.com', password: 'kiran-password' })
    const r = await request(app).post(`/api/admin/users/${c.body.data.user.id}/reset-link`).set(auth(temp))
    await pool.query(`DELETE FROM users WHERE email = 'temp@example.com'`)
    const token = new URL(r.body.data.url).searchParams.get('token')!
    const reset = await request(app).post('/api/auth/reset-password').send({ token, password: 'kiran-new-pass' })
    assert.equal(reset.status, 200)
    assert.equal(reset.body.data.user.emailVerified, false)
  })

  test('a made-up or expired token does nothing', async () => {
    assert.equal((await request(app).post('/api/auth/reset-password').send({ token: 'x'.repeat(43), password: 'whatever-123' })).status, 400)
    const id = (await pool.query(`SELECT id FROM users WHERE email = 'meera@example.com'`)).rows[0].id
    const r = await request(app).post(`/api/admin/users/${id}/reset-link`).set(auth(owner))
    const token = new URL(r.body.data.url).searchParams.get('token')!
    await pool.query(`UPDATE account_tokens SET expires_at = now() - interval '1 minute' WHERE user_id = $1 AND used_at IS NULL`, [id])
    assert.equal((await request(app).post('/api/auth/reset-password').send({ token, password: 'whatever-123' })).status, 400)
  })
})

describe('with email switched on', () => {
  test('sign-up emails a confirm link; confirming marks the email', async () => {
    process.env.MAIL_TEST_ENABLED = '1'
    const c = await request(app).post('/api/auth/register').send({ name: 'Ravi S', email: 'ravi@example.com', password: 'ravi-password' })
    assert.equal(c.body.data.user.emailVerified, false)
    const token = lastLink('ravi@example.com', '/verify-email')
    assert.ok(token, 'confirm email sent')
    assert.equal((await request(app).post('/api/auth/verify-email').send({ token })).status, 200)
    assert.equal((await request(app).get('/api/me').set(auth(c.body.data.token))).body.data.emailVerified, true)
    assert.equal((await request(app).post('/api/auth/verify-email').send({ token })).status, 400, 'works once')
  })

  test('forgot password answers the same for unknown emails and emails a link for real ones', async () => {
    const unknown = await request(app).post('/api/auth/forgot-password').send({ email: 'ghost@example.com' })
    assert.equal(unknown.status, 200)
    assert.equal(lastLink('ghost@example.com', '/reset-password'), null)
    const res = await request(app).post('/api/auth/forgot-password').send({ email: 'Meera@Example.com' })
    assert.equal(res.status, 200)
    const token = lastLink('meera@example.com', '/reset-password')
    assert.ok(token)
    const reset = await request(app).post('/api/auth/reset-password').send({ token, password: 'by-email-pass' })
    assert.equal(reset.status, 200)
    // The link came to their inbox, so the email is now confirmed too.
    assert.equal(reset.body.data.user.emailVerified, true)
  })

  test('at most 3 reset emails per address an hour', async () => {
    const before = sentMailForTest().filter((m) => m.to === 'ravi@example.com').length
    for (let i = 0; i < 5; i++) assert.equal((await request(app).post('/api/auth/forgot-password').send({ email: 'ravi@example.com' })).status, 200)
    assert.equal(sentMailForTest().filter((m) => m.to === 'ravi@example.com').length - before, 3)
  })

  test('changing the password signs out other devices and returns a fresh token', async () => {
    const a = (await login('ravi@example.com', 'ravi-password')).body.data.token
    const b = (await login('ravi@example.com', 'ravi-password')).body.data.token
    const res = await request(app).patch('/api/me').set(auth(a)).send({ currentPassword: 'ravi-password', newPassword: 'ravi-new-password' })
    assert.equal(res.status, 200, JSON.stringify(res.body))
    assert.ok(res.body.data.token)
    assert.equal((await request(app).get('/api/me').set(auth(b))).status, 401)
    assert.equal((await request(app).get('/api/me').set(auth(a))).status, 401)
    assert.equal((await request(app).get('/api/me').set(auth(res.body.data.token))).status, 200)
    // A name change alone keeps everyone signed in.
    const name = await request(app).patch('/api/me').set(auth(res.body.data.token)).send({ name: 'Ravi Shankar' })
    assert.equal(name.body.data.token, undefined)
    assert.equal((await request(app).get('/api/me').set(auth(res.body.data.token))).status, 200)
  })

  test('a new email needs confirming again; resend is limited to once a minute', async () => {
    const t = (await login('ravi@example.com', 'ravi-new-password')).body.data.token
    // The email can't be changed without the current password (a phone left signed in can't take the account).
    const noPassword = await request(app).patch('/api/me').set(auth(t)).send({ email: 'ravi.new@example.com' })
    assert.equal(noPassword.status, 400)
    assert.equal(noPassword.body.error.fields[0].path, 'currentPassword')
    const wrong = await request(app).patch('/api/me').set(auth(t)).send({ email: 'ravi.new@example.com', currentPassword: 'not-it' })
    assert.equal(wrong.status, 400)
    const res = await request(app).patch('/api/me').set(auth(t)).send({ email: 'ravi.new@example.com', currentPassword: 'ravi-new-password' })
    assert.equal(res.body.data.emailVerified, false)
    const oldLink = lastLink('ravi.new@example.com', '/verify-email')
    assert.ok(oldLink)
    assert.equal((await request(app).post('/api/me/verify-email').set(auth(t))).status, 429)
    await pool.query(`UPDATE account_tokens SET created_at = now() - interval '2 minutes'`)
    assert.equal((await request(app).post('/api/me/verify-email').set(auth(t))).status, 200)
    assert.equal((await request(app).post('/api/auth/verify-email').send({ token: oldLink })).status, 400, 'older link replaced')
  })

  let ravi = ''
  test('an email change tells the old address, with the new one masked', async () => {
    const t = (ravi = (await login('ravi.new@example.com', 'ravi-new-password')).body.data.token)
    const res = await request(app).patch('/api/me').set(auth(t)).send({ email: 'ravi.third@example.com', currentPassword: 'ravi-new-password' })
    assert.equal(res.status, 200)
    const notice = [...sentMailForTest()].reverse().find((m) => m.to === 'ravi.new@example.com' && /email was changed/.test(m.subject))
    assert.ok(notice, 'old address told')
    assert.match(notice!.text, /ra•••@example\.com/)
    assert.doesNotMatch(notice!.text, /ravi\.third/)
  })

  test('changing the email over and over sends at most 6 confirm emails a day', async () => {
    const t = ravi
    await pool.query(`DELETE FROM account_tokens`)
    const before = sentMailForTest().filter((m) => m.text.includes('/verify-email')).length
    for (let i = 0; i < 10; i++) {
      assert.equal((await request(app).patch('/api/me').set(auth(t)).send({ email: `flood${i}@example.com`, currentPassword: 'ravi-new-password' })).status, 200)
    }
    assert.equal(sentMailForTest().filter((m) => m.text.includes('/verify-email')).length - before, 6)
  })
})

