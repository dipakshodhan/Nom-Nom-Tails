import { Router } from 'express'
import { z } from 'zod'
import { addMonths, billsForMonth, isMonth, monthEnd, monthStart, payroll, r2 } from '../communityFood.js'
import { todayIST } from '../dates.js'
import { one, query, tx } from '../db.js'
import { badRequest, conflict, notFound, ok, parse } from '../http.js'
import { EXPENSE_CATEGORIES, NOT_PL, summary } from './adminAccounts.js'

/**
 * The whole business month by month (owner only): community food + website shop sales, expenses by
 * category, profit, kg and money still to collect, for one financial year (April to March).
 *
 * Each figure is the one the owner typed for the month (account_months), or, when that is empty, what
 * the app works out: community bills, shop sales, purchases, payroll and expense entries.
 */
export const adminBusinessRouter = Router()

export const MONTH_CATEGORIES = EXPENSE_CATEGORIES.filter((c) => !NOT_PL.includes(c))

/** Category names used before December 2026, so older entries land in today's categories. */
const OLD_NAMES: Record<string, string> = {
  Rent: 'Rent and bills',
  'Electricity & water': 'Rent and bills',
  'Phone & internet': 'Rent and bills',
  'Salaries & wages': 'Staff',
  'Gas & fuel': 'Fuel',
  Packaging: 'Supplies',
  'Kitchen supplies': 'Supplies',
  'Delivery & transport': 'Delivery and transport',
  'Repairs & maintenance': 'Equipment and setup',
  'Software & apps': 'Technology',
  'Licences & fees': 'Legal and admin',
  'Professional fees': 'Legal and admin',
  'Ingredients (no bill)': 'Ingredients',
}
const categoryOf = (c: string) => (MONTH_CATEGORIES.includes(c) ? c : (OLD_NAMES[c] ?? 'Other'))
const fyOf = (month: string) => Number(month.slice(0, 4)) - (month.slice(5) < '04' ? 1 : 0)

/** What the app itself knows about a month. Community figures only from the first month kept in the app. */
async function fromApp(month: string, communityFrom: string | null) {
  const community = communityFrom !== null && month >= communityFrom
  const [shop, bills, pay, bought] = await Promise.all([
    summary(monthStart(month), monthEnd(month)),
    community ? billsForMonth(month) : null,
    community ? payroll(month) : null,
    one('SELECT COALESCE(SUM(total_paise), 0)::bigint AS total FROM cf_purchases WHERE bought_on BETWEEN $1 AND $2', [monthStart(month), monthEnd(month)]),
  ])
  const pl = shop.profitAndLoss
  const expenses = new Map<string, number>()
  const add = (category: string, amount: number) => amount && expenses.set(category, (expenses.get(category) ?? 0) + amount)
  for (const l of pl.expenses.lines) add(categoryOf(l.category), l.amount)
  add('Ingredients', pl.purchases.amount + bought!.total)
  add('Staff', pay?.totalPaise ?? 0)
  const rows = bills?.rows ?? []
  const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((n, r) => n + f(r), 0)
  return {
    shop: pl.sales.net,
    otherIncome: pl.otherIncome.amount,
    expenses,
    billed: community ? sum((r) => r.bill?.totalPaise ?? 0) : null,
    received: community ? sum((r) => r.receivedPaise) : null,
    outstanding: community ? sum((r) => Math.max(0, r.balancePaise)) : null,
    kg: community ? r2(sum((r) => r.bill?.kg ?? 0)) : null,
    spots: community ? sum((r) => r.bill?.lines.length ?? 0) : null,
  }
}

adminBusinessRouter.get('/accounts/year', async (req, res) => {
  const now = todayIST().slice(0, 7)
  const fy = req.query.fy === undefined ? fyOf(now) : Number(req.query.fy)
  if (!Number.isInteger(fy) || fy < 2020 || fy > fyOf(now)) throw badRequest('Pick a financial year')
  const months = Array.from({ length: 12 }, (_, i) => addMonths(`${fy}-04`, i))
  const [typed, typedExpenses, first, firstTyped] = await Promise.all([
    query('SELECT * FROM account_months WHERE month BETWEEN $1 AND $2', [months[0], months[11]]),
    query('SELECT * FROM account_month_expenses WHERE month BETWEEN $1 AND $2', [months[0], months[11]]),
    one('SELECT min(opening_month) AS m FROM cf_accounts'),
    one('SELECT min(month) AS m FROM account_months'),
  ])
  const out = []
  // One month at a time: each one runs a dozen queries, and the pool is shared with the live shop.
  for (const month of months.filter((m) => m <= now)) {
    const app = await fromApp(month, first?.m ?? null)
    const t = typed.find((x) => x.month === month)
    const mine = typedExpenses.filter((x) => x.month === month)
    const pick = (key: string, appValue: number | null): number | null => (t?.[key] == null ? appValue : Number(t[key]))
    const expenses = MONTH_CATEGORIES.map((category) => {
      const own = mine.find((x) => x.category === category)
      const fromTheApp = app.expenses.get(category) ?? 0
      return { category, amount: own ? own.amount_paise : fromTheApp, typed: !!own, app: fromTheApp, details: own?.details ?? '' }
    })
    const billed = pick('billed_paise', app.billed)
    const income = (billed ?? 0) + app.shop + app.otherIncome
    const spent = expenses.reduce((n, e) => n + e.amount, 0)
    out.push({
      month,
      current: month === now,
      hasFigures: income > 0 || spent > 0,
      sales: { community: billed, shop: app.shop, other: app.otherIncome, total: income },
      received: pick('received_paise', app.received),
      outstanding: pick('outstanding_paise', app.outstanding),
      kg: pick('kg', app.kg),
      spots: pick('spots', app.spots),
      expenses,
      spent,
      profit: income - spent,
      notes: t?.notes ?? '',
      savedAt: t?.updated_at ?? null,
      // What was typed and what the app has, so the edit form can show both.
      typed: { billed: t?.billed_paise ?? null, received: t?.received_paise ?? null, outstanding: t?.outstanding_paise ?? null, kg: t?.kg == null ? null : Number(t.kg), spots: t?.spots ?? null },
      app: { billed: app.billed, received: app.received, outstanding: app.outstanding, kg: app.kg, spots: app.spots },
    })
  }
  const firstFy = Math.min(fyOf(now), ...[first?.m, firstTyped?.m].filter(Boolean).map((m) => fyOf(m)))
  ok(res, { fy, years: Array.from({ length: fyOf(now) - firstFy + 1 }, (_, i) => fyOf(now) - i), categories: MONTH_CATEGORIES, months: out })
})

const paise = z.number().int('Amounts are whole paise').min(0, 'Amounts can’t be below zero').max(1_000_000_000, 'That amount is too big').nullable()
const monthBody = z.object({
  /** savedAt from when the form was opened, so an older open form can't undo a newer save. */
  savedAt: z.string().nullable(),
  billed: paise,
  received: paise,
  outstanding: paise,
  kg: z.number().min(0).max(1_000_000).nullable(),
  spots: z.number().int().min(0).max(100_000).nullable(),
  notes: z.string().trim().max(500).default(''),
  expenses: z
    .array(z.object({ category: z.enum(MONTH_CATEGORIES as [string, ...string[]]), amount: paise, details: z.string().trim().max(500).default('') }))
    .refine((l) => new Set(l.map((e) => e.category)).size === l.length, 'Each category can be there once'),
})

/** Saves the whole month: an empty amount goes back to what the app works out. */
adminBusinessRouter.put('/accounts/month/:month', async (req, res) => {
  const { month } = req.params
  if (!isMonth(month)) throw notFound('Month not found')
  if (month > todayIST().slice(0, 7)) throw badRequest('That month hasn’t started yet')
  const b = parse(monthBody, req.body)
  await tx(async (db) => {
    const { rows: [saved] } = await db.query('SELECT updated_at FROM account_months WHERE month = $1 FOR UPDATE', [month])
    if ((saved?.updated_at.toISOString() ?? null) !== b.savedAt) throw conflict('This month was changed somewhere else after you opened it. Close this, refresh the page and make your change again.')
    await db.query(
      `INSERT INTO account_months (month, billed_paise, received_paise, outstanding_paise, kg, spots, notes, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (month) DO UPDATE SET billed_paise = $2, received_paise = $3, outstanding_paise = $4, kg = $5, spots = $6, notes = $7, updated_by = $8, updated_at = now()`,
      [month, b.billed, b.received, b.outstanding, b.kg, b.spots, b.notes, req.user!.id],
    )
    await db.query('DELETE FROM account_month_expenses WHERE month = $1', [month])
    for (const e of b.expenses) {
      if (e.amount === null) continue
      await db.query('INSERT INTO account_month_expenses (month, category, amount_paise, details) VALUES ($1, $2, $3, $4)', [month, e.category, e.amount, e.details])
    }
  })
  ok(res, { month })
})
