import { useCallback, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useCart } from '../context/CartContext'
import { useToast } from '../context/ToastContext'
import { ProductsApi } from '../lib/api'
import { chosenAddons, validPicks } from '../lib/addons'
import type { CartItem, Order } from '../types'

const productsApi = new ProductsApi()

/** The newest order worth repeating: not cancelled, with at least one line. */
export function lastReorderable(orders: Order[]) {
  return [...orders]
    .filter((o) => o.status !== 'CANCELLED' && o.items.length > 0)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
}

/**
 * One-tap reorder: puts an old order's items back in the cart at today's prices and opens the cart.
 * Items that are no longer on the menu are left out, and we say which.
 */
export function useReorder() {
  const { addLines } = useCart()
  const { showToast } = useToast()
  const navigate = useNavigate()
  const [busy, setBusy] = useState<string | null>(null)

  const reorder = useCallback(
    async (order: Order) => {
      setBusy(order.id)
      try {
        const current = await productsApi.list()
        const byId = new Map(current.filter((p) => p.isActive).map((p) => [p.id, p]))
        const lines: CartItem[] = []
        const missing: string[] = []
        for (const item of order.items) {
          const old = item.dish ?? item.product
          const now = old ? byId.get(old.id) : undefined
          if (!old) continue
          // A sized dish's trial day is one-time; after it, that dish is ordered by subscription.
          if (item.portion || now?.sizing) {
            missing.push(`${now?.name ?? old.name} (subscribe on its page)`)
            continue
          }
          if (!now) {
            missing.push(old.name)
            continue
          }
          // Add-ons are repeated at today's prices, if they're still on the menu.
          const picks = (item.addons ?? []).map((a) => a.id)
          if (!validPicks(now.addons, picks)) {
            missing.push(`${now.name} (choose add-ons again)`)
            continue
          }
          const addons = picks.length ? chosenAddons(now.addons, picks) : undefined
          lines.push(
            item.product
              ? { product: now, quantity: item.quantity, addons }
              : { dish: { ...now, imageUrl: now.imageUrl ?? '' }, quantity: item.quantity, addons },
          )
        }
        if (lines.length === 0) {
          showToast(missing.join(', ') || 'This order', 'is no longer on the menu')
          return
        }
        addLines(lines)
        showToast(
          missing.length ? `Not available: ${missing.join(', ')}` : `${lines.length} item${lines.length === 1 ? '' : 's'}`,
          missing.length ? 'The rest is in your cart' : 'Back in your cart',
        )
        navigate('/cart')
      } catch {
        showToast('Reorder', "Couldn't load the menu. Try again.")
      } finally {
        setBusy(null)
      }
    },
    [addLines, showToast, navigate],
  )

  return { reorder, busy }
}
