import { orderItemSubject, type Order } from '../types'

/**
 * An order counts towards kindness once it's paid in full and not cancelled. Older API builds
 * don't send the payment status, so there a delivered order counts as paid.
 */
export function isPaidOrder(order: Order) {
  if (order.status === 'CANCELLED') return false
  const paid = order.settlement?.status
  return paid ? paid === 'SETTLED' : order.status === 'DELIVERED'
}

/** 5% of each paid order's item total (in rupees, rounded) helps feed community dogs, plus community dog meals and any contribution chosen at checkout. */
export function kindnessFromOrders(orders: Order[]) {
  let total = 0
  let count = 0
  for (const order of orders) {
    if (!isPaidOrder(order)) continue
    count++
    const paise = order.items.reduce((sum, i) => sum + orderItemSubject(i).price * i.quantity, 0)
    // Exact paise here (older orders may have them), rounded once, like the server.
    total += Math.round((paise / 100) * 0.05)
    total += Math.round((order.communityMeals?.amount ?? 0) / 100)
    for (const c of order.contributions ?? []) if (c.status === 'SUCCESS' || (!c.status && order.status === 'DELIVERED')) total += Math.round(c.amount / 100)
  }
  return { total, count }
}
