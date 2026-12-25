import { Router } from 'express'
import { z } from 'zod'
import { one, query, tx } from '../db.js'
import { addDays, isValidDate, todayIST } from '../dates.js'
import { badRequest, conflict, noContent, notFound, ok, parse, parsePatch } from '../http.js'
import { readSizing } from '../sizing.js'
import { autoRecordUsage, planUsage, recordUsage, round3, STOCK_CATEGORIES, stockLevels, UNITS } from '../stock.js'

/** Stock of raw ingredients and packaging (owner only: not in the staff allowlist). */
export const adminStockRouter = Router()

const date = z.string().refine(isValidDate, 'Pick a date')
const qty = z.number().finite().min(0).max(1_000_000)
const MOVE_LABELS: Record<string, string> = { OPENING: 'Opening stock', PURCHASE: 'Bought', USAGE: 'Cooking', WASTAGE: 'Wastage', ADJUST: 'Count correction' }

const moveJson = (m: any) => ({
  id: m.id,
  itemId: m.stock_item_id,
  item: m.item_name,
  unit: m.unit,
  date: m.moved_on,
  kind: m.kind,
  label: MOVE_LABELS[m.kind] ?? m.kind,
  qty: Number(m.qty),
  unitCost: m.unit_cost,
  note: m.note,
  purchaseId: m.purchase_id ?? null,
  purchaseNumber: m.purchase_number ?? null,
  cookDate: m.cook_date,
  by: m.by_name ?? null,
  createdAt: m.created_at,
})
const MOVE_SELECT = `SELECT m.*, i.name AS item_name, i.unit, pl.purchase_id, p.number AS purchase_number, u.name AS by_name
  FROM stock_moves m JOIN stock_items i ON i.id = m.stock_item_id
  LEFT JOIN purchase_lines pl ON pl.id = m.purchase_line_id LEFT JOIN purchases p ON p.id = pl.purchase_id
  LEFT JOIN users u ON u.id = m.created_by`

// ---- Stock list ----

adminStockRouter.get('/stock', async (_req, res) => {
  await autoRecordUsage()
  const [items, recent, suppliers] = await Promise.all([
    stockLevels(),
    query(`${MOVE_SELECT} ORDER BY m.moved_on DESC, m.created_at DESC LIMIT 60`),
    query('SELECT id, name, phone FROM suppliers WHERE is_active ORDER BY lower(name)'),
  ])
  const active = items.filter((i) => i.isActive)
  ok(res, {
    items,
    categories: [...new Set([...STOCK_CATEGORIES, ...items.map((i) => i.category)])],
    units: UNITS,
    suppliers,
    recent: recent.map(moveJson),
    totals: { items: active.length, low: active.filter((i) => i.low).length, value: active.reduce((n, i) => n + i.value, 0) },
  })
})

/** Low stock, for the Today page. */
adminStockRouter.get('/stock/alerts', async (_req, res) => {
  await autoRecordUsage()
  const low = (await stockLevels()).filter((i) => i.low)
  ok(res, { low: low.map((i) => ({ id: i.id, name: i.name, unit: i.unit, onHand: i.onHand, suggestedOrder: i.suggestedOrder, daysLeft: i.daysLeft })) })
})

const itemBody = z.object({
  name: z.string().trim().min(1, 'Give it a name').max(80),
  category: z.string().trim().max(40).default('Other'),
  unit: z.enum(UNITS),
  recipeNames: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  perDelivery: qty.default(0),
  reorderLevel: qty.default(0),
  reorderQty: z.number().positive().max(1_000_000).nullable().optional(),
  supplierId: z.string().nullable().optional(),
  lastPrice: z.number().int().min(0).max(100_000_000).nullable().optional(),
  gstRate: z.number().min(0).max(40).default(0),
  isActive: z.boolean().default(true),
  /** Only when adding: what's in the kitchen right now. */
  openingStock: qty.optional(),
  openingDate: date.optional(),
})

async function checkName(name: string, id?: string) {
  const taken = await one('SELECT id FROM stock_items WHERE lower(name) = lower($1) AND id <> COALESCE($2, \'\')', [name, id ?? null])
  if (taken) throw conflict('You already have a stock item with this name.', [{ path: 'name', message: 'Name already used' }])
}

adminStockRouter.post('/stock/items', async (req, res) => {
  const b = parse(itemBody, req.body)
  await checkName(b.name)
  const id = await tx(async (c) => {
    const row = (
      await c.query(
        `INSERT INTO stock_items (name, category, unit, recipe_names, per_delivery, reorder_level, reorder_qty, supplier_id, last_price, gst_rate, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
        [b.name, b.category || 'Other', b.unit, b.recipeNames, b.perDelivery, b.reorderLevel, b.reorderQty ?? null, b.supplierId || null, b.lastPrice ?? null, b.gstRate, b.isActive],
      )
    ).rows[0]
    if (b.openingStock && b.openingStock > 0) {
      await c.query(
        `INSERT INTO stock_moves (stock_item_id, moved_on, kind, qty, unit_cost, note, created_by) VALUES ($1, $2, 'OPENING', $3, $4, 'Opening stock', $5)`,
        [row.id, b.openingDate ?? todayIST(), round3(b.openingStock), b.lastPrice ?? null, req.user!.id],
      )
    }
    return row.id as string
  })
  ok(res, (await stockLevels()).find((i) => i.id === id), 201)
})

adminStockRouter.patch('/stock/items/:id', async (req, res) => {
  const current = await one('SELECT * FROM stock_items WHERE id = $1', [req.params.id])
  if (!current) throw notFound('Stock item not found')
  const b = parsePatch(itemBody.partial(), req.body)
  if (b.name) await checkName(b.name, current.id)
  if (b.unit && b.unit !== current.unit) {
    const moved = await one('SELECT 1 FROM stock_moves WHERE stock_item_id = $1 LIMIT 1', [current.id])
    if (moved) throw badRequest("The unit can't change once stock has been recorded. Add a new item instead.", [{ path: 'unit', message: 'Unit is fixed' }])
  }
  await query(
    `UPDATE stock_items SET name = $2, category = $3, unit = $4, recipe_names = $5, per_delivery = $6, reorder_level = $7, reorder_qty = $8,
            supplier_id = $9, last_price = $10, gst_rate = $11, is_active = $12, updated_at = now() WHERE id = $1`,
    [
      current.id,
      b.name ?? current.name,
      b.category ?? current.category,
      b.unit ?? current.unit,
      b.recipeNames ?? current.recipe_names,
      b.perDelivery ?? current.per_delivery,
      b.reorderLevel ?? current.reorder_level,
      b.reorderQty === undefined ? current.reorder_qty : b.reorderQty,
      b.supplierId === undefined ? current.supplier_id : b.supplierId || null,
      b.lastPrice === undefined ? current.last_price : b.lastPrice,
      b.gstRate ?? current.gst_rate,
      b.isActive ?? current.is_active,
    ],
  )
  ok(res, (await stockLevels()).find((i) => i.id === current.id))
})

/** Deletes an item nobody has used yet; one with history is switched off instead. */
adminStockRouter.delete('/stock/items/:id', async (req, res) => {
  const current = await one('SELECT id FROM stock_items WHERE id = $1', [req.params.id])
  if (!current) throw notFound('Stock item not found')
  const used = await one(
    'SELECT 1 FROM stock_moves WHERE stock_item_id = $1 UNION ALL SELECT 1 FROM purchase_lines WHERE stock_item_id = $1 LIMIT 1',
    [current.id],
  )
  if (used) {
    await query('UPDATE stock_items SET is_active = FALSE, updated_at = now() WHERE id = $1', [current.id])
    return ok(res, { removed: false, switchedOff: true })
  }
  await query('DELETE FROM stock_items WHERE id = $1', [current.id])
  noContent(res)
})

adminStockRouter.get('/stock/items/:id/moves', async (req, res) => {
  const rows = await query(`${MOVE_SELECT} WHERE m.stock_item_id = $1 ORDER BY m.moved_on DESC, m.created_at DESC LIMIT 300`, [req.params.id])
  ok(res, rows.map(moveJson))
})

// ---- Manual stock changes: opening stock, wastage, count ----

adminStockRouter.post('/stock/moves', async (req, res) => {
  const b = parse(
    z.object({
      itemId: z.string().min(1),
      kind: z.enum(['OPENING', 'WASTAGE', 'COUNT', 'ADD', 'REMOVE']),
      qty,
      date: date.optional(),
      unitCost: z.number().int().min(0).nullable().optional(),
      note: z.string().trim().max(300).default(''),
    }),
    req.body,
  )
  // Locks the item, so two changes saved at the same moment can't both pass the stock check.
  const row = await tx(async (db) => {
    const item = await one('SELECT id, unit FROM stock_items WHERE id = $1 FOR UPDATE', [b.itemId], db)
    if (!item) throw notFound('Stock item not found')
    const on = b.date ?? todayIST()
    let kind: string = b.kind
    let change = round3(b.qty)
    let note = b.note
    if (b.kind === 'COUNT') {
      // A physical count: record the difference from what the app thinks is there.
      const have = Number((await one('SELECT COALESCE(SUM(qty), 0) AS q FROM stock_moves WHERE stock_item_id = $1 AND moved_on <= $2', [item.id, on], db))?.q ?? 0)
      change = round3(b.qty - have)
      kind = 'ADJUST'
      note = `Counted ${b.qty} ${item.unit}${note ? `. ${note}` : ''}`
      if (change === 0) return null
    } else {
      if (!(change > 0)) throw badRequest('Enter an amount above zero.', [{ path: 'qty', message: 'Enter an amount' }])
      if (b.kind === 'WASTAGE' || b.kind === 'REMOVE') {
        const have = round3(Number((await one('SELECT COALESCE(SUM(qty), 0) AS q FROM stock_moves WHERE stock_item_id = $1 AND moved_on <= $2', [item.id, on], db))?.q ?? 0))
        if (change > have) {
          throw badRequest(
            have > 0
              ? `Only ${have} ${item.unit} is in stock on that day. If the shelf has a different amount, use "Count" to set what is really there.`
              : `The app shows no stock of this on that day. Use "Count" to set what is really there.`,
            [{ path: 'qty', message: 'More than in stock' }],
          )
        }
        change = -change
      }
      if (b.kind === 'ADD' || b.kind === 'REMOVE') kind = 'ADJUST'
    }
    return one(
      `INSERT INTO stock_moves (stock_item_id, moved_on, kind, qty, unit_cost, note, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [item.id, on, kind, change, kind === 'OPENING' ? (b.unitCost ?? null) : null, note, req.user!.id],
      db,
    )
  })
  if (!row) return ok(res, { changed: false })
  ok(res, moveJson((await one(`${MOVE_SELECT} WHERE m.id = $1`, [row.id]))!), 201)
})

/** Removes a manual stock change. Purchases are changed on their bill, cooking on the cooking page. */
adminStockRouter.delete('/stock/moves/:id', async (req, res) => {
  const m = await one('SELECT id, kind FROM stock_moves WHERE id = $1', [req.params.id])
  if (!m) throw notFound('Stock change not found')
  if (m.kind === 'PURCHASE') throw badRequest('This came from a supplier bill. Change or delete the bill under Purchasing.')
  if (m.kind === 'USAGE') throw badRequest("This is a day's cooking. Correct it under Stock → Cooking.")
  await query('DELETE FROM stock_moves WHERE id = $1', [m.id])
  noContent(res)
})

// ---- Cooking: a delivery day's usage ----

adminStockRouter.get('/stock/cooking', async (req, res) => {
  const d = typeof req.query.date === 'string' && isValidDate(req.query.date) ? req.query.date : todayIST()
  await autoRecordUsage()
  const [plan, day, recorded] = await Promise.all([
    planUsage(d),
    one('SELECT c.*, u.name AS by_name FROM cook_days c LEFT JOIN users u ON u.id = c.recorded_by WHERE c.delivery_date = $1', [d]),
    query(`SELECT m.stock_item_id, -SUM(m.qty) AS qty FROM stock_moves m WHERE m.kind = 'USAGE' AND m.cook_date = $1 GROUP BY 1`, [d]),
  ])
  const items = await query('SELECT id, name, unit, category FROM stock_items WHERE is_active ORDER BY category, lower(name)')
  ok(res, {
    date: d,
    deliveries: plan.deliveries,
    planned: plan.lines,
    unmatched: plan.unmatched,
    recorded: day ? { auto: day.auto, by: day.by_name, at: day.recorded_at } : null,
    used: recorded.map((r) => ({ itemId: r.stock_item_id, qty: round3(Number(r.qty)) })),
    items,
    autoFrom: 'Each past day is taken out of stock automatically the next day, from the recipes. Correct it here if the kitchen used more or less.',
  })
})

adminStockRouter.put('/stock/cooking/:date', async (req, res) => {
  const d = req.params.date
  if (!isValidDate(d)) throw badRequest('Pick a date')
  if (d > addDays(todayIST(), 1)) throw badRequest("You can only record cooking for today, tomorrow's prep or earlier days.")
  const b = parse(z.object({ lines: z.array(z.object({ itemId: z.string().min(1), qty })).max(200) }), req.body)
  const ids = [...new Set(b.lines.map((l) => l.itemId))]
  const known = await query('SELECT id FROM stock_items WHERE id = ANY($1)', [ids])
  if (known.length !== ids.length) throw badRequest('One of the stock items no longer exists. Reload and try again.')
  await recordUsage(d, b.lines, { auto: false, userId: req.user!.id })
  noContent(res)
})

/** Undo a day: its usage is removed and it won't be taken out again automatically until recorded. */
adminStockRouter.delete('/stock/cooking/:date', async (req, res) => {
  if (!isValidDate(req.params.date)) throw badRequest('Pick a date')
  await recordUsage(req.params.date, [], { auto: false, userId: req.user!.id })
  noContent(res)
})

// ---- What one portion of each normal dish uses ----

adminStockRouter.get('/stock/dish-usage', async (_req, res) => {
  const [products, usage, items] = await Promise.all([
    query('SELECT id, name, is_active, sizing FROM products ORDER BY is_active DESC, sort_order, name'),
    query('SELECT d.*, i.name, i.unit FROM dish_stock_usage d JOIN stock_items i ON i.id = d.stock_item_id ORDER BY i.name'),
    query('SELECT id, name, unit, category, recipe_names FROM stock_items WHERE is_active ORDER BY category, lower(name)'),
  ])
  ok(res, {
    dishes: products.map((p) => {
      const sizing = readSizing(p.sizing)
      return {
        id: p.id,
        name: p.name,
        isActive: p.is_active,
        sized: !!sizing,
        // Sized dishes use their recipe: show which recipe names have a stock item.
        recipe: sizing
          ? sizing.recipe.map((r) => ({
              ingredient: r.ingredient,
              percent: r.percent,
              item: items.find((i) => [i.name, ...(i.recipe_names ?? [])].some((n: string) => n.trim().toLowerCase() === r.ingredient.trim().toLowerCase()))?.name ?? null,
            }))
          : [],
        usage: usage.filter((u) => u.product_id === p.id).map((u) => ({ itemId: u.stock_item_id, name: u.name, unit: u.unit, qty: Number(u.qty) })),
      }
    }),
    items: items.map((i) => ({ id: i.id, name: i.name, unit: i.unit, category: i.category })),
  })
})

adminStockRouter.put('/stock/dish-usage/:productId', async (req, res) => {
  const p = await one('SELECT id FROM products WHERE id = $1', [req.params.productId])
  if (!p) throw notFound('Dish not found')
  const b = parse(z.object({ lines: z.array(z.object({ itemId: z.string().min(1), qty: z.number().positive().max(100000) })).max(40) }), req.body)
  await tx(async (c) => {
    await c.query('DELETE FROM dish_stock_usage WHERE product_id = $1', [p.id])
    for (const l of b.lines) {
      await c.query(
        `INSERT INTO dish_stock_usage (product_id, stock_item_id, qty) VALUES ($1, $2, $3)
         ON CONFLICT (product_id, stock_item_id) DO UPDATE SET qty = EXCLUDED.qty`,
        [p.id, l.itemId, l.qty],
      )
    }
  })
  noContent(res)
})
