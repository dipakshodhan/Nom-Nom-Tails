import { Router } from 'express'
import { z } from 'zod'
import { one, query } from '../db.js'
import { addDays, isValidDate, todayIST } from '../dates.js'
import { badRequest, noContent, notFound, ok, parse } from '../http.js'
import { round3, stockLevels } from '../stock.js'
import { countsAsSaleSql } from '../sqlBits.js'
import { rupeeCell, sendCsv } from './adminOps.js'
import { PAY_METHODS } from './adminPurchases.js'

/**
 * Accounts for the kitchen (owner only): expenses and other income, profit and loss, GST collected
 * vs GST paid, cash and bank books, and exports for the accountant.
 *
 * Profit and loss counts sales when they are delivered (orders by delivery date, subscriptions when
 * bought), supplier bills by bill date and expenses by date. The cash and bank books count money on
 * the day it moved.
 */
export const adminAccountsRouter = Router()

/** The same names as the monthly account sheets, plus the kinds that stay out of profit. */
export const EXPENSE_CATEGORIES = [
  'Ingredients',
  'Staff',
  'Partner salary',
  'Delivery and transport',
  'Vehicles',
  'Fuel',
  'Supplies',
  'Equipment and setup',
  'Technology',
  'Rent and bills',
  'Marketing',
  'Legal and admin',
  'Other',
  'Owner drawings',
  'Loan repayment',
]
export const INCOME_CATEGORIES = ['Other sales', 'Donations', 'Interest', 'Owner capital', 'Loan received', 'Other']
/** Money that isn't profit or loss: owner's own money and loans ('Equipment' only for entries from before December 2026). */
export const NOT_PL = ['Equipment', 'Owner drawings', 'Loan repayment', 'Owner capital', 'Loan received']

const date = z.string().refine(isValidDate, 'Pick a date')
const paise = z.number().int('Amounts are whole paise').min(0).max(1_000_000_000)
const istDay = (col: string) => `(${col} AT TIME ZONE 'Asia/Kolkata')::date`
/** Cash goes to the cash book, everything else (UPI, bank transfer, card, online) to the bank book. */
const acct = (col: string) => `CASE WHEN ${col} = 'CASH' OR ${col} IS NULL THEN 'CASH' ELSE 'BANK' END`

function range(q: any) {
  const today = todayIST()
  const to = typeof q.to === 'string' && isValidDate(q.to) ? q.to : today
  const from = typeof q.from === 'string' && isValidDate(q.from) ? q.from : `${to.slice(0, 7)}-01`
  if (from > to) throw badRequest('The start date is after the end date.')
  return { from, to }
}

// ---- Settings ----

interface AccountSettings {
  booksFrom: string | null
  openingCash: number
  openingBank: number
  claimInputGst: boolean
}

async function accountSettings(): Promise<AccountSettings> {
  const row = await one("SELECT value FROM settings WHERE key = 'accounts'")
  const v = row?.value ?? {}
  return { booksFrom: v.booksFrom ?? null, openingCash: v.openingCash ?? 0, openingBank: v.openingBank ?? 0, claimInputGst: !!v.claimInputGst }
}

/** GST registration from the invoice settings (Invoice settings page), when they exist. */
async function gstSetup() {
  const row = await one("SELECT value FROM settings WHERE key = 'invoice'")
  const gstin = String(row?.value?.gstin ?? '').trim()
  const rate = Number(row?.value?.gstRate ?? 5)
  return { gstin, registered: gstin.length > 0, rate: Number.isFinite(rate) && rate >= 0 ? rate : 5 }
}

adminAccountsRouter.get('/accounts/settings', async (_req, res) => {
  ok(res, { ...(await accountSettings()), gst: await gstSetup(), expenseCategories: EXPENSE_CATEGORIES, incomeCategories: INCOME_CATEGORIES, notInProfit: NOT_PL.filter((c) => c !== 'Equipment') })
})

adminAccountsRouter.put('/accounts/settings', async (req, res) => {
  const b = parse(
    z.object({
      booksFrom: date.nullable(),
      openingCash: z.number().int().min(-1_000_000_000).max(1_000_000_000),
      openingBank: z.number().int().min(-1_000_000_000).max(1_000_000_000),
      claimInputGst: z.boolean(),
    }),
    req.body,
  )
  await query(
    `INSERT INTO settings (key, value, updated_at) VALUES ('accounts', $1, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [JSON.stringify(b)],
  )
  ok(res, b)
})

// ---- Expenses, other income and cash/bank transfers ----

const entryBody = z
  .object({
    kind: z.enum(['EXPENSE', 'INCOME', 'TRANSFER']),
    date: date.optional(),
    category: z.string().trim().max(40).default(''),
    description: z.string().trim().max(200).default(''),
    amount: paise.refine((v) => v > 0, 'Enter the amount'),
    gstAmount: paise.default(0),
    method: z.enum(PAY_METHODS),
    transferTo: z.enum(['CASH', 'BANK']).nullable().optional(),
    supplierId: z.string().nullable().optional(),
    reference: z.string().trim().max(100).default(''),
  })
  .superRefine((b, ctx) => {
    if (b.gstAmount > b.amount) ctx.addIssue({ code: 'custom', path: ['gstAmount'], message: 'GST can’t be more than the amount' })
    if (b.kind === 'TRANSFER') {
      const from = b.method === 'CASH' ? 'CASH' : 'BANK'
      if (!b.transferTo || b.transferTo === from) ctx.addIssue({ code: 'custom', path: ['transferTo'], message: 'Move money between cash and bank' })
    } else if (!b.category) ctx.addIssue({ code: 'custom', path: ['category'], message: 'Pick a category' })
  })

const entryJson = (e: any) => ({
  id: e.id,
  kind: e.kind,
  date: e.entry_date,
  category: e.category,
  description: e.description,
  amount: e.amount,
  gstAmount: e.gst_amount,
  method: e.method,
  transferTo: e.transfer_to,
  supplier: e.supplier_id ? { id: e.supplier_id, name: e.supplier_name } : null,
  reference: e.reference,
  inProfit: !NOT_PL.includes(e.category),
  createdAt: e.created_at,
})
const ENTRY_SELECT = 'SELECT e.*, s.name AS supplier_name FROM money_entries e LEFT JOIN suppliers s ON s.id = e.supplier_id'

adminAccountsRouter.get('/money', async (req, res) => {
  const { from, to } = range(req.query)
  const params: unknown[] = [from, to]
  let extra = ''
  if (typeof req.query.kind === 'string' && ['EXPENSE', 'INCOME', 'TRANSFER'].includes(req.query.kind)) {
    params.push(req.query.kind)
    extra = ' AND e.kind = $3'
  }
  const rows = await query(`${ENTRY_SELECT} WHERE e.entry_date BETWEEN $1 AND $2${extra} ORDER BY e.entry_date DESC, e.created_at DESC LIMIT 1000`, params)
  const byCategory = new Map<string, { kind: string; category: string; amount: number; count: number }>()
  for (const r of rows.filter((x) => x.kind !== 'TRANSFER')) {
    const key = `${r.kind}|${r.category}`
    const c = byCategory.get(key) ?? { kind: r.kind, category: r.category, amount: 0, count: 0 }
    c.amount += r.amount
    c.count++
    byCategory.set(key, c)
  }
  ok(res, { from, to, entries: rows.map(entryJson), byCategory: [...byCategory.values()].sort((a, b) => b.amount - a.amount) })
})

adminAccountsRouter.post('/money', async (req, res) => {
  const b = parse(entryBody, req.body)
  const row = await one(
    `INSERT INTO money_entries (kind, entry_date, category, description, amount, gst_amount, method, transfer_to, supplier_id, reference, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
    [
      b.kind,
      b.date ?? todayIST(),
      b.kind === 'TRANSFER' ? (b.transferTo === 'BANK' ? 'Cash deposited in bank' : 'Cash withdrawn from bank') : b.category,
      b.description,
      b.amount,
      b.kind === 'TRANSFER' ? 0 : b.gstAmount,
      b.method,
      b.kind === 'TRANSFER' ? b.transferTo : null,
      b.supplierId || null,
      b.reference,
      req.user!.id,
    ],
  )
  ok(res, entryJson(await one(`${ENTRY_SELECT} WHERE e.id = $1`, [row.id])), 201)
})

adminAccountsRouter.put('/money/:id', async (req, res) => {
  const cur = await one('SELECT id FROM money_entries WHERE id = $1', [req.params.id])
  if (!cur) throw notFound('Entry not found')
  const b = parse(entryBody, req.body)
  await query(
    `UPDATE money_entries SET kind = $2, entry_date = $3, category = $4, description = $5, amount = $6, gst_amount = $7, method = $8,
            transfer_to = $9, supplier_id = $10, reference = $11, updated_at = now() WHERE id = $1`,
    [
      cur.id,
      b.kind,
      b.date ?? todayIST(),
      b.kind === 'TRANSFER' ? (b.transferTo === 'BANK' ? 'Cash deposited in bank' : 'Cash withdrawn from bank') : b.category,
      b.description,
      b.amount,
      b.kind === 'TRANSFER' ? 0 : b.gstAmount,
      b.method,
      b.kind === 'TRANSFER' ? b.transferTo : null,
      b.supplierId || null,
      b.reference,
    ],
  )
  ok(res, entryJson(await one(`${ENTRY_SELECT} WHERE e.id = $1`, [cur.id])))
})

adminAccountsRouter.delete('/money/:id', async (req, res) => {
  const r = await query('DELETE FROM money_entries WHERE id = $1 RETURNING id', [req.params.id])
  if (!r.length) throw notFound('Entry not found')
  noContent(res)
})

// ---- Profit and loss + GST ----

export async function summary(from: string, to: string) {
  const [settings, gst] = await Promise.all([accountSettings(), gstSetup()])
  const kindness = `COALESCE((SELECT SUM(cc.amount) FROM campaign_contributions cc WHERE cc.order_id = o.id), 0)`
  const [orderSales, subSales, entries, bills, usage, cashIn, supplierPaid, invoiceGst] = await Promise.all([
    one(
      `SELECT COALESCE(SUM(o.total_amount), 0)::bigint AS total, COALESCE(SUM(${kindness}), 0)::bigint AS kindness,
              COUNT(*) FILTER (WHERE o.kind = 'FOOD')::int AS orders,
              COUNT(*) FILTER (WHERE o.kind = 'SPONSORSHIP')::int AS sponsorships,
              COALESCE(SUM(o.community_meals) FILTER (WHERE o.kind = 'SPONSORSHIP'), 0)::int AS sponsored_meals,
              COALESCE(SUM(o.total_amount) FILTER (WHERE o.kind = 'SPONSORSHIP'), 0)::bigint AS sponsored_amount
         FROM orders o WHERE ${countsAsSaleSql('o')} AND o.delivery_date BETWEEN $1 AND $2`,
      [from, to],
    ),
    one(
      `SELECT COALESCE(SUM(s.price), 0)::bigint AS total, COUNT(*)::int AS subs FROM subscriptions s
        WHERE ${countsAsSaleSql('s')} AND ${istDay('s.created_at')} BETWEEN $1 AND $2`,
      [from, to],
    ),
    query(
      `SELECT kind, category, SUM(amount)::bigint AS amount, SUM(gst_amount)::bigint AS gst FROM money_entries
        WHERE kind <> 'TRANSFER' AND entry_date BETWEEN $1 AND $2 GROUP BY 1, 2 ORDER BY 3 DESC`,
      [from, to],
    ),
    one(
      `SELECT COALESCE(SUM(subtotal), 0)::bigint AS subtotal, COALESCE(SUM(gst_amount), 0)::bigint AS gst, COALESCE(SUM(total), 0)::bigint AS total, COUNT(*)::int AS bills
         FROM purchases WHERE status = 'RECEIVED' AND bill_date BETWEEN $1 AND $2`,
      [from, to],
    ),
    // Stock used and wasted, valued at each item's average purchase price.
    query(
      `WITH cost AS (SELECT stock_item_id, SUM(qty * unit_cost) / NULLIF(SUM(qty), 0) AS c FROM stock_moves
                      WHERE kind IN ('PURCHASE', 'OPENING') AND unit_cost IS NOT NULL AND qty > 0 GROUP BY 1)
       SELECT m.kind, COALESCE(-SUM(m.qty * COALESCE(cost.c, i.last_price, 0)), 0) AS value
         FROM stock_moves m JOIN stock_items i ON i.id = m.stock_item_id LEFT JOIN cost ON cost.stock_item_id = m.stock_item_id
        WHERE m.kind IN ('USAGE', 'WASTAGE') AND m.moved_on BETWEEN $1 AND $2 GROUP BY 1`,
      [from, to],
    ),
    query(`SELECT ${acct('method')} AS account, SUM(amount)::bigint AS amount FROM payments WHERE ${istDay('received_at')} BETWEEN $1 AND $2 GROUP BY 1`, [from, to]),
    one('SELECT COALESCE(SUM(amount), 0)::bigint AS amount FROM supplier_payments WHERE paid_on BETWEEN $1 AND $2', [from, to]),
    invoicesGst(from, to),
  ])
  const claim = settings.claimInputGst && gst.registered
  // Food sales: what customers pay, less kindness contributions (passed on to feed community dogs).
  const foodGross = orderSales!.total - orderSales!.kindness + subSales!.total
  const salesGst = gst.registered ? Math.round((foodGross * gst.rate) / (100 + gst.rate)) : 0
  const plIncome = entries.filter((e) => e.kind === 'INCOME' && !NOT_PL.includes(e.category))
  const plExpense = entries.filter((e) => e.kind === 'EXPENSE' && !NOT_PL.includes(e.category))
  const otherIncome = plIncome.reduce((n, e) => n + e.amount - (gst.registered ? e.gst : 0), 0)
  const otherIncomeGst = gst.registered ? plIncome.reduce((n, e) => n + e.gst, 0) : 0
  const expenseLines = plExpense.map((e) => ({ category: e.category, amount: claim ? e.amount - e.gst : e.amount, gst: e.gst }))
  const expenses = expenseLines.reduce((n, e) => n + e.amount, 0)
  const purchases = claim ? bills!.subtotal : bills!.total
  const netSales = foodGross - salesGst
  const grossProfit = netSales - purchases
  const profit = grossProfit + otherIncome - expenses
  // Input GST on every expense, including ones kept out of profit (equipment bought with a GST bill).
  const inputGst = bills!.gst + entries.filter((e) => e.kind === 'EXPENSE').reduce((n, e) => n + e.gst, 0)
  const outputGst = salesGst + otherIncomeGst
  const stockUse = (k: string) => Math.round(Number(usage.find((u) => u.kind === k)?.value ?? 0))
  const cash = (a: string) => cashIn.find((c) => c.account === a)?.amount ?? 0
  return {
    from,
    to,
    settings,
    gst,
    profitAndLoss: {
      sales: { gross: foodGross, gst: salesGst, net: netSales, orders: orderSales!.orders, subscriptions: subSales!.subs, kindnessPassedOn: orderSales!.kindness,
        // Streetie meals sponsored with no food (₹15 a meal incl. GST). Included in gross sales above, since GST applies.
        sponsorships: { count: orderSales!.sponsorships, meals: orderSales!.sponsored_meals, amount: orderSales!.sponsored_amount } },
      purchases: { amount: purchases, bills: bills!.bills },
      grossProfit,
      otherIncome: { amount: otherIncome, lines: plIncome.map((e) => ({ category: e.category, amount: e.amount - (gst.registered ? e.gst : 0) })) },
      expenses: { amount: expenses, lines: expenseLines },
      profit,
      margin: netSales > 0 ? Math.round((profit / netSales) * 1000) / 10 : null,
      outsideProfit: entries.filter((e) => NOT_PL.includes(e.category)).map((e) => ({ kind: e.kind, category: e.category, amount: e.amount })),
      stock: { used: stockUse('USAGE'), wasted: stockUse('WASTAGE') },
    },
    gstSummary: {
      registered: gst.registered,
      rate: gst.rate,
      outputGst,
      inputGst,
      claimInputGst: claim,
      payable: outputGst - (claim ? inputGst : 0),
      fromInvoices: invoiceGst,
      inputFromBills: bills!.gst,
      inputFromExpenses: inputGst - bills!.gst,
    },
    moneyMoved: {
      fromCustomers: { cash: cash('CASH'), bank: cash('BANK') },
      toSuppliers: supplierPaid!.amount,
      otherIncome: entries.filter((e) => e.kind === 'INCOME').reduce((n, e) => n + e.amount, 0),
      expenses: entries.filter((e) => e.kind === 'EXPENSE').reduce((n, e) => n + e.amount, 0),
    },
  }
}

/** GST on customer invoices issued in the period, when invoices are in use. */
async function invoicesGst(from: string, to: string) {
  const exists = await one("SELECT to_regclass('public.invoices') IS NOT NULL AS ok")
  if (!exists?.ok) return null
  const row = await one(
    `SELECT COUNT(*)::int AS invoices,
            COALESCE(SUM(COALESCE((data->'gst'->>'cgst')::numeric, 0) + COALESCE((data->'gst'->>'sgst')::numeric, 0) + COALESCE((data->'gst'->>'igst')::numeric, 0)), 0)::bigint AS gst
       FROM invoices WHERE ${istDay('created_at')} BETWEEN $1 AND $2`,
    [from, to],
  ).catch(() => null)
  return row ? { invoices: row.invoices, gst: row.gst } : null
}

adminAccountsRouter.get('/accounts/summary', async (req, res) => {
  const { from, to } = range(req.query)
  const [s, balances, payables, receivables, stock] = await Promise.all([
    summary(from, to),
    bookBalances(to),
    one(
      `SELECT (SELECT COALESCE(SUM(total), 0) FROM purchases WHERE status = 'RECEIVED')::bigint - (SELECT COALESCE(SUM(amount), 0) FROM supplier_payments)::bigint AS owed`,
    ),
    one(
      `SELECT (SELECT COALESCE(SUM(GREATEST(o.total_amount - o.paid_amount, 0)), 0) FROM orders o WHERE ${countsAsSaleSql('o')})::bigint
            + (SELECT COALESCE(SUM(GREATEST(s.price - s.paid_amount, 0)), 0) FROM subscriptions s WHERE ${countsAsSaleSql('s')})::bigint AS due`,
    ),
    stockLevels(),
  ])
  ok(res, {
    ...s,
    position: {
      cash: balances.CASH,
      bank: balances.BANK,
      owedToSuppliers: payables?.owed ?? 0,
      owedByCustomers: receivables?.due ?? 0,
      stockValue: stock.filter((i) => i.isActive).reduce((n, i) => n + i.value, 0),
    },
  })
})

// ---- Cash and bank books ----

/** Every movement of money in or out, with the book it belongs to. amount: + in, - out. */
const BOOK_ROWS = `
  SELECT 'customer' AS source, pay.id, ${istDay('pay.received_at')} AS day, pay.received_at AS at, ${acct('pay.method')} AS account,
         pay.amount, 'Customer payment' AS category,
         CASE WHEN o.kind = 'SPONSORSHIP' THEN 'Streetie meals sponsored (' || o.community_meals || ')'
              WHEN pay.order_id IS NOT NULL THEN 'Order for ' || to_char(o.delivery_date, 'DD Mon') ELSE COALESCE(s.plan_name, m.name, 'Subscription') END AS description,
         COALESCE(u.name, '') AS party, COALESCE(pay.method, '') AS method, 0 AS gst, '' AS reference
    FROM payments pay LEFT JOIN orders o ON o.id = pay.order_id LEFT JOIN subscriptions s ON s.id = pay.subscription_id
    LEFT JOIN meal_plans m ON m.id = s.meal_plan_id LEFT JOIN users u ON u.id = COALESCE(o.user_id, s.user_id)
  UNION ALL
  SELECT lower(e.kind), e.id, e.entry_date, e.created_at, ${acct('e.method')},
         CASE WHEN e.kind = 'INCOME' THEN e.amount ELSE -e.amount END, e.category, e.description, COALESCE(sup.name, ''), e.method, e.gst_amount, e.reference
    FROM money_entries e LEFT JOIN suppliers sup ON sup.id = e.supplier_id
  UNION ALL
  SELECT 'transfer', e.id, e.entry_date, e.created_at, e.transfer_to, e.amount, e.category, e.description, '', e.method, 0, e.reference
    FROM money_entries e WHERE e.kind = 'TRANSFER'
  UNION ALL
  SELECT 'supplier', sp.id, sp.paid_on, sp.created_at, ${acct('sp.method')}, -sp.amount, 'Supplier payment',
         COALESCE('Bill ' || NULLIF(p.bill_no, ''), p.number, 'On account') || CASE WHEN sp.note <> '' THEN ' · ' || sp.note ELSE '' END,
         sup.name, sp.method, 0, sp.reference
    FROM supplier_payments sp JOIN suppliers sup ON sup.id = sp.supplier_id LEFT JOIN purchases p ON p.id = sp.purchase_id`

/** Cash and bank balance at the end of a day: opening balances plus everything since the books started. */
async function bookBalances(asOf: string) {
  const s = await accountSettings()
  const rows = await query(
    `SELECT account, COALESCE(SUM(amount), 0)::bigint AS amount FROM (${BOOK_ROWS}) b WHERE day <= $1 AND day >= COALESCE($2::date, '1900-01-01') GROUP BY 1`,
    [asOf, s.booksFrom],
  )
  const sum = (a: string) => rows.find((r) => r.account === a)?.amount ?? 0
  return { CASH: s.openingCash + sum('CASH'), BANK: s.openingBank + sum('BANK') }
}

adminAccountsRouter.get('/accounts/book', async (req, res) => {
  const { from, to } = range(req.query)
  const account = req.query.account === 'BANK' ? 'BANK' : 'CASH'
  const s = await accountSettings()
  const start = s.booksFrom && s.booksFrom > from ? s.booksFrom : from
  const opening = (await bookBalances(addDays(start, -1)))[account]
  const rows = await query(
    `SELECT * FROM (${BOOK_ROWS}) b WHERE account = $1 AND day BETWEEN $2 AND $3 ORDER BY day, at`,
    [account, start, to],
  )
  let balance = opening
  const lines = rows.map((r) => {
    balance += r.amount
    return {
      source: r.source,
      id: r.id,
      date: r.day,
      category: r.category,
      description: r.description,
      party: r.party,
      method: r.method,
      moneyIn: r.amount > 0 ? r.amount : 0,
      moneyOut: r.amount < 0 ? -r.amount : 0,
      balance,
    }
  })
  ok(res, {
    account,
    from: start,
    to,
    opening,
    closing: balance,
    totalIn: lines.reduce((n, l) => n + l.moneyIn, 0),
    totalOut: lines.reduce((n, l) => n + l.moneyOut, 0),
    lines: lines.reverse(),
  })
})

// ---- Exports for the accountant ----

adminAccountsRouter.get('/export/daybook.csv', async (req, res) => {
  const { from, to } = range(req.query)
  const rows = await query(`SELECT * FROM (${BOOK_ROWS}) b WHERE day BETWEEN $1 AND $2 ORDER BY day, at`, [from, to])
  sendCsv(
    res,
    `daybook-${from}-to-${to}.csv`,
    ['Date', 'Book', 'Type', 'Category', 'Description', 'Party', 'Paid by', 'Money in (₹)', 'Money out (₹)', 'GST included (₹)', 'Reference'],
    rows.map((r) => [
      r.day,
      r.account === 'CASH' ? 'Cash' : 'Bank',
      { customer: 'Customer payment', income: 'Income', expense: 'Expense', transfer: 'Transfer', supplier: 'Supplier payment' }[r.source as string] ?? r.source,
      r.category,
      r.description,
      r.party,
      r.method,
      r.amount > 0 ? rupeeCell(r.amount) : '',
      r.amount < 0 ? rupeeCell(-r.amount) : '',
      r.gst ? rupeeCell(r.gst) : '',
      r.reference,
    ]),
  )
})

adminAccountsRouter.get('/export/expenses.csv', async (req, res) => {
  const { from, to } = range(req.query)
  const rows = await query(`${ENTRY_SELECT} WHERE e.entry_date BETWEEN $1 AND $2 ORDER BY e.entry_date, e.created_at`, [from, to])
  sendCsv(
    res,
    `expenses-and-income-${from}-to-${to}.csv`,
    ['Date', 'Type', 'Category', 'Description', 'Supplier', 'Paid by', 'Amount (₹)', 'GST included (₹)', 'Amount before GST (₹)', 'In profit and loss', 'Reference'],
    rows.map((e) => [
      e.entry_date,
      { EXPENSE: 'Expense', INCOME: 'Income', TRANSFER: 'Transfer' }[e.kind as string],
      e.category,
      e.description,
      e.supplier_name ?? '',
      e.method,
      rupeeCell(e.amount),
      rupeeCell(e.gst_amount),
      rupeeCell(e.amount - e.gst_amount),
      e.kind === 'TRANSFER' || NOT_PL.includes(e.category) ? 'No' : 'Yes',
      e.reference,
    ]),
  )
})

adminAccountsRouter.get('/export/purchases.csv', async (req, res) => {
  const { from, to } = range(req.query)
  const rows = await query(
    `SELECT p.*, s.name AS supplier, s.gstin, l.description, l.qty, l.unit, l.unit_price, l.gst_rate, l.amount, l.gst_amount AS line_gst
       FROM purchases p JOIN suppliers s ON s.id = p.supplier_id JOIN purchase_lines l ON l.purchase_id = p.id
      WHERE p.status = 'RECEIVED' AND p.bill_date BETWEEN $1 AND $2 ORDER BY p.bill_date, p.number, l.sort_order`,
    [from, to],
  )
  sendCsv(
    res,
    `supplier-bills-${from}-to-${to}.csv`,
    ['Bill date', 'Our number', 'Supplier bill no', 'Supplier', 'Supplier GSTIN', 'Item', 'Quantity', 'Unit', 'Rate before GST (₹)', 'GST %', 'Amount before GST (₹)', 'GST (₹)', 'Line total (₹)', 'Due date'],
    rows.map((r) => [
      r.bill_date,
      r.number,
      r.bill_no,
      r.supplier,
      r.gstin ?? '',
      r.description,
      Number(r.qty),
      r.unit,
      rupeeCell(r.unit_price),
      Number(r.gst_rate),
      rupeeCell(r.amount),
      rupeeCell(r.line_gst),
      rupeeCell(r.amount + r.line_gst),
      r.due_date ?? '',
    ]),
  )
})

adminAccountsRouter.get('/export/profit-and-loss.csv', async (req, res) => {
  const { from, to } = range(req.query)
  const s = await summary(from, to)
  const pl = s.profitAndLoss
  const g = s.gstSummary
  const rows: unknown[][] = [
    ['Profit and loss', `${from} to ${to}`, ''],
    ['Food sales (incl. GST)', '', rupeeCell(pl.sales.gross)],
    ['Less GST on sales', '', rupeeCell(-pl.sales.gst)],
    ['Net sales', '', rupeeCell(pl.sales.net)],
    [g.claimInputGst ? 'Ingredient and supply bills (before GST)' : 'Ingredient and supply bills', '', rupeeCell(-pl.purchases.amount)],
    ['Gross profit', '', rupeeCell(pl.grossProfit)],
    ...pl.otherIncome.lines.map((l) => ['Other income', l.category, rupeeCell(l.amount)]),
    ...pl.expenses.lines.map((l) => ['Expense', l.category, rupeeCell(-l.amount)]),
    ['Net profit', '', rupeeCell(pl.profit)],
    ['', '', ''],
    ['Not in profit and loss', '', ''],
    ...pl.outsideProfit.map((l) => [l.kind === 'INCOME' ? 'Money in' : 'Money out', l.category, rupeeCell(l.kind === 'INCOME' ? l.amount : -l.amount)]),
    ['Kindness contributions passed on', '', rupeeCell(pl.sales.kindnessPassedOn)],
    ['Stock used in cooking (at cost)', '', rupeeCell(pl.stock.used)],
    ['Stock wasted (at cost)', '', rupeeCell(pl.stock.wasted)],
    ['', '', ''],
    ['GST summary', g.registered ? `Rate ${g.rate}%` : 'No GSTIN in invoice settings', ''],
    ['GST collected on sales', '', rupeeCell(g.outputGst)],
    ['GST paid on bills', '', rupeeCell(g.inputFromBills)],
    ['GST paid on expenses', '', rupeeCell(g.inputFromExpenses)],
    ['Net GST to pay', g.claimInputGst ? 'after input credit' : 'input credit not claimed', rupeeCell(g.payable)],
    ...(g.fromInvoices ? [['GST on invoices issued', `${g.fromInvoices.invoices} invoices`, rupeeCell(g.fromInvoices.gst)]] : []),
  ]
  sendCsv(res, `profit-and-loss-${from}-to-${to}.csv`, ['Line', 'Detail', 'Amount (₹)'], rows)
})

adminAccountsRouter.get('/export/stock.csv', async (_req, res) => {
  const items = await stockLevels()
  sendCsv(
    res,
    `stock-${todayIST()}.csv`,
    ['Item', 'Category', 'Unit', 'On hand', 'Average cost per unit (₹)', 'Value (₹)', 'Use per day (last 14 days)', 'Reorder level', 'Low', 'Suggested order', 'Usual supplier'],
    items
      .filter((i) => i.isActive)
      .map((i) => [i.name, i.category, i.unit, round3(i.onHand), rupeeCell(i.avgCost), rupeeCell(i.value), i.avgDailyUse, i.reorderLevel, i.low ? 'Yes' : '', i.suggestedOrder || '', i.supplier?.name ?? '']),
  )
})
