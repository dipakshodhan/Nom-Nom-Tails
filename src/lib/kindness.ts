import { orderItemSubject, type Order } from '../types'
import { toRupees } from './money'

/** An order counts once it is paid (or delivered, for APIs that don't report payment) and not cancelled. */
function isPaid(order: Order) {
  if (order.status === 'CANCELLED') return false
  const payment = order.settlement?.status
  return payment ? payment === 'SETTLED' : order.status === 'DELIVERED'
}

/**
 * 5% of each paid order's item total (in rupees, rounded) goes to stray dog rescue, plus any
 * contribution chosen at checkout once it has been collected.
 */
export function kindnessFromOrders(orders: Order[]) {
  let total = 0
  for (const order of orders) {
    if (isPaid(order)) {
      const paise = order.items.reduce((sum, i) => sum + orderItemSubject(i).price * i.quantity, 0)
      total += Math.round(toRupees(paise) * 0.05)
    }
    if (order.status !== 'CANCELLED') {
      for (const c of order.contributions ?? []) if (c.status === 'SUCCESS') total += Math.round(toRupees(c.amount))
    }
  }
  return { total, count: orders.filter((o) => o.status !== 'CANCELLED').length }
}
