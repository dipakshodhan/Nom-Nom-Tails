import { orderItemSubject, type Order } from '../types'
import { toRupees } from './money'

/** 5% of each order's item total (in rupees, rounded) goes to stray dog rescue, plus any contribution chosen at checkout. */
export function kindnessFromOrders(orders: Order[]) {
  let total = 0
  for (const order of orders) {
    const paise = order.items.reduce((sum, i) => sum + orderItemSubject(i).price * i.quantity, 0)
    total += Math.round(toRupees(paise) * 0.05)
    if (order.status !== 'CANCELLED') {
      for (const c of order.contributions ?? []) if (c.status !== 'FAILED') total += Math.round(toRupees(c.amount))
    }
  }
  return { total, count: orders.length }
}
