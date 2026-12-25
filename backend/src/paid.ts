import { addDays, todayIST } from './dates.js'
import { query, type Queryable } from './db.js'
import { rewardReferrer } from './offers.js'

// Rules shared by the owner recording a payment (routes/admin.ts) and a gateway payment (payments/apply.ts),
// so cash/UPI and online payments always behave the same.

/** A plan paid after its chosen start day starts tomorrow instead, and ends as many days later, so no paid day is lost. */
export function lateStart(startDate: string, endDate: string) {
  const tomorrow = addDays(todayIST(), 1)
  if (startDate >= tomorrow) return { startDate, endDate }
  const late = Math.round((Date.parse(`${tomorrow}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86400000)
  return { startDate: tomorrow, endDate: addDays(endDate, late) }
}

/**
 * After an order's money or status changes: the friend who invited this customer earns their credit when a
 * food order first becomes fully paid, and kindness contributions on it count once paid and fail if cancelled.
 */
export async function afterOrderPayment(
  o: { id: string; user_id: string; kind: string; status: string; payment_status: string; total_amount: number },
  paymentStatus: string,
  nextStatus: string,
  db: Queryable,
) {
  const cancelled = nextStatus === 'CANCELLED'
  // Referral rewards are for a friend's first food order, not a sponsorship.
  // An order fully covered by credit is settled from the start, so it counts once the owner confirms it.
  const nowPaid = o.payment_status !== 'SETTLED' || (o.total_amount === 0 && nextStatus !== 'PENDING')
  if (o.kind !== 'SPONSORSHIP' && !cancelled && paymentStatus === 'SETTLED' && nowPaid) {
    await rewardReferrer(o.user_id, o.id, db)
  }
  const contribution = cancelled ? 'FAILED' : paymentStatus === 'SETTLED' ? 'SUCCESS' : 'PENDING'
  await query('UPDATE campaign_contributions SET status = $2 WHERE order_id = $1', [o.id, contribution], db)
}
