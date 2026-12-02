import { Router } from 'express'
import { one, query } from '../db.js'
import { addDays, isValidDate, todayIST } from '../dates.js'
import { notFound, ok } from '../http.js'
import { communityMealSettings } from '../community.js'
import { mealPlans, product } from '../serializers.js'

export const catalogRouter = Router()

catalogRouter.get('/products', async (_req, res) => {
  const rows = await query('SELECT * FROM products WHERE is_active ORDER BY sort_order, created_at')
  ok(res, rows.map((r) => product(r)))
})

catalogRouter.get('/products/:id', async (req, res) => {
  const row = await one('SELECT * FROM products WHERE id = $1 AND is_active', [req.params.id])
  if (!row) throw notFound('Product not found')
  ok(res, product(row))
})

/** "Feed a community dog" add-on shown at checkout: price per meal (paise) and whether it is on. */
catalogRouter.get('/community-meal', async (_req, res) => {
  ok(res, await communityMealSettings())
})

catalogRouter.get('/meal-plans', async (_req, res) => {
  ok(res, await mealPlans('WHERE is_active'))
})

/**
 * Dishes with a daily capacity and how many are already booked per delivery date, so checkout can
 * grey out dates where a dish in the cart is sold out. Dishes without a limit are left out.
 */
catalogRouter.get('/availability', async (req, res) => {
  const from = typeof req.query.from === 'string' && isValidDate(req.query.from) ? req.query.from : todayIST()
  const days = Math.min(92, Math.max(1, Number(req.query.days) || 60))
  const capped = await query('SELECT id, daily_capacity FROM products WHERE is_active AND daily_capacity IS NOT NULL')
  if (capped.length === 0) return ok(res, [])
  const booked = await query(
    `SELECT oi.product_id, o.delivery_date, SUM(oi.quantity)::int AS qty
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
      WHERE o.status <> 'CANCELLED' AND o.delivery_date >= $1 AND o.delivery_date < $2 AND oi.product_id = ANY($3)
      GROUP BY oi.product_id, o.delivery_date`,
    [from, addDays(from, days), capped.map((p) => p.id)],
  )
  ok(
    res,
    capped.map((p) => ({
      productId: p.id,
      dailyCapacity: p.daily_capacity,
      booked: Object.fromEntries(booked.filter((b) => b.product_id === p.id).map((b) => [b.delivery_date, b.qty])),
    })),
  )
})
