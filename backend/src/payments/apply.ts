import { addDays, todayIST } from '../dates.js'
import { one, query, tx } from '../db.js'
import { notify, notifyAdmins } from '../notify.js'
import { rewardReferrer } from '../offers.js'
import type { GatewayPaid } from './provider.js'

const rupees = (paise: number) => `₹${Math.round(paise / 100).toLocaleString('en-IN')}`

/**
 * Records a gateway payment the provider confirmed (checkout signature or signed webhook). Safe to
 * call more than once for the same payment: only the first call counts. Adds the money to the order
 * or meal plan exactly like the admin's "payment received" does (payments ledger, ONLINE), and when
 * that settles it, confirms a new order / starts a new plan, since the money is already verified.
 * Returns false when the gateway order is unknown or already recorded.
 */
export async function recordGatewayPayment(provider: string, paid: GatewayPaid): Promise<boolean> {
  return tx(async (db) => {
    const gp = await one('SELECT * FROM gateway_payments WHERE provider = $1 AND provider_order_id = $2 FOR UPDATE', [provider, paid.providerOrderId], db)
    if (!gp || gp.status === 'PAID') return false
    // The gateway order was made for the amount due; a webhook tells us what was actually captured.
    const amount = Number.isFinite(paid.amount) && paid.amount > 0 ? paid.amount : gp.amount
    await query(
      `UPDATE gateway_payments SET status = 'PAID', provider_payment_id = $2, method = $3, amount = $4, error = NULL, paid_at = now() WHERE id = $1`,
      [gp.id, paid.providerPaymentId, paid.method, amount],
      db,
    )

    if (gp.order_id) {
      const o = await one('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [gp.order_id], db)
      if (!o) return true
      const total = o.paid_amount + amount
      const status = total >= o.total_amount ? 'SETTLED' : 'PARTIAL'
      // Money is in, so a new order is confirmed. A cancelled order keeps its status: the owner refunds it from the gateway dashboard.
      const confirm = status === 'SETTLED' && o.status === 'PENDING'
      // A meal sponsorship has nothing to cook: once paid it is done.
      const sponsorship = o.kind === 'SPONSORSHIP'
      await query(
        `UPDATE orders SET paid_amount = $2, payment_status = $3, payment_method = 'ONLINE', status = $4, updated_at = now() WHERE id = $1`,
        [o.id, total, status, confirm ? (sponsorship ? 'DELIVERED' : 'CONFIRMED') : o.status],
        db,
      )
      await query(`INSERT INTO payments (order_id, amount, method, reference) VALUES ($1, $2, 'ONLINE', $3)`, [o.id, amount, paid.providerPaymentId], db)
      if (o.status !== 'CANCELLED') {
        if (!sponsorship && status === 'SETTLED' && o.payment_status !== 'SETTLED') await rewardReferrer(o.user_id, o.id, db)
        await query('UPDATE campaign_contributions SET status = $2 WHERE order_id = $1', [o.id, status === 'SETTLED' ? 'SUCCESS' : 'PENDING'], db)
      }
      const who = (await one('SELECT name FROM users WHERE id = $1', [o.user_id], db))?.name ?? 'Customer'
      await notifyAdmins(
        {
          type: 'ORDER_PAID_ONLINE',
          title: `${sponsorship ? 'Sponsorship paid online' : 'Paid online'} · ${who}`,
          body: `#${o.id.slice(-6).toUpperCase()} · ${rupees(amount)}${sponsorship ? ` · ${o.community_meals} streetie meals` : ''}${confirm ? (sponsorship ? ' · done' : ' · confirmed') : o.status === 'CANCELLED' ? ' · order was cancelled, refund from Razorpay' : status === 'PARTIAL' ? ' · part paid' : ''}`,
          orderId: o.id,
          customerId: o.user_id,
          actorId: o.user_id,
        },
        db,
      )
      if (sponsorship) {
        await notify(
          o.user_id,
          confirm ? 'SPONSORSHIP_DELIVERED' : 'PAYMENT_RECEIVED',
          confirm ? 'Thank you for feeding streeties!' : 'Payment received',
          confirm
            ? `We got your ${rupees(amount)}. Your ${o.community_meals} sponsored meals go to our feeders across North Bengaluru.`
            : `We got your ${rupees(amount)} payment. Thank you!`,
          db,
        )
        return true
      }
      await notify(
        o.user_id,
        confirm ? 'ORDER_CONFIRMED' : 'PAYMENT_RECEIVED',
        confirm ? 'Payment received, order confirmed' : 'Payment received',
        confirm ? `We got your ${rupees(amount)} payment. Your order is confirmed and will be cooked fresh.` : `We got your ${rupees(amount)} payment. Thank you!`,
        db,
      )
      return true
    }

    const s = await one('SELECT * FROM subscriptions WHERE id = $1 FOR UPDATE', [gp.subscription_id], db)
    if (!s) return true
    const total = s.paid_amount + amount
    const status = total >= s.price ? 'SETTLED' : 'PARTIAL'
    // A plan waiting for payment starts now. If its start day has passed, it starts tomorrow and ends as many days later.
    const start = status === 'SETTLED' && s.status === 'PENDING'
    let startDate = s.start_date
    let endDate = s.end_date
    if (start) {
      const tomorrow = addDays(todayIST(), 1)
      if (startDate < tomorrow) {
        const shift = Math.round((Date.parse(tomorrow) - Date.parse(startDate)) / 86400000)
        startDate = tomorrow
        endDate = addDays(endDate, shift)
      }
    }
    await query(
      `UPDATE subscriptions SET paid_amount = $2, payment_status = $3, payment_method = 'ONLINE', status = $4, start_date = $5, end_date = $6, updated_at = now() WHERE id = $1`,
      [s.id, total, status, start ? 'ACTIVE' : s.status, startDate, endDate],
      db,
    )
    await query(`INSERT INTO payments (subscription_id, amount, method, reference) VALUES ($1, $2, 'ONLINE', $3)`, [s.id, amount, paid.providerPaymentId], db)
    const who = (await one('SELECT name FROM users WHERE id = $1', [s.user_id], db))?.name ?? 'Customer'
    await notifyAdmins(
      {
        type: 'SUBSCRIPTION_PAID_ONLINE',
        title: `Plan paid online · ${who}`,
        body: `${rupees(amount)}${start ? ` · starts ${startDate}` : status === 'PARTIAL' ? ' · part paid' : ''}`,
        area: 'owner',
        subscriptionId: s.id,
        customerId: s.user_id,
        actorId: s.user_id,
      },
      db,
    )
    await notify(
      s.user_id,
      start ? 'SUBSCRIPTION_ACTIVE' : 'PAYMENT_RECEIVED',
      start ? 'Payment received, plan confirmed' : 'Payment received',
      `We got your ${rupees(amount)} payment for your meal plan. Thank you!`,
      db,
    )
    return true
  })
}

/** Notes a failed attempt (the customer can try again; nothing changes on the order). */
export async function recordGatewayFailure(provider: string, providerOrderId: string, error: string | null | undefined) {
  await query(`UPDATE gateway_payments SET status = 'FAILED', error = $3 WHERE provider = $1 AND provider_order_id = $2 AND status = 'CREATED'`, [
    provider,
    providerOrderId,
    (error ?? 'Payment failed').slice(0, 300),
  ])
}
