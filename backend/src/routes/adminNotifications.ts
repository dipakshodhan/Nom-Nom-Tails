import { Router } from 'express'
import { z } from 'zod'
import type { AuthUser } from '../auth.js'
import { one, query } from '../db.js'
import { ok, parse } from '../http.js'

/**
 * The admin app's notification bell: every order and subscription update. Owners see everything;
 * staff see the updates for their sections. Updates someone made themselves never count as unread.
 * Mounted inside adminRouter (open to every staff login, filtered here).
 */
export const adminNotificationsRouter = Router()

function visibility(u: AuthUser, params: unknown[]) {
  if (u.role === 'ADMIN') return 'TRUE'
  // Delivery updates (on the way, delivered, money collected) also matter to the Orders section.
  const n = params.push(u.staff_access ?? [])
  return `(n.area = ANY($${n}::text[]) OR (n.area = 'delivery' AND 'orders' = ANY($${n}::text[])))`
}

adminNotificationsRouter.get('/notifications', async (req, res) => {
  const q = parse(
    z.object({
      since: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Not a date').optional(),
      limit: z.coerce.number().int().min(1).max(200).default(60),
    }),
    req.query,
  )
  const u = req.user!
  const me = await one('SELECT admin_notifications_seen_at AS seen FROM users WHERE id = $1', [u.id])
  const params: unknown[] = [u.id, me.seen]
  const where = [visibility(u, params)]
  // Timestamps reach the app with millisecond precision; the database keeps microseconds.
  if (q.since) where.push(`date_trunc('milliseconds', n.created_at) > $${params.push(new Date(q.since).toISOString())}`)
  const rows = await query(
    `SELECT n.*, a.name AS actor_name, c.name AS customer_name,
            (n.created_at > $2 AND n.actor_id IS DISTINCT FROM $1) AS unread
       FROM admin_notifications n
       LEFT JOIN users a ON a.id = n.actor_id
       LEFT JOIN users c ON c.id = n.customer_id
      WHERE ${where.join(' AND ')}
      ORDER BY n.created_at DESC LIMIT $${params.push(q.limit)}`,
    params,
  )
  const countParams: unknown[] = [u.id, me.seen]
  const unread = await one(
    `SELECT COUNT(*)::int AS count FROM admin_notifications n
      WHERE ${visibility(u, countParams)} AND n.created_at > $2 AND n.actor_id IS DISTINCT FROM $1`,
    countParams,
  )
  ok(res, {
    unread: unread.count,
    items: rows.map((r) => ({
      id: r.id,
      type: r.type,
      title: r.title,
      body: r.body,
      orderId: r.order_id,
      subscriptionId: r.subscription_id,
      customer: r.customer_id ? { id: r.customer_id, name: r.customer_name } : null,
      // Who made the change, when it wasn't the customer.
      by: r.actor_id && r.actor_id !== r.customer_id ? r.actor_name : null,
      isRead: !r.unread,
      createdAt: r.created_at,
    })),
  })
})

/** Marks everything up to now as read for this login. */
adminNotificationsRouter.post('/notifications/read', async (req, res) => {
  await query('UPDATE users SET admin_notifications_seen_at = now() WHERE id = $1', [req.user!.id])
  ok(res, { unread: 0 })
})
