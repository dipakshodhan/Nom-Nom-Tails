import { Router } from 'express'
import { one, query } from '../db.js'
import { addDays, isValidDate, todayIST } from '../dates.js'
import { notFound, ok } from '../http.js'
import { communityMealSettings } from '../community.js'
import { mealPlans, product } from '../serializers.js'
import { publicBusinessDetails } from '../invoices.js'
import { pageMeta, renderHead, seoSettings, sitemapXml } from '../seo.js'

export const catalogRouter = Router()

catalogRouter.get('/products', async (_req, res) => {
  const rows = await query('SELECT * FROM products WHERE is_active ORDER BY sort_order, created_at')
  ok(res, rows.map((r) => product(r)))
})

catalogRouter.get('/products/:id', async (req, res) => {
  // By web address (slug) or, for older links, by id.
  const row = await one('SELECT * FROM products WHERE (slug = lower($1) OR id = $1) AND is_active', [req.params.id])
  if (!row) throw notFound('Product not found')
  ok(res, product(row))
})

/**
 * "Feed a community dog": price per meal (paise), whether it is on, and how many streetie meals
 * customers have paid for so far (sponsorships and the checkout add-on), for the home banner.
 */
catalogRouter.get('/community-meal', async (_req, res) => {
  const [settings, fed] = await Promise.all([
    communityMealSettings(),
    one(`SELECT COALESCE(SUM(community_meals), 0)::int AS n FROM orders WHERE payment_status = 'SETTLED' AND status <> 'CANCELLED'`),
  ])
  ok(res, { ...settings, mealsSponsored: fed?.n ?? 0 })
})

/** Business name, address, GSTIN and contact for the About, Contact and policy pages. */
catalogRouter.get('/business', async (_req, res) => {
  ok(res, await publicBusinessDetails())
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

/**
 * Tags for one page of the website (title, description, link previews, Google data). The website's
 * index.php writes `head` into the page for crawlers; the app swaps it in as people move around.
 */
catalogRouter.get('/seo/page', async (req, res) => {
  const meta = await pageMeta(req.query.path)
  res.setHeader('Cache-Control', 'public, max-age=60')
  ok(res, { ...meta, head: renderHead(meta, await seoSettings()) })
})

catalogRouter.get('/seo/sitemap.xml', async (_req, res) => {
  res.setHeader('Content-Type', 'application/xml; charset=utf-8')
  res.setHeader('Cache-Control', 'public, max-age=300')
  res.send(await sitemapXml())
})
