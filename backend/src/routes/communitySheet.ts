import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { Router } from 'express'
import { one, query } from '../db.js'
import { todayIST } from '../dates.js'
import { badRequest, notFound, ok } from '../http.js'
import { datesBetween, isMonth, loadItems, loadSchedule, loadSpots, monthEnd, monthName, monthStart, r2, setting } from '../communityFood.js'

/**
 * Read-only feed of one month of the community food section for the owner's Google Sheet
 * (/api/community-sheet/:month). The Apps Script in the sheet pulls it every few minutes and
 * writes the calendar and payment log into the month's tabs. It is guarded by a long random key
 * that the owner creates, and can replace or switch off, under Customers > Google Sheet sync.
 */
export const communitySheetRouter = Router()

export type SheetSync = { key: string; createdAt: string; lastPullAt: string }
export const SHEET_SYNC_OFF: SheetSync = { key: '', createdAt: '', lastPullAt: '' }

const digest = (v: string) => createHash('sha256').update(v).digest()
export const newSheetKey = () => randomBytes(24).toString('base64url')

async function saveSync(v: SheetSync) {
  await query('INSERT INTO cf_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', ['sheet_sync', JSON.stringify(v)])
}
export { saveSync as saveSheetSync }

communitySheetRouter.get('/:month', async (req, res) => {
  const sync = await setting('sheet_sync', SHEET_SYNC_OFF)
  const given = String(req.get('x-sheet-key') ?? '')
  // Same answer for "sync off" and "wrong key", compared in constant time.
  if (!sync.key || !given || !timingSafeEqual(digest(given), digest(sync.key))) throw notFound('Not found')
  const m = String(req.params.month)
  if (!isMonth(m)) throw badRequest('Pick a month (YYYY-MM)')
  const from = monthStart(m)
  const to = monthEnd(m)
  const [spots, items, schedule, payments] = await Promise.all([
    loadSpots(),
    loadItems(),
    loadSchedule(from, to),
    query(
      `SELECT p.paid_on, p.amount_paise, p.method, p.reference, p.notes, a.name
         FROM cf_payments p JOIN cf_accounts a ON a.id = p.account_id
        WHERE p.month = $1 ORDER BY p.paid_on, p.created_at, lower(a.name)`,
      [m],
    ),
  ])
  const accounts = new Map((await query('SELECT id, delivery_charge_paise FROM cf_accounts')).map((a) => [a.id, a]))
  const itemName = new Map(items.map((i) => [i.id, i.name]))
  const dates = datesBetween(from, to)
  const charged = new Set<string>()
  await saveSync({ ...sync, lastPullAt: new Date().toISOString() })
  ok(res, {
    month: m,
    title: monthName(m),
    dates,
    rows: spots.map((s) => ({
      name: s.name,
      area: s.area,
      contact: s.phone || s.account_phone || '',
      item: itemName.get(s.item_id) ?? '',
      route: s.route_name ?? '',
      package: s.packing_note ?? '',
      isActive: s.is_active,
      days: dates.map((d) => r2(schedule.kg(s.id, d))),
      price: s.price_paise / 100,
      // Delivery is charged per bill; the sheet keeps it on the bill's first row.
      delivery: charged.has(s.account_id) ? 0 : (charged.add(s.account_id), (accounts.get(s.account_id)?.delivery_charge_paise ?? 0) / 100),
      account: s.account_name,
    })),
    payments: payments.map((p) => ({ date: p.paid_on, customer: p.name, amount: p.amount_paise / 100, method: p.method, reference: p.reference, notes: p.notes })),
    asOf: new Date().toISOString(),
    today: todayIST(),
  })
})

/** The owner's view of the sync (key shown so the script can be copied again). */
export async function sheetSyncStatus() {
  const s = await setting('sheet_sync', SHEET_SYNC_OFF)
  return { on: !!s.key, key: s.key, createdAt: s.createdAt, lastPullAt: s.lastPullAt }
}
export async function sheetSyncOff() {
  await one(`DELETE FROM cf_settings WHERE key = 'sheet_sync' RETURNING key`)
}
