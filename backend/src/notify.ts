import { query, type Queryable } from './db.js'

/** A notification for one customer, shown in the app's bell and as a pop-up. */
export async function notify(userId: string, type: string, title: string, body: string, db?: Queryable) {
  await query('INSERT INTO notifications (user_id, type, title, body) VALUES ($1, $2, $3, $4)', [userId, type, title, body], db)
}

export type AdminArea = 'orders' | 'delivery' | 'owner'

/**
 * A notification for the admin app (owners, plus staff whose section matches `area`).
 * Every order and subscription update calls this, whoever made it.
 */
export async function notifyAdmins(
  n: {
    type: string
    title: string
    body?: string
    area?: AdminArea
    orderId?: string | null
    subscriptionId?: string | null
    customerId?: string | null
    actorId?: string | null
  },
  db?: Queryable,
) {
  await query(
    `INSERT INTO admin_notifications (type, title, body, area, order_id, subscription_id, customer_id, actor_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [n.type, n.title, n.body ?? '', n.area ?? 'orders', n.orderId ?? null, n.subscriptionId ?? null, n.customerId ?? null, n.actorId ?? null],
    db,
  )
}

/** "₹1,234" from paise, whole rupees. */
export const rupeesText = (paise: number) => `₹${Math.round(paise / 100).toLocaleString('en-IN')}`

/** "5 Dec" from a YYYY-MM-DD date. */
export const shortDay = (date: string) =>
  new Date(`${String(date).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
