// Stock, purchasing and accounts: stock items, automatic cooking usage from recipes, wastage and
// counts, purchase orders and bills, supplier payments, expenses, profit and loss, GST, cash/bank books.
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

const app = createApp()
const auth = (t: string) => ({ Authorization: `Bearer ${t}` })
const today = todayIST()
const yesterday = addDays(today, -1)
const tomorrow = addDays(today, 1)
let admin = ''
let staff = ''
let customer = ''
let addressId = ''
let easybase = ''
let bowl = ''
let supplier = ''
let liver = ''
let chicken = ''
let box = ''
let rice = ''

const get = (path: string) => request(app).get(`/api/admin${path}`).set(auth(admin))
const post = (path: string, body: object) => request(app).post(`/api/admin${path}`).set(auth(admin)).send(body)
const put = (path: string, body: object) => request(app).put(`/api/admin${path}`).set(auth(admin)).send(body)
const item = async (id: string) => (await get('/stock')).body.data.items.find((i: any) => i.id === id)

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await migrate(() => {})
  await pool.query(`INSERT INTO users (name, email, password_hash, role) VALUES ('Owner', 'owner@example.com', $1, 'ADMIN')`, [await hashPassword('owner-password')])
  await pool.query(
    `INSERT INTO users (name, email, password_hash, role, staff_access) VALUES ('Cook', 'cook@example.com', $1, 'STAFF', '{kitchen,orders,delivery}')`,
    [await hashPassword('cook-password')],
  )
  admin = (await request(app).post('/api/auth/login').send({ email: 'owner@example.com', password: 'owner-password' })).body.data.token
  staff = (await request(app).post('/api/auth/login').send({ email: 'cook@example.com', password: 'cook-password' })).body.data.token
  customer = (await request(app).post('/api/auth/register').send({ name: 'Asha', email: 'asha@example.com', password: 'kindness123' })).body.data.token
  addressId = (
    await request(app)
      .post('/api/me/addresses')
      .set(auth(customer))
      .send({ fullName: 'Home', phone: '9876543210', line1: '1 Main Rd', city: 'Bengaluru', state: 'Karnataka', pin: '560092' })
  ).body.data.id
  const products = (await get('/products')).body.data
  easybase = products.find((p: any) => p.name === 'EasyBase Daily Fresh Home-Made Dog Food (With Rice)').id
  await request(app).patch(`/api/admin/products/${easybase}`).set(auth(admin)).send({ isActive: true })
  bowl = (await post('/products', { name: 'Chicken Bowl', price: 21000 })).body.data.id
})

after(() => pool.end())

describe('Stock', () => {
  test('staff logins cannot open stock, purchasing or accounts', async () => {
    for (const path of ['/stock', '/suppliers', '/purchases', '/payables', '/money', '/accounts/summary', '/export/daybook.csv']) {
      const res = await request(app).get(`/api/admin${path}`).set(auth(staff))
      assert.equal(res.status, 403, path)
    }
    assert.equal((await request(app).post('/api/admin/stock/items').set(auth(staff)).send({ name: 'x', unit: 'kg' })).status, 403)
  })

  test('adds a supplier and stock items with opening stock', async () => {
    const s = await post('/suppliers', { name: 'Fresh Meat Co', phone: '9900011122', gstin: '29abcde1234f1z5' })
    assert.equal(s.status, 201)
    assert.equal(s.body.data.gstin, '29ABCDE1234F1Z5')
    supplier = s.body.data.id
    assert.equal((await post('/suppliers', { name: 'fresh meat co' })).status, 409)
    assert.equal((await post('/suppliers', { name: 'Bad GST', gstin: '123' })).status, 400)

    const d3 = addDays(today, -3)
    const l = await post('/stock/items', { name: 'Chicken liver', category: 'Meat & organs', unit: 'kg', reorderLevel: 1, supplierId: supplier, lastPrice: 18000, openingStock: 2, openingDate: d3 })
    assert.equal(l.status, 201, JSON.stringify(l.body))
    liver = l.body.data.id
    assert.equal(l.body.data.onHand, 2)
    assert.equal(l.body.data.value, 36000)
    chicken = (await post('/stock/items', { name: 'Boneless chicken', unit: 'kg', recipeNames: ['Boneless chicken cubes'], openingStock: 10, openingDate: d3 })).body.data.id
    rice = (await post('/stock/items', { name: 'Broken rice', unit: 'g', recipeNames: ['Cooked broken rice'], openingStock: 5000, openingDate: d3 })).body.data.id
    box = (await post('/stock/items', { name: 'Meal box', category: 'Packaging', unit: 'pcs', perDelivery: 2, openingStock: 50, openingDate: d3 })).body.data.id
    assert.equal((await post('/stock/items', { name: 'chicken LIVER', unit: 'kg' })).status, 409)
    // The unit is fixed once stock is recorded.
    assert.equal((await request(app).patch(`/api/admin/stock/items/${liver}`).set(auth(admin)).send({ unit: 'g' })).status, 400)
  })

  test("works out a day's cooking from sized recipes, normal dish amounts and packaging", async () => {
    await put(`/stock/dish-usage/${bowl}`, { lines: [{ itemId: chicken, qty: 0.15 }] })
    const usage = (await get('/stock/dish-usage')).body.data
    const eb = usage.dishes.find((d: any) => d.id === easybase)
    assert.equal(eb.sized, true)
    assert.equal(eb.recipe.find((r: any) => r.ingredient === 'Chicken liver').item, 'Chicken liver')
    assert.equal(eb.recipe.find((r: any) => r.ingredient === 'Chopped pumpkin').item, null)
    assert.equal(usage.dishes.find((d: any) => d.id === bowl).usage[0].qty, 0.15)

    const placed = await request(app)
      .post('/api/customer/orders')
      .set(auth(customer))
      .send({ deliveryDate: tomorrow, addressId, items: [{ dishId: easybase, quantity: 1, portion: { sizeId: 'up-to-20kg', style: 'GRAVY_RICE' } }, { dishId: bowl, quantity: 2 }] })
    assert.equal(placed.status, 201, JSON.stringify(placed.body))
    // Pet food is paid in advance: Kitchen shows an order once it's paid.
    for (const o of (await request(app).get('/api/admin/orders?status=PENDING&limit=500').set(auth(admin))).body.data) {
      if (o.settlement.status !== 'SETTLED') await request(app).patch(`/api/admin/orders/${o.id}`).set(auth(admin)).send({ paidAmount: o.settlement.totalAmount, paymentMethod: 'UPI' })
    }
    const c = (await get(`/stock/cooking?date=${tomorrow}`)).body.data
    const line = (id: string) => c.planned.find((l: any) => l.itemId === id)?.qty
    // Classics base 460 g × 2 meals: liver 2% = 18.4 g, chicken 24% = 220.8 g (+ 2 bowls × 0.15 kg), rice 35% = 322 g cooked = 101 g raw rice (÷ 3.2 yield) taken from stock.
    assert.equal(line(liver), 0.018)
    assert.equal(line(chicken), 0.521)
    assert.equal(line(rice), 101)
    assert.equal(line(box), 2)
    assert.ok(c.unmatched.some((u: any) => u.ingredient === 'Chopped pumpkin'))
    assert.equal(c.recorded, null)
  })

  test('past days are taken out of stock automatically, and a day can be corrected', async () => {
    // An order for yesterday (placed earlier).
    await pool.query("UPDATE orders SET delivery_date = $1, status = 'DELIVERED'", [yesterday])
    const before = await item(chicken) // GET /stock records yesterday first
    assert.equal(before.onHand, 9.479)
    const c = (await get(`/stock/cooking?date=${yesterday}`)).body.data
    assert.equal(c.recorded.auto, true)
    assert.equal(c.used.find((u: any) => u.itemId === chicken).qty, 0.521)
    // Kitchen actually used 0.6 kg chicken and no boxes beyond 2.
    assert.equal((await put(`/stock/cooking/${yesterday}`, { lines: [{ itemId: chicken, qty: 0.6 }, { itemId: box, qty: 2 }] })).status, 204)
    assert.equal((await item(chicken)).onHand, 9.4)
    assert.equal((await item(liver)).onHand, 2, 'liver line was removed from the corrected day')
    const again = (await get(`/stock/cooking?date=${yesterday}`)).body.data
    assert.equal(again.recorded.auto, false)
    assert.equal((await put(`/stock/cooking/${addDays(today, 5)}`, { lines: [] })).status, 400)
  })

  test('wastage, counts and low-stock suggestions', async () => {
    assert.equal((await post('/stock/moves', { itemId: liver, kind: 'WASTAGE', qty: 0.5, note: 'Spoilt' })).status, 201)
    assert.equal((await item(liver)).onHand, 1.5)
    const count = await post('/stock/moves', { itemId: liver, kind: 'COUNT', qty: 0.8 })
    assert.equal(count.status, 201)
    assert.equal(count.body.data.qty, -0.7)
    assert.match(count.body.data.note, /Counted 0.8 kg/)
    const l = await item(liver)
    assert.equal(l.onHand, 0.8)
    assert.equal(l.low, true)
    assert.ok(l.suggestedOrder >= 0.5)
    const alerts = (await get('/stock/alerts')).body.data.low
    assert.ok(alerts.some((a: any) => a.id === liver))
    // Purchases and cooking can't be deleted as manual changes.
    const moves = (await get(`/stock/items/${chicken}/moves`)).body.data
    const usage = moves.find((m: any) => m.kind === 'USAGE')
    assert.equal((await request(app).delete(`/api/admin/stock/moves/${usage.id}`).set(auth(admin))).status, 400)
    assert.equal((await request(app).delete(`/api/admin/stock/moves/${count.body.data.id}`).set(auth(admin))).status, 204)
    assert.equal((await item(liver)).onHand, 1.5)
  })
})

describe('Purchasing', () => {
  let po = ''
  let bill2 = ''

  test('a purchase order adds stock only once it is received', async () => {
    const o = await post('/purchases', {
      supplierId: supplier,
      status: 'ORDERED',
      lines: [
        { itemId: liver, qty: 3, unitPrice: 17000, gstRate: 0 },
        { description: 'Delivery charge', qty: 1, unitPrice: 5000, gstRate: 18 },
      ],
    })
    assert.equal(o.status, 201, JSON.stringify(o.body))
    po = o.body.data.id
    assert.match(o.body.data.number, /^PO-\d{4}$/)
    assert.equal(o.body.data.total, 3 * 17000 + 5000 + 900)
    assert.equal(o.body.data.payStatus, null)
    assert.equal((await item(liver)).onHand, 1.5)

    const r = await put(`/purchases/${po}`, {
      supplierId: supplier,
      status: 'RECEIVED',
      billNo: 'FM-881',
      billDate: today,
      dueDate: addDays(today, -1),
      lines: [
        { itemId: liver, qty: 2.5, unitPrice: 17000, gstRate: 0 },
        { description: 'Delivery charge', qty: 1, unitPrice: 5000, gstRate: 18 },
      ],
    })
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.equal(r.body.data.total, 42500 + 5900)
    assert.equal(r.body.data.payStatus, 'UNPAID')
    assert.equal(r.body.data.overdue, true)
    const l = await item(liver)
    assert.equal(l.onHand, 4)
    assert.equal(l.lastPrice, 17000)
    // Average cost: 2 kg at ₹180 opening + 2.5 kg at ₹170.
    assert.equal(l.avgCost, Math.round((2 * 18000 + 2.5 * 17000) / 4.5))
    assert.equal((await put(`/purchases/${po}`, { supplierId: supplier, status: 'ORDERED', lines: [{ itemId: liver, qty: 1, unitPrice: 1 }] })).status, 400)
  })

  test('supplier payments: against a bill, on account to the oldest bill, and what is owed', async () => {
    bill2 = (
      await post('/purchases', { supplierId: supplier, status: 'RECEIVED', billDate: today, lines: [{ itemId: chicken, qty: 5, unitPrice: 26000, gstRate: 5 }] })
    ).body.data.id
    assert.equal((await post('/supplier-payments', { supplierId: supplier, purchaseId: po, amount: 20000, method: 'UPI' })).status, 201)
    let pay = (await get('/payables')).body.data
    assert.equal(pay.totalOwed, 48400 + 136500 - 20000)
    assert.equal(pay.bills.find((b: any) => b.id === po).due, 28400)
    // ₹300 on account: finishes the first bill (₹284) and puts ₹16 on the next.
    await post('/supplier-payments', { supplierId: supplier, amount: 30000, method: 'CASH' })
    pay = (await get('/payables')).body.data
    assert.equal(pay.bills.find((b: any) => b.id === po), undefined)
    assert.equal(pay.bills.find((b: any) => b.id === bill2).due, 136500 - 1600)
    assert.equal(pay.overdue, 0)
    const sup = (await get('/suppliers')).body.data.find((s: any) => s.id === supplier)
    assert.equal(sup.owed, 134900)
    // A bill with payments can't be deleted; one without can, and its stock goes with it.
    assert.equal((await request(app).delete(`/api/admin/purchases/${po}`).set(auth(admin))).status, 400)
    const chickenBefore = (await item(chicken)).onHand
    const extra = (await post('/purchases', { supplierId: supplier, status: 'RECEIVED', lines: [{ itemId: chicken, qty: 1, unitPrice: 26000 }] })).body.data.id
    assert.equal((await item(chicken)).onHand, chickenBefore + 1)
    assert.equal((await request(app).delete(`/api/admin/purchases/${extra}`).set(auth(admin))).status, 204)
    assert.equal((await item(chicken)).onHand, chickenBefore)
  })
})

describe('Accounts', () => {
  test('expenses, income and transfers with validation', async () => {
    assert.equal((await post('/money', { kind: 'EXPENSE', amount: 100, method: 'CASH' })).status, 400, 'needs a category')
    assert.equal((await post('/money', { kind: 'EXPENSE', category: 'Gas & fuel', amount: 100, gstAmount: 200, method: 'CASH' })).status, 400)
    assert.equal((await post('/money', { kind: 'TRANSFER', amount: 100, method: 'CASH', transferTo: 'CASH' })).status, 400)
    assert.equal((await post('/money', { kind: 'EXPENSE', category: 'Gas & fuel', description: 'LPG cylinder', amount: 110000, gstAmount: 5238, method: 'CASH' })).status, 201)
    assert.equal((await post('/money', { kind: 'EXPENSE', category: 'Rent', amount: 1500000, method: 'BANK' })).status, 201)
    assert.equal((await post('/money', { kind: 'EXPENSE', category: 'Equipment', description: 'Chest freezer', amount: 2200000, gstAmount: 335593, method: 'BANK' })).status, 201)
    assert.equal((await post('/money', { kind: 'INCOME', category: 'Owner capital', amount: 5000000, method: 'BANK' })).status, 201)
    assert.equal((await post('/money', { kind: 'TRANSFER', amount: 200000, method: 'BANK', transferTo: 'CASH' })).status, 201)
    const list = (await get('/money')).body.data
    assert.equal(list.entries.length, 5)
    assert.equal(list.entries.find((e: any) => e.kind === 'TRANSFER').category, 'Cash withdrawn from bank')
    assert.equal(list.entries.find((e: any) => e.category === 'Equipment').inProfit, false)
  })

  test('profit and loss, GST and the position', async () => {
    // Customer pays for the order (it was delivered yesterday).
    const order = (await pool.query('SELECT id, total_amount FROM orders LIMIT 1')).rows[0]
    await request(app).patch(`/api/admin/orders/${order.id}`).set(auth(admin)).send({ paidAmount: order.total_amount, paymentMethod: 'UPI' })
    const from = addDays(today, -10)
    let s = (await get(`/accounts/summary?from=${from}&to=${today}`)).body.data
    assert.equal(s.gstSummary.registered, false)
    assert.equal(s.profitAndLoss.sales.gross, order.total_amount)
    assert.equal(s.profitAndLoss.sales.gst, 0)
    // Bills incl. GST (input GST not claimable): 48400 + 136500.
    assert.equal(s.profitAndLoss.purchases.amount, 184900)
    assert.equal(s.profitAndLoss.expenses.amount, 110000 + 1500000)
    assert.equal(s.profitAndLoss.profit, order.total_amount - 184900 - 1610000)
    assert.deepEqual(s.profitAndLoss.outsideProfit.map((x: any) => x.category).sort(), ['Equipment', 'Owner capital'])
    assert.ok(s.profitAndLoss.stock.used > 0)
    assert.equal(s.position.owedToSuppliers, 134900)
    assert.equal(s.moneyMoved.fromCustomers.bank, order.total_amount)

    // With a GSTIN in the invoice settings and input credit claimed.
    await pool.query(`INSERT INTO settings (key, value) VALUES ('invoice', '{"gstin": "29ABCDE1234F1Z5", "gstRate": 5}') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`)
    assert.equal((await put('/accounts/settings', { booksFrom: from, openingCash: 500000, openingBank: 1000000, claimInputGst: true })).status, 200)
    s = (await get(`/accounts/summary?from=${from}&to=${today}`)).body.data
    const gst = Math.round((order.total_amount * 5) / 105)
    assert.equal(s.profitAndLoss.sales.gst, gst)
    assert.equal(s.gstSummary.outputGst, gst)
    // Equipment stays out of profit, but its GST still counts as input GST.
    assert.equal(s.gstSummary.inputGst, 900 + 6500 + 5238 + 335593)
    assert.equal(s.gstSummary.payable, gst - (900 + 6500 + 5238 + 335593))
    assert.equal(s.profitAndLoss.purchases.amount, 47500 + 130000)
    // Cash: 5000 opening + 2000 withdrawn - 1100 gas - 300 supplier = 5600.
    assert.equal(s.position.cash, 500000 + 200000 - 110000 - 30000)
    assert.equal(s.position.bank, 1000000 + order.total_amount - 1500000 - 2200000 + 5000000 - 200000 - 20000)
  })

  test('cash book with running balance, and exports for the accountant', async () => {
    const book = (await get(`/accounts/book?account=CASH&from=${addDays(today, -10)}&to=${today}`)).body.data
    assert.equal(book.opening, 500000)
    assert.equal(book.closing, 560000)
    assert.equal(book.lines.length, 3)
    assert.equal(book.lines.at(-1).balance, 500000 + book.lines.at(-1).moneyIn - book.lines.at(-1).moneyOut)
    for (const file of ['daybook', 'expenses', 'purchases', 'profit-and-loss', 'stock']) {
      const res = await get(`/export/${file}.csv?from=${addDays(today, -10)}&to=${today}`)
      assert.equal(res.status, 200, file)
      assert.match(res.headers['content-type'], /text\/csv/)
      assert.ok(res.text.split('\r\n').length > 2, file)
    }
    const pl = await get(`/export/profit-and-loss.csv?from=${addDays(today, -10)}&to=${today}`)
    assert.match(pl.text, /Net GST to pay/)
  })
})
