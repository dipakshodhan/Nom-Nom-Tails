import { one, pool, query, tx, type Queryable } from './db.js'
import { readyToCookSql } from './sqlBits.js'
import { addDays, todayIST } from './dates.js'
import { subscriptionDeliveriesOn } from './schedule.js'
import { addonPrep, sizedCooking } from './routes/adminOps.js'

/**
 * Stock of raw ingredients and packaging. On hand is the sum of an item's stock moves. Each delivery
 * day's cooking is worked out from the same numbers as the kitchen sheet (recipe grams for sized
 * dishes, "per portion" amounts for normal dishes, packaging per delivery bag) and taken out of stock.
 */

export const UNITS = ['kg', 'g', 'l', 'ml', 'pcs'] as const
export type Unit = (typeof UNITS)[number]
/** Grams in one unit, to turn recipe grams into an item's unit. Millilitres count as grams. */
const GRAMS: Partial<Record<Unit, number>> = { kg: 1000, g: 1, l: 1000, ml: 1 }

export const STOCK_CATEGORIES = ['Meat & organs', 'Vegetables', 'Grains', 'Oils & supplements', 'Packaging', 'Cleaning', 'Other']

export const round3 = (n: number) => Math.round(n * 1000) / 1000
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')

export interface PlannedLine {
  itemId: string
  name: string
  unit: Unit
  qty: number
  /** What it was for: "Chicken liver (recipe)", "2 × Chicken Bowl", "5 deliveries". */
  sources: string[]
}

/** What one delivery day's cooking takes out of stock, worked out from orders, subscriptions and recipes. */
export async function planUsage(date: string) {
  const [items, subs, lines, deliveries] = await Promise.all([
    query("SELECT id, name, unit, recipe_names, per_delivery FROM stock_items WHERE is_active ORDER BY name"),
    subscriptionDeliveriesOn(date),
    query(
      `SELECT oi.product_id, MAX(COALESCE(p.name, oi.name)) AS name, SUM(oi.quantity)::int AS quantity
         FROM order_items oi JOIN orders o ON o.id = oi.order_id LEFT JOIN products p ON p.id = oi.product_id
        WHERE o.delivery_date = $1 AND ${readyToCookSql('o')} AND oi.portion IS NULL AND oi.product_id IS NOT NULL
        GROUP BY oi.product_id`,
      [date],
    ),
    one(`SELECT COUNT(*)::int AS n FROM orders o WHERE o.delivery_date = $1 AND o.kind = 'FOOD' AND ${readyToCookSql('o')}`, [date]),
  ])
  const out = new Map<string, PlannedLine>()
  const unmatched: { ingredient: string; grams: number }[] = []
  const add = (item: any, qty: number, source: string) => {
    if (!(qty > 0)) return
    const line: PlannedLine = out.get(item.id) ?? { itemId: item.id, name: item.name, unit: item.unit, qty: 0, sources: [] }
    line.qty += qty
    line.sources.push(source)
    out.set(item.id, line)
  }
  // Normal dishes: amount per portion × portions ordered.
  if (lines.length) {
    const usage = await query(
      `SELECT d.product_id, d.qty, i.id, i.name, i.unit FROM dish_stock_usage d JOIN stock_items i ON i.id = d.stock_item_id
        WHERE i.is_active AND d.product_id = ANY($1)`,
      [lines.map((l) => l.product_id)],
    )
    for (const l of lines) for (const u of usage.filter((x) => x.product_id === l.product_id)) add(u, Number(u.qty) * l.quantity, `${l.quantity} × ${l.name}`)
  }
  // Dishes sized by dog weight: recipe grams, matched to items by recipe name.
  const byRecipe = new Map<string, any>()
  for (const i of items) for (const n of [i.name, ...(i.recipe_names ?? [])]) if (!byRecipe.has(norm(n))) byRecipe.set(norm(n), i)
  // Add-ons customers picked (extra chicken...) add their grams the same way.
  const [cooking, extras] = await Promise.all([sizedCooking(date, subs), addonPrep(date, subs)])
  const weighed = [
    // Water isn't stocked. Rice counts what is bought: the raw rice (matched by the recipe's rice name),
    // not the cooked weight it makes.
    ...cooking.ingredients
      .filter((i) => !i.derived && !i.makes)
      .map((i) => ({ ...i, name: i.stockName ?? i.name, source: `${i.stockName ?? i.name} (recipe)` })),
    ...extras.ingredients.map((i) => ({ ...i, source: `${i.name} (add-ons)` })),
  ]
  for (const ing of weighed) {
    const item = byRecipe.get(norm(ing.name))
    const perUnit = item && GRAMS[item.unit as Unit]
    if (!item || !perUnit) unmatched.push({ ingredient: ing.name, grams: ing.grams })
    else add(item, ing.grams / perUnit, ing.source)
  }
  // Packaging and anything else used per delivery bag.
  const bags = (deliveries?.n ?? 0) + subs.length
  for (const i of items) if (Number(i.per_delivery) > 0 && bags) add(i, Number(i.per_delivery) * bags, bags === 1 ? '1 delivery' : `${bags} deliveries`)
  return {
    date,
    deliveries: bags,
    lines: [...out.values()].map((l) => ({ ...l, qty: round3(l.qty) })).sort((a, b) => a.name.localeCompare(b.name)),
    unmatched,
  }
}

/** Replaces a delivery day's usage with these lines (positive amounts are taken out of stock). */
export async function recordUsage(date: string, lines: { itemId: string; qty: number }[], opts: { auto: boolean; userId?: string | null }, db?: Queryable) {
  const run = async (c: Queryable) => {
    await c.query("DELETE FROM stock_moves WHERE kind = 'USAGE' AND cook_date = $1", [date])
    await c.query(
      `INSERT INTO cook_days (delivery_date, auto, recorded_by, recorded_at) VALUES ($1, $2, $3, now())
       ON CONFLICT (delivery_date) DO UPDATE SET auto = EXCLUDED.auto, recorded_by = EXCLUDED.recorded_by, recorded_at = now()`,
      [date, opts.auto, opts.userId ?? null],
    )
    for (const l of lines) {
      if (!(l.qty > 0)) continue
      await c.query(
        `INSERT INTO stock_moves (stock_item_id, moved_on, kind, qty, cook_date, note, created_by)
         VALUES ($1, $2, 'USAGE', $3, $2, $4, $5)`,
        [l.itemId, date, -round3(l.qty), opts.auto ? 'Cooking (worked out from recipes)' : 'Cooking', opts.userId ?? null],
      )
    }
  }
  if (db) return run(db)
  return tx(run)
}

/**
 * Takes each past delivery day's cooking out of stock automatically, from the day after stock was
 * first entered up to yesterday (at most the last 31 days). Days done automatically in the last week
 * follow late changes (a cancelled or moved order); days the owner corrected are left alone.
 */
export async function autoRecordUsage() {
  const start = await one("SELECT MIN(moved_on) AS d FROM stock_moves WHERE kind IN ('OPENING', 'PURCHASE', 'ADJUST')")
  if (!start?.d) return
  const today = todayIST()
  let from = addDays(start.d, 1)
  if (from < addDays(today, -31)) from = addDays(today, -31)
  if (from >= today) return
  const days = new Map((await query('SELECT delivery_date, auto FROM cook_days WHERE delivery_date >= $1', [from])).map((r) => [r.delivery_date as string, r.auto as boolean]))
  const recheckFrom = addDays(today, -7)
  for (let d = from; d < today; d = addDays(d, 1)) {
    const auto = days.get(d)
    if (auto === false || (auto === true && d < recheckFrom)) continue
    const plan = await planUsage(d)
    if (auto === true) {
      const used = await query("SELECT stock_item_id, -SUM(qty) AS qty FROM stock_moves WHERE kind = 'USAGE' AND cook_date = $1 GROUP BY 1", [d])
      const same =
        used.length === plan.lines.length && plan.lines.every((l) => used.some((u) => u.stock_item_id === l.itemId && round3(Number(u.qty)) === l.qty))
      if (same) continue
    }
    await tx(async (c) => {
      // Another request may have claimed or corrected the day meanwhile.
      const day = (await c.query('SELECT auto FROM cook_days WHERE delivery_date = $1 FOR UPDATE', [d])).rows[0]
      if (day && !day.auto) return
      if (!day) {
        const claimed = await c.query('INSERT INTO cook_days (delivery_date, auto) VALUES ($1, TRUE) ON CONFLICT DO NOTHING RETURNING delivery_date', [d])
        if (!claimed.rowCount) return
      }
      await recordUsage(d, plan.lines, { auto: true }, c)
    })
  }
}

/** Every stock item with what's on hand, its average cost, recent use and a reorder suggestion. */
export async function stockLevels(db: Queryable = pool) {
  const today = todayIST()
  const since = addDays(today, -14)
  const rows = await query(
    `SELECT i.*, s.name AS supplier_name, s.phone AS supplier_phone,
            COALESCE(SUM(m.qty), 0) AS on_hand,
            COALESCE(-SUM(m.qty) FILTER (WHERE m.kind IN ('USAGE', 'WASTAGE') AND m.moved_on >= $1 AND m.moved_on < $2), 0) AS used_recent,
            (SELECT SUM(x.qty * x.unit_cost) / NULLIF(SUM(x.qty), 0) FROM stock_moves x
              WHERE x.stock_item_id = i.id AND x.kind IN ('PURCHASE', 'OPENING') AND x.unit_cost IS NOT NULL AND x.qty > 0) AS avg_cost
       FROM stock_items i LEFT JOIN suppliers s ON s.id = i.supplier_id LEFT JOIN stock_moves m ON m.stock_item_id = i.id
      GROUP BY i.id, s.id ORDER BY i.is_active DESC, i.category, lower(i.name)`,
    [since, today],
    db,
  )
  // What the next days' known orders and subscriptions will use (today only if not recorded yet).
  const todayDone = await one('SELECT 1 FROM cook_days WHERE delivery_date = $1', [today], db)
  const days = [...(todayDone ? [] : [today]), addDays(today, 1), addDays(today, 2)]
  const upcoming = new Map<string, number>()
  for (const d of days) for (const l of (await planUsage(d)).lines) upcoming.set(l.itemId, (upcoming.get(l.itemId) ?? 0) + l.qty)
  return rows.map((r) => {
    const onHand = round3(Number(r.on_hand))
    const avgDaily = round3(Number(r.used_recent) / 14)
    const next = round3(upcoming.get(r.id) ?? 0)
    const level = Number(r.reorder_level)
    const low = r.is_active && ((level > 0 && onHand <= level) || onHand < next || (onHand <= 0 && avgDaily > 0))
    // Enough for the known orders, a week of normal use, plus the safety level.
    const need = next + avgDaily * 7 + level - onHand
    const suggested = low ? roundUp(Math.max(need, Number(r.reorder_qty ?? 0)), r.unit) : 0
    const avgCost = r.avg_cost == null ? (r.last_price ?? null) : Math.round(Number(r.avg_cost))
    return {
      id: r.id,
      name: r.name,
      category: r.category,
      unit: r.unit as Unit,
      recipeNames: r.recipe_names ?? [],
      perDelivery: Number(r.per_delivery),
      reorderLevel: level,
      reorderQty: r.reorder_qty == null ? null : Number(r.reorder_qty),
      supplier: r.supplier_id ? { id: r.supplier_id, name: r.supplier_name, phone: r.supplier_phone } : null,
      lastPrice: r.last_price,
      gstRate: Number(r.gst_rate),
      isActive: r.is_active,
      onHand,
      avgCost,
      value: avgCost == null ? 0 : Math.round(Math.max(0, onHand) * avgCost),
      avgDailyUse: avgDaily,
      nextDaysNeed: next,
      daysLeft: avgDaily > 0 ? Math.max(0, Math.floor(onHand / avgDaily)) : null,
      low,
      suggestedOrder: suggested,
    }
  })
}

/** Rounds a reorder amount up to something you'd actually buy: half kilos, 100 g, whole pieces. */
function roundUp(qty: number, unit: string) {
  if (!(qty > 0)) return 0
  if (unit === 'kg' || unit === 'l') return Math.ceil(qty * 2) / 2
  if (unit === 'g' || unit === 'ml') return Math.ceil(qty / 100) * 100
  return Math.ceil(qty)
}
