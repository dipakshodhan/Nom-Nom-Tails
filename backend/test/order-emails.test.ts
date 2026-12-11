// Order emails: customer order updates from orders@, and the shop inbox told about what customers do
// (not the team's own changes). Each notification emails once; old ones never email.
// Run with TEST_DATABASE_URL=postgres://... npm test (the database is wiped first).
process.env.NODE_ENV = 'test'
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/nomnom_test'
process.env.UPLOAD_DIR = '/tmp/nomnom-test-uploads'
process.env.PUBLIC_URL = 'https://api.example.test'
process.env.CORS_ORIGINS = 'https://nomnomtails.in'
process.env.MAIL_TEST_ENABLED = '1'
process.env.MAIL_FROM = 'Nom Nom Tails <support@nomnomtails.in>'
process.env.ORDERS_MAIL_FROM = 'Nom Nom Tails Orders <orders@nomnomtails.in>'
process.env.ORDERS_MAIL_TO = 'orders@nomnomtails.in'

import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import request from 'supertest'

const { pool } = await import('../src/db.js')
const { migrate } = await import('../src/migrate.js')
const { createApp } = await import('../src/app.js')
const { hashPassword } = await import('../src/auth.js')
const { sentMailForTest } = await import('../src/mailer.js')
const { sendPendingOrderEmails } = await import('../src/notifyEmail.js')

const app = createApp()
const auth = (t: string) => ({ Authorization: `Bearer ${t}` })
let owner = ''
let asha = ''
const sent = () => sentMailForTest()
const newMail = async () => {
  const before = sent().length
  await sendPendingOrderEmails()
  return sent().slice(before)
}

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await migrate(() => {})
  await pool.query(`INSERT INTO users (name, email, password_hash, role, is_super_admin) VALUES ('Dipak', 'owner@example.com', $1, 'ADMIN', true)`, [await hashPassword('owner-password')])
  owner = (await request(app).post('/api/auth/login').send({ email: 'owner@example.com', password: 'owner-password' })).body.data.token
  asha = (await request(app).post('/api/auth/register').send({ name: 'Asha Rao', email: 'asha@example.com', password: 'kindness123' })).body.data.token
  await newMail()
})
after(() => pool.end())

describe('order emails', () => {
  test('a new sponsorship emails the customer from orders@ and tells the shop inbox', async () => {
    const s = await request(app).post('/api/customer/sponsorships').set(auth(asha)).send({ meals: 10 })
    assert.equal(s.status, 201)
    const mails = await newMail()
    const customer = mails.find((m) => m.to === 'asha@example.com')!
    assert.ok(customer, 'customer email sent')
    assert.equal(customer.from, 'Nom Nom Tails Orders <orders@nomnomtails.in>')
    assert.equal(customer.replyTo, 'orders@nomnomtails.in')
    assert.match(customer.subject, /Awaiting payment/i)
    assert.match(customer.text, /Hi Asha,/)
    assert.match(customer.text, /https:\/\/nomnomtails\.in\/orders/)
    const shop = mails.find((m) => m.to === 'orders@nomnomtails.in')!
    assert.ok(shop, 'shop email sent')
    assert.match(shop.subject, /Meals sponsored · Asha Rao/)
    assert.match(shop.text, /asha@example\.com/)
    assert.equal(shop.replyTo, 'asha@example.com')
    assert.equal(mails.length, 2)

    // Each notification emails once.
    assert.equal((await newMail()).length, 0)

    // The owner recording the payment emails the customer, not the shop inbox.
    const paid = await request(app).patch(`/api/admin/orders/${s.body.data.id}`).set(auth(owner)).send({ paidAmount: 15000, paymentMethod: 'UPI', status: 'CONFIRMED' })
    assert.equal(paid.status, 200)
    const after = await newMail()
    assert.ok(after.length >= 1)
    assert.ok(after.every((m) => m.to === 'asha@example.com'))
  })

  test('no shop inbox set: customers still get emails, the shop gets none', async () => {
    delete process.env.ORDERS_MAIL_TO
    try {
      await request(app).post('/api/customer/sponsorships').set(auth(asha)).send({ meals: 2 })
      const mails = await newMail()
      assert.deepEqual(mails.map((m) => m.to), ['asha@example.com'])
    } finally {
      process.env.ORDERS_MAIL_TO = 'orders@nomnomtails.in'
    }
  })

  test('notifications from before the switch, or not about orders, never email', async () => {
    const id = (await pool.query(`SELECT id FROM users WHERE email = 'asha@example.com'`)).rows[0].id
    await pool.query(`INSERT INTO notifications (user_id, type, title, body, created_at) VALUES ($1, 'ORDER_DELIVERED', 'Old', 'Old', now() - interval '3 days')`, [id])
    await pool.query(`INSERT INTO notifications (user_id, type, title, body) VALUES ($1, 'REFERRAL_REWARD', 'Credit', 'Credit')`, [id])
    assert.equal((await newMail()).length, 0)
  })
})

test('one customer gets at most 20 order emails a day', async () => {
  const { CUSTOMER_EMAILS_PER_DAY } = await import('../src/notifyEmail.js')
  const id = (await pool.query(`SELECT id FROM users WHERE email = 'asha@example.com'`)).rows[0].id
  for (let i = 0; i < CUSTOMER_EMAILS_PER_DAY + 5; i++) {
    await pool.query(`INSERT INTO notifications (user_id, type, title, body) VALUES ($1, 'ORDER_PLACED', 'Order placed', 'x')`, [id])
  }
  const mails = (await newMail()).filter((m) => m.to === 'asha@example.com')
  // Earlier tests in this file already sent Asha a few.
  assert.ok(mails.length < CUSTOMER_EMAILS_PER_DAY, `capped, got ${mails.length}`)
  assert.equal((await newMail()).length, 0)
})

test('the contact email is hello@nomnomtails.in', async () => {
  assert.equal((await request(app).get('/api/business')).body.data.email, 'hello@nomnomtails.in')
})
