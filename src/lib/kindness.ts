import { orderItemSubject, type Order } from '../types'
import { toRupees } from './money'

/** 5% of each order's item total (in rupees, rounded) goes to stray dog rescue. */
export function kindnessFromOrders(orders: Order[]) {
  let total = 0
  for (const order of orders) {
    const paise = order.items.reduce((sum, i) => sum + orderItemSubject(i).price * i.quantity, 0)
    total += Math.round(toRupees(paise) * 0.05)
  }
  return { total, count: orders.length }
}
