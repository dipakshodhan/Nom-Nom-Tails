import { Router } from 'express'
import { one, query } from '../db.js'
import { notFound, ok } from '../http.js'
import { mealPlans, product } from '../serializers.js'

export const catalogRouter = Router()

catalogRouter.get('/products', async (_req, res) => {
  const rows = await query('SELECT * FROM products WHERE is_active ORDER BY sort_order, created_at')
  ok(res, rows.map(product))
})

catalogRouter.get('/products/:id', async (req, res) => {
  const row = await one('SELECT * FROM products WHERE id = $1 AND is_active', [req.params.id])
  if (!row) throw notFound('Product not found')
  ok(res, product(row))
})

catalogRouter.get('/meal-plans', async (_req, res) => {
  ok(res, await mealPlans('WHERE is_active'))
})
