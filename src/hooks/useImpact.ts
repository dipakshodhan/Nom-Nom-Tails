import { useEffect, useState } from 'react'
import { MeApi, OrdersApi } from '../lib/api'
import { kindnessFromOrders } from '../lib/kindness'
import type { Impact } from '../types'

const meApi = new MeApi()
const ordersApi = new OrdersApi()

/**
 * The signed-in customer's kindness impact (paid, non-cancelled orders only). Falls back to working
 * it out from their orders on API builds without /api/me/impact; dogs fed is unknown there (null).
 */
export function useImpact(token: string | null) {
  const [impact, setImpact] = useState<(Omit<Impact, 'communityDogsFed'> & { communityDogsFed: number | null }) | null>(null)

  useEffect(() => {
    if (!token) return setImpact(null)
    let alive = true
    meApi
      .impact(token)
      .catch(() =>
        ordersApi.listMine(token).then((orders) => {
          const { total, count } = kindnessFromOrders(orders)
          return { paidOrders: count, kindnessRupees: total, communityDogsFed: null }
        }),
      )
      .then((i) => alive && setImpact(i))
      .catch(() => alive && setImpact({ paidOrders: 0, kindnessRupees: 0, communityDogsFed: null }))
    return () => {
      alive = false
    }
  }, [token])

  return { impact, loading: !!token && impact === null }
}
