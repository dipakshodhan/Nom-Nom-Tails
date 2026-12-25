import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CartApi } from '../lib/api'
import { addonsPrice, lineId, splitLineId } from '../lib/addons'
import type { CartItem, ChosenAddon, Dish, Portion, Product } from '../types'
import { useAuth } from './AuthContext'

const CART_KEY = 'nom_nom_cart'
const cartApi = new CartApi()

/** A line's id: the dish id, plus its add-ons when it has any (see lineId). */
const itemId = lineId
const ids = (a?: ChosenAddon[]) => (a?.length ? a.map((x) => x.id) : undefined)
/** A sized dish's trial line costs its day of food (add-ons included); everything else its menu price plus add-ons. */
export function itemPrice(item: CartItem) {
  return item.portion?.dayPrice ?? (item.dish?.price ?? item.product!.price) + addonsPrice(item.addons)
}
/**
 * What a line shows customers: its price with the order's delivery charge folded into the trial day
 * that brings it (prices always include delivery, so it never shows as its own line).
 */
export function shownLinePrice(item: CartItem, items: CartItem[]) {
  const fee = Math.max(0, ...items.map((i) => i.portion?.deliveryFeePerDay ?? 0))
  const carrier = fee > 0 ? items.find((i) => (i.portion?.deliveryFeePerDay ?? 0) === fee) : undefined
  return itemPrice(item) * item.quantity + (item === carrier ? fee : 0)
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
  /** Adds one portion, with these add-ons (the same dish with other add-ons is another line). */
  addItem: (dish: Dish, addons?: ChosenAddon[]) => void
  addProductItem: (product: Product, addons?: ChosenAddon[]) => void
  /** Puts a sized dish's one trial day in the cart (replacing any other size of it). */
  addTrial: (product: Product, portion: Portion) => void
  /** id is a line id (lineId): the dish id for a line without add-ons. */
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
            local.map((i) => ({ dishId: i.dish?.id, productId: i.product?.id, quantity: i.quantity, portion: i.portion, addons: ids(i.addons) })),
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
    cartApi
      .getCart(t)
      .then((server) => {
        setItems(CartApi.toCartItems(server))
        clearLocalCart()
      })
      .catch(() => {})
  }

  const addLine = useCallback(
    (line: CartItem) => {
      const id = itemId(line)
      setItems((prev) => {
        const existing = prev.find((i) => itemId(i) === id)
        const qty = Math.min(99, (existing?.quantity ?? 0) + 1)
        const next: CartItem[] = existing ? prev.map((i) => (itemId(i) === id ? { ...i, quantity: qty } : i)) : [...prev, { ...line, quantity: 1 }]
        if (token) {
          const thing = line.dish ?? line.product!
          cartApi.upsertItem(token, thing.id, qty, line.dish ? 'dish' : 'product', undefined, ids(line.addons)).catch(() => {})
        }
        return next
      })
    },
    [token],
  )
  const addItem = useCallback(
    (dish: Dish, addons?: ChosenAddon[]) => addLine({ dish, quantity: 1, addons: addons?.length ? addons : undefined }),
    [addLine],
  )
  const addProductItem = useCallback(
    (product: Product, addons?: ChosenAddon[]) => addLine({ product, quantity: 1, addons: addons?.length ? addons : undefined }),
    [addLine],
  )

  const addTrial = useCallback(
    (product: Product, portion: Portion) => {
      setItems((prev) => {
        if (token) cartApi.upsertItem(token, product.id, 1, 'product', portion, ids(portion.addons)).catch(() => {})
        return [
          ...prev.filter((i) => i.product?.id !== product.id && i.dish?.id !== product.id),
          { product, quantity: 1, portion, addons: portion.addons?.length ? portion.addons : undefined },
        ]
      })
    },
    [token],
  )

  const removeItem = useCallback(
    (id: string) => {
      setItems((prev) => {
        if (token) {
          const line = splitLineId(id)
          cartApi.removeItem(token, line.id, line.key).catch(() => {})
        }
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
      if (quantity > 99) return // the server's limit too
      setItems((prev) => {
        const existing = prev.find((i) => itemId(i) === id)
        if (existing?.portion) return prev // a trial day is always one
        if (token && existing) {
          const thing = existing.dish ?? existing.product!
          cartApi.upsertItem(token, thing.id, quantity, existing.dish ? 'dish' : 'product', undefined, ids(existing.addons)).catch(() => {})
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
          if (token) cartApi.upsertItem(token, (line.dish ?? line.product!).id, quantity, line.dish ? 'dish' : 'product', undefined, ids(line.addons)).catch(() => {})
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
