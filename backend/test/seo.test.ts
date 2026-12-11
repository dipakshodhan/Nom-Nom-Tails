// Search and sharing: dish web addresses (slugs), per-dish SEO fields, site-wide SEO settings,
// the page tags the website writes for crawlers, and the sitemap.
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
const { summary, slugify, withInstagram } = await import('../src/seo.js')

const app = createApp()
const auth = (t: string) => ({ Authorization: `Bearer ${t}` })
let admin = ''
let staff = ''
let bowl = ''

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await migrate(() => {})
  await pool.query(`INSERT INTO users (name, email, password_hash, role) VALUES ('Owner', 'owner@example.com', $1, 'ADMIN')`, [
    await hashPassword('owner-password'),
  ])
  admin = (await request(app).post('/api/auth/login').send({ email: 'owner@example.com', password: 'owner-password' })).body.data.token
  await pool.query(`INSERT INTO users (name, email, password_hash, role, staff_access) VALUES ('Kitchen', 'k@example.com', $1, 'STAFF', ARRAY['kitchen'])`, [
    await hashPassword('kitchen-pass-1'),
  ])
  staff = (await request(app).post('/api/auth/login').send({ email: 'k@example.com', password: 'kitchen-pass-1' })).body.data.token
})

after(() => pool.end())

const page = async (path: string) => (await request(app).get('/api/seo/page').query({ path })).body.data

describe('dish web addresses', () => {
  test('existing dishes got a web address from their name when the migration ran', async () => {
    const rows = (await pool.query('SELECT name, slug FROM products')).rows
    for (const r of rows) assert.match(r.slug, /^[a-z0-9]+(-[a-z0-9]+)*$/, r.name)
  })

  test('a new dish gets one from its name, a second dish with the same name a numbered one', async () => {
    const a = await request(app).post('/api/admin/products').set(auth(admin)).send({ name: 'Chicken & Rice Bowl!', price: 18000, description: 'Fresh chicken and rice.' })
    assert.equal(a.status, 201)
    assert.equal(a.body.data.slug, 'chicken-rice-bowl')
    bowl = a.body.data.id
    const b = await request(app).post('/api/admin/products').set(auth(admin)).send({ name: 'Chicken Rice Bowl', price: 100, isActive: false })
    assert.equal(b.body.data.slug, 'chicken-rice-bowl-2')
    // A web address another dish uses is refused.
    const clash = await request(app).patch(`/api/admin/products/${b.body.data.id}`).set(auth(admin)).send({ slug: 'chicken-rice-bowl' })
    assert.equal(clash.status, 409)
    const bad = await request(app).patch(`/api/admin/products/${b.body.data.id}`).set(auth(admin)).send({ slug: 'Not OK!' })
    assert.equal(bad.status, 400)
    await request(app).delete(`/api/admin/products/${b.body.data.id}`).set(auth(admin))
  })

  test('the menu opens a dish by its web address or its id', async () => {
    const bySlug = await request(app).get('/api/products/chicken-rice-bowl')
    assert.equal(bySlug.status, 200)
    assert.equal(bySlug.body.data.id, bowl)
    assert.equal(bySlug.body.data.seo, undefined, 'SEO fields stay in admin')
    assert.equal((await request(app).get(`/api/products/${bowl}`)).body.data.slug, 'chicken-rice-bowl')
  })

  test('slugify keeps letters and numbers only', () => {
    assert.equal(slugify('  Crème Brûlée Bowl (500 g) '), 'creme-brulee-bowl-500-g')
    assert.equal(slugify('!!!'), 'dish')
  })
})

describe('page tags', () => {
  test('a dish page has its own title, description, photo, canonical link and Product data with the price', async () => {
    const m = await page('/dish/chicken-rice-bowl')
    assert.equal(m.status, 200)
    assert.equal(m.title, 'Chicken & Rice Bowl! | Nom Nom Tails')
    assert.equal(m.description, 'Fresh chicken and rice.')
    assert.equal(m.canonical, 'https://nomnomtails.in/dish/chicken-rice-bowl')
    assert.equal(m.type, 'product')
    const product = m.jsonLd.find((j: any) => j['@type'] === 'Product')
    assert.equal(product.offers.price, '180.00')
    assert.equal(product.offers.priceCurrency, 'INR')
    assert.equal(product.offers.availability, 'https://schema.org/InStock')
    assert.match(m.head, /<title data-seo>Chicken &amp; Rice Bowl! \| Nom Nom Tails<\/title>/)
    assert.match(m.head, /<meta data-seo property="og:title" content="Chicken &amp; Rice Bowl! \| Nom Nom Tails">/)
    assert.match(m.head, /<meta data-seo name="twitter:card" content="summary_large_image">/)
    assert.match(m.head, /<link data-seo rel="canonical" href="https:\/\/nomnomtails.in\/dish\/chicken-rice-bowl">/)
    // Opened by id, it still points Google at the web address.
    assert.equal((await page(`/dish/${bowl}`)).canonical, 'https://nomnomtails.in/dish/chicken-rice-bowl')
  })

  test('the owner\'s SEO fields for a dish win over the defaults', async () => {
    const r = await request(app)
      .patch(`/api/admin/products/${bowl}`)
      .set(auth(admin))
      .send({
        slug: 'chicken-bowl',
        seo: { metaTitle: 'Fresh chicken bowl for dogs', metaDescription: 'Cooked every morning.', keywords: 'chicken dog food', shareImage: '/storage/uploads/share.jpg', shareImageAlt: 'A bowl', noindex: false },
      })
    assert.equal(r.status, 200)
    assert.equal(r.body.data.seo.metaTitle, 'Fresh chicken bowl for dogs')
    const m = await page('/dish/chicken-bowl')
    assert.equal(m.title, 'Fresh chicken bowl for dogs | Nom Nom Tails')
    assert.equal(m.description, 'Cooked every morning.')
    assert.equal(m.image, 'https://api.example.test/storage/uploads/share.jpg')
    assert.equal(m.imageAlt, 'A bowl')
    assert.equal(m.keywords, 'chicken dog food')
    // The old address is no longer a dish page.
    assert.equal((await page('/dish/chicken-rice-bowl')).status, 404)
    // Other edits keep the SEO fields.
    await request(app).patch(`/api/admin/products/${bowl}`).set(auth(admin)).send({ price: 19000 })
    assert.equal((await page('/dish/chicken-bowl')).title, 'Fresh chicken bowl for dogs | Nom Nom Tails')
  })

  test('the home page describes the business for Google; private pages stay out of search', async () => {
    const home = await page('/')
    assert.equal(home.status, 200)
    const biz = home.jsonLd.find((j: any) => j['@type'] === 'PetStore')
    assert.equal(biz.name, 'Nom Nom Tails Care Collective')
    assert.equal(biz.address.addressLocality, 'Bengaluru')
    assert.ok(biz.areaServed.length > 0, 'areas come from Delivery areas when none are typed')
    assert.ok(home.jsonLd.some((j: any) => j['@type'] === 'WebSite'))

    const cart = await page('/cart')
    assert.equal(cart.robots, 'noindex, follow')
    assert.equal(cart.canonical, null)
    assert.equal((await page('/profile/edit')).robots, 'noindex, follow')
    assert.equal((await page('/no-such-page')).status, 404)
    assert.equal((await page('/premium/')).title, 'Fresh dog food plans: weekly and monthly | Nom Nom Tails')
  })

  test('the owner edits site-wide SEO settings; staff cannot', async () => {
    assert.equal((await request(app).get('/api/admin/seo-settings').set(auth(staff))).status, 403)
    const current = (await request(app).get('/api/admin/seo-settings').set(auth(admin))).body.data
    const bad = await request(app).put('/api/admin/seo-settings').set(auth(admin)).send({ ...current, siteUrl: 'nomnomtails.in/x' })
    assert.equal(bad.status, 400)
    const saved = await request(app)
      .put('/api/admin/seo-settings')
      .set(auth(admin))
      .send({
        ...current,
        siteUrl: 'https://www.nomnomtails.in/',
        twitterHandle: 'nomnomtails',
        googleVerification: 'abc123',
        pages: { ...current.pages, home: { title: 'Fresh dog food in Bengaluru', description: 'Home <cooked> meals.' } },
        business: { ...current.business, latitude: '13.1', longitude: 77.6, areaServed: 'Yelahanka, Hebbal', sameAs: ['https://instagram.com/nomnomtails'] },
      })
    assert.equal(saved.status, 200, JSON.stringify(saved.body))
    assert.equal(saved.body.data.siteUrl, 'https://www.nomnomtails.in')
    assert.equal(saved.body.data.twitterHandle, '@nomnomtails')
    const home = await page('/')
    assert.equal(home.title, 'Fresh dog food in Bengaluru | Nom Nom Tails')
    assert.match(home.head, /content="Home &lt;cooked&gt; meals\."/)
    assert.match(home.head, /name="google-site-verification" content="abc123"/)
    assert.match(home.head, /name="twitter:site" content="@nomnomtails"/)
    const biz = home.jsonLd[0]
    assert.deepEqual(biz.geo, { '@type': 'GeoCoordinates', latitude: 13.1, longitude: 77.6 })
    assert.deepEqual(biz.areaServed.map((a: any) => a.name), ['Yelahanka, Bengaluru', 'Hebbal, Bengaluru'])
    assert.deepEqual(biz.sameAs, ['https://instagram.com/nomnomtails'])
    assert.equal(home.canonical, 'https://www.nomnomtails.in/')
  })

  test('structured data cannot break out of its script tag', async () => {
    await request(app).patch(`/api/admin/products/${bowl}`).set(auth(admin)).send({ description: 'Yum </script><script>alert(1)</script>' })
    const m = await page('/dish/chicken-bowl')
    assert.equal(m.head.match(/<\/script>/g).length, m.jsonLd.length)
  })
})

describe('business profiles', () => {
  test('Instagram is always listed once', () => {
    assert.deepEqual(withInstagram([]), ['https://www.instagram.com/nomnomtails/'])
    assert.deepEqual(withInstagram(['https://instagram.com/nomnomtails']), ['https://instagram.com/nomnomtails'])
    assert.deepEqual(withInstagram(['https://facebook.com/x']), ['https://facebook.com/x', 'https://www.instagram.com/nomnomtails/'])
  })
})

describe('sitemap', () => {
  test('lists the main pages and every dish on the menu with its photos, except dishes kept out of search', async () => {
    const res = await request(app).get('/api/seo/sitemap.xml')
    assert.equal(res.status, 200)
    assert.match(res.headers['content-type'], /application\/xml/)
    assert.match(res.text, /<loc>https:\/\/www.nomnomtails.in\/<\/loc>/)
    assert.match(res.text, /<loc>https:\/\/www.nomnomtails.in\/dish\/chicken-bowl<\/loc>/)
    assert.doesNotMatch(res.text, /chicken-rice-bowl-2/, 'hidden dishes are left out')
    await request(app).patch(`/api/admin/products/${bowl}`).set(auth(admin)).send({ seo: { noindex: true } })
    const after = await request(app).get('/api/seo/sitemap.xml')
    assert.doesNotMatch(after.text, /chicken-bowl/)
    assert.equal((await page('/dish/chicken-bowl')).robots, 'noindex, follow')
  })

  test('policy pages have their own titles and are in the sitemap', async () => {
    const terms = await page('/terms')
    assert.equal(terms.status, 200)
    assert.match(terms.title, /^Terms and conditions/)
    assert.notEqual(terms.robots, 'noindex, follow')
    assert.match((await page('/refund-policy')).title, /refund/i)
    const map = await request(app).get('/api/seo/sitemap.xml')
    for (const p of ['about', 'contact', 'pricing', 'terms', 'privacy', 'refund-policy', 'shipping-policy']) assert.match(map.text, new RegExp(`/${p}</loc>`))
  })

  test('business details for the policy pages come from Invoice settings, with SEO and phone fallbacks', async () => {
    const before = (await request(app).get('/api/business')).body.data
    assert.equal(before.businessName, 'Nom Nom Tails Care Collective')
    assert.ok(before.phone, 'a phone number is always shown')
    assert.equal(before.upiId, undefined, 'only public fields are sent')
    const saved = await request(app)
      .put('/api/admin/invoice-settings')
      .set(auth(admin))
      .send({ businessName: 'Nom Nom Tails', legalName: 'NNT Foods', gstin: '29ABCDE1234F1Z5', address: '1 Main Rd, Bengaluru', email: 'hi@example.com', grievanceOfficer: 'A. Person', supportHours: 'Daily 8–8' })
    assert.equal(saved.status, 200)
    const b = (await request(app).get('/api/business')).body.data
    assert.equal(b.legalName, 'NNT Foods')
    assert.equal(b.gstin, '29ABCDE1234F1Z5')
    assert.equal(b.grievanceOfficer, 'A. Person')
    assert.equal(b.supportHours, 'Daily 8–8')
  })

  test('meta descriptions are cut at a word', () => {
    const s = summary('word '.repeat(60))
    assert.ok(s.length <= 160)
    assert.ok(s.endsWith('word…'))
  })
})
