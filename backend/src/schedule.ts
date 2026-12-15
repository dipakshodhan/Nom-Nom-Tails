import { query, type Queryable } from './db.js'
import { weekdayOf } from './dates.js'
import { customerPhoneSql } from './sqlBits.js'

/**
 * Subscriptions that deliver on this date: active on their weekday (or every day for sized dishes), within their dates, not skipped
 * and not inside a pause. Each row has the plan name and the customer's contact details.
 */
export async function subscriptionDeliveriesOn(date: string, db?: Queryable) {
  return query(
    `SELECT s.*, COALESCE(s.plan_name, m.name) AS meal_plan_name, u.name AS user_name, u.email AS user_email, ${customerPhoneSql('u')} AS user_phone
       FROM subscriptions s LEFT JOIN meal_plans m ON m.id = s.meal_plan_id JOIN users u ON u.id = s.user_id
      WHERE s.status IN ('ACTIVE', 'PAUSED') AND (s.delivery_day = $2 OR s.delivery_day = 'DAILY') AND s.start_date <= $1 AND s.end_date >= $1
        AND NOT ($1::date = ANY (s.skipped_dates))
        AND NOT (s.paused_from IS NOT NULL AND s.paused_from <= $1 AND (s.paused_until IS NULL OR $1 < s.paused_until))
      ORDER BY u.name`,
    [date, weekdayOf(date)],
    db,
  )
}

/** Dishes in each meal plan, by plan id. */
export async function planDishes(planIds: string[], db?: Queryable) {
  if (planIds.length === 0) return new Map<string, string[]>()
  const rows = await query(
    `SELECT i.meal_plan_id, p.name FROM meal_plan_items i JOIN products p ON p.id = i.product_id
      WHERE i.meal_plan_id = ANY($1) ORDER BY i.sort_order, p.name`,
    [planIds],
    db,
  )
  const map = new Map<string, string[]>()
  for (const r of rows) map.set(r.meal_plan_id, [...(map.get(r.meal_plan_id) ?? []), r.name])
  return map
}

/** Each customer's most recently updated saved address (subscriptions don't store one). */
export async function latestAddresses(userIds: string[], db?: Queryable) {
  if (userIds.length === 0) return new Map<string, any>()
  const rows = await query(
    'SELECT DISTINCT ON (user_id) * FROM addresses WHERE user_id = ANY($1) ORDER BY user_id, updated_at DESC',
    [userIds],
    db,
  )
  return new Map(
    rows.map((a) => [
      a.user_id,
      { fullName: a.full_name, phone: a.phone, line1: a.line1, line2: a.line2, city: a.city, state: a.state, pin: a.pin, lat: a.lat, lng: a.lng },
    ]),
  )
}
