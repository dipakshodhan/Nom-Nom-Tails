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
 * "Feed a community dog": price per meal (paise), whether it is on, and two running totals for the
 * site-wide ticker:
 * - mealsSponsored: streetie meals paid for directly (sponsorships, the checkout add-on, community bowls).
 * - mealsServed: those plus the kindness meter (5% of every paid order and meal plan, and campaign
 *   contributions) turned into meals at the meal price.
 * - mealsServedThisMonth: mealsServed for orders and plans placed this month (India time).
 * Only paid, not cancelled orders and started, paid plans count, as on each customer's kindness meter.
 */
catalogRouter.get('/community-meal', async (_req, res) => {
  const settings = await communityMealSettings()
  const mealRupees = Math.max(1, Math.round(settings.price / 100))
  const [all, month] = await Promise.all([streetieMeals(mealRupees), streetieMeals(mealRupees, true)])
  ok(res, { ...settings, mealsSponsored: all.sponsored, mealsServed: all.served, mealsServedThisMonth: month.served })
})

// Start of the current month in India, for "this month" counts.
const MONTH_START_IST = `date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'`

/** Streetie meals paid for directly, and those plus the kindness rupees in whole meals; optionally this month only. */
async function streetieMeals(mealRupees: number, thisMonth = false) {
  const since = thisMonth ? `AND created_at >= ${MONTH_START_IST}` : ''
  const [orders, plans] = await Promise.all([
    one(
      `SELECT COALESCE(SUM(t.direct), 0)::bigint AS direct, COALESCE(SUM(ROUND(t.food * 0.05 / 100)), 0)::bigint AS share,
              COALESCE(SUM(t.contributed), 0)::bigint AS contributed
         FROM (
           SELECT o.community_meals
                    + COALESCE((SELECT SUM(oi.quantity) FROM order_items oi JOIN products p ON p.id = oi.product_id
                                 WHERE oi.order_id = o.id AND p.is_community_meal), 0) AS direct,
                  COALESCE((SELECT SUM(oi.price * oi.quantity) FROM order_items oi JOIN products p ON p.id = oi.product_id
                             WHERE oi.order_id = o.id AND NOT p.is_community_meal), 0) AS food,
                  COALESCE((SELECT SUM(cc.amount) FROM campaign_contributions cc
                             WHERE cc.order_id = o.id AND cc.status = 'SUCCESS'), 0) AS contributed
             FROM orders o
            WHERE o.payment_status = 'SETTLED' AND o.status <> 'CANCELLED' ${since.replace('created_at', 'o.created_at')}
         ) t`,
    ),
    one(
      `SELECT COALESCE(SUM(ROUND(price * 0.05 / 100)), 0)::bigint AS share FROM subscriptions
        WHERE payment_status = 'SETTLED' AND status NOT IN ('PENDING', 'CANCELLED') ${since}`,
    ),
  ])
  const sponsored = Number(orders?.direct ?? 0)
  // Kindness rupees (5% shares and contributions) become meals at the meal price, whole meals only.
  const rupees = Number(orders?.share ?? 0) + Number(plans?.share ?? 0) + Math.round(Number(orders?.contributed ?? 0) / 100)
  return { sponsored, served: sponsored + Math.floor(rupees / mealRupees) }
}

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
