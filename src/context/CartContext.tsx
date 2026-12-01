import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CartApi } from '../lib/api'
import type { CartItem, Dish, Portion, Product } from '../types'
import { useAuth } from './AuthContext'

const CART_KEY = 'nom_nom_cart'
const cartApi = new CartApi()

function itemId(item: CartItem) {
  return item.dish?.id ?? item.product!.id
}
/** A sized dish's trial line costs its day of food; everything else its menu price. */
export function itemPrice(item: CartItem) {
  return item.portion?.dayPrice ?? item.dish?.price ?? item.product!.price
}
function loadLocalCart(): CartItem[] {
  try {
    const raw = localStorage.getItem(CART_KEY)
    return raw ? JSON.parse(raw) : []
  } catch {
    return []
  }
}
function saveLocalCart(items: CartItem[]) {
  localStorage.setItem(CART_KEY, JSON.stringify(items))
}
function clearLocalCart() {
  localStorage.removeItem(CART_KEY)
}

interface CartContextValue {
  items: CartItem[]
  addItem: (dish: Dish) => void
  addProductItem: (product: Product) => void
  /** Puts a sized dish's one trial day in the cart (replacing any other size of it). */
  addTrial: (product: Product, portion: Portion) => void
  removeItem: (id: string) => void
  updateQuantity: (id: string, quantity: number) => void
  clearCart: () => void
  /** Adds several lines at once (one-tap reorder); quantities add to what's already in the cart. */
  addLines: (lines: CartItem[]) => void
  totalItems: number
  totalPrice: number
  /** Delivery charge per delivery day (paise): the highest of the sized dishes in the cart. */
  deliveryFee: number
}

const CartContext = createContext<CartContextValue | null>(null)

export function CartProvider({ children }: { children: ReactNode }) {
  const { token } = useAuth()
  const [items, setItems] = useState<CartItem[]>(() => (token ? [] : loadLocalCart()))
  const prevToken = useRef<string | null | undefined>(undefined)

  // Guests keep their cart in localStorage.
  useEffect(() => {
    if (!token) saveLocalCart(items)
  }, [items, token])

  // On login, merge the guest cart into the server cart; on logout, clear it.
  useEffect(() => {
    const prev = prevToken.current
    prevToken.current = token
    if (prev != null && !token) {
      setItems([])
      clearLocalCart()
      return
    }
    if (!token) return
    if (prev == null) {
      const local = loadLocalCart()
      if (local.length > 0) {
        cartApi
          .syncCart(
            token,
            local.map((i) => ({ dishId: i.dish?.id, productId: i.product?.id, quantity: i.quantity, portion: i.portion })),
          )
          .then((server) => {
            setItems(CartApi.toCartItems(server))
            clearLocalCart()
          })
          .catch(() => fetchServerCart(token))
      } else {
        fetchServerCart(token)
      }
      return
    }
    fetchServerCart(token)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])

  function fetchServerCart(t: string) {
    cartApi.getCart(t).then((server) => {
      setItems(CartApi.toCartItems(server))
      clearLocalCart()
    })
  }

  const addItem = useCallback(
    (dish: Dish) => {
      setItems((prev) => {
        const existing = prev.find((i) => i.dish?.id === dish.id)
        const next: CartItem[] = existing
          ? prev.map((i) => (i.dish?.id === dish.id ? { ...i, quantity: i.quantity + 1 } : i))
          : [...prev, { dish, quantity: 1 }]
        if (token) {
          const qty = existing ? existing.quantity + 1 : 1
          cartApi.upsertItem(token, dish.id, qty, 'dish').catch(() => {})
        }
        return next
      })
    },
    [token],
  )

  const addProductItem = useCallback(
    (product: Product) => {
      setItems((prev) => {
        const existing = prev.find((i) => i.product?.id === product.id)
        const next: CartItem[] = existing
          ? prev.map((i) => (i.product?.id === product.id ? { ...i, quantity: i.quantity + 1 } : i))
          : [...prev, { product, quantity: 1 }]
        if (token) {
          const qty = existing ? existing.quantity + 1 : 1
          cartApi.upsertItem(token, product.id, qty, 'product').catch(() => {})
        }
        return next
      })
    },
    [token],
  )

  const addTrial = useCallback(
    (product: Product, portion: Portion) => {
      setItems((prev) => {
        if (token) cartApi.upsertItem(token, product.id, 1, 'product', portion).catch(() => {})
        return [...prev.filter((i) => i.product?.id !== product.id && i.dish?.id !== product.id), { product, quantity: 1, portion }]
      })
    },
    [token],
  )

  const removeItem = useCallback(
    (id: string) => {
      setItems((prev) => {
        if (token) cartApi.removeItem(token, id).catch(() => {})
        return prev.filter((i) => itemId(i) !== id)
      })
    },
    [token],
  )

  const updateQuantity = useCallback(
    (id: string, quantity: number) => {
      if (quantity <= 0) {
        removeItem(id)
        return
      }
      setItems((prev) => {
        const existing = prev.find((i) => itemId(i) === id)
        if (existing?.portion) return prev // a trial day is always one
        if (token && existing) {
          cartApi.upsertItem(token, id, quantity, existing.dish ? 'dish' : 'product').catch(() => {})
        }
        return prev.map((i) => (itemId(i) === id ? { ...i, quantity } : i))
      })
    },
    [token, removeItem],
  )

  const addLines = useCallback(
    (lines: CartItem[]) => {
      setItems((prev) => {
        let next = [...prev]
        for (const line of lines) {
          const id = itemId(line)
          if (line.portion) continue // trial days can't be reordered
          const existing = next.find((i) => itemId(i) === id)
          const quantity = Math.min(99, (existing?.quantity ?? 0) + line.quantity)
          next = existing ? next.map((i) => (itemId(i) === id ? { ...i, quantity } : i)) : [...next, { ...line, quantity }]
          if (token) cartApi.upsertItem(token, id, quantity, line.dish ? 'dish' : 'product').catch(() => {})
        }
        return next
      })
    },
    [token],
  )

  const clearCart = useCallback(() => {
    setItems([])
    if (token) cartApi.clearCart(token).catch(() => {})
    else clearLocalCart()
  }, [token])

  const totalItems = items.reduce((sum, i) => sum + i.quantity, 0)
  const totalPrice = items.reduce((sum, i) => sum + itemPrice(i) * i.quantity, 0)
  const deliveryFee = Math.max(0, ...items.map((i) => i.portion?.deliveryFeePerDay ?? 0))

  const value = useMemo(
    () => ({ items, addItem, addProductItem, addTrial, removeItem, updateQuantity, clearCart, addLines, totalItems, totalPrice, deliveryFee }),
    [items, addItem, addProductItem, addTrial, removeItem, updateQuantity, clearCart, addLines, totalItems, totalPrice, deliveryFee],
  )
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>
}

export function useCart() {
  const ctx = useContext(CartContext)
  if (!ctx) throw new Error('useCart must be used within CartProvider')
  return ctx
}
