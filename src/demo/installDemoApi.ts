import { API_BASE } from '../lib/api'
import type { Address, AppNotification, CartItem, Order, Subscription, User } from '../types'
import { campaigns, mealPlans, products, serviceableAreas, timeSlots } from './data'

/**
 * Demo mode: answers every request to the API from sample data kept in localStorage,
 * so the app can be previewed and shared without the real backend. Any email and
 * password (8+ characters) signs in.
 */

const DB_KEY = 'nom_nom_demo_db'

interface DemoDb {
  users: (User & { password: string })[]
  tokens: Record<string, string>
  carts: Record<string, { dishId?: string; productId?: string; quantity: number }[]>
  addresses: Record<string, Address[]>
  orders: Record<string, Order[]>
  subscriptions: Record<string, Subscription[]>
  notifications: Record<string, AppNotification[]>
  location: Record<string, { lat: number; lng: number; displayName: string }>
}

function load(): DemoDb {
  try {
    const raw = localStorage.getItem(DB_KEY)
    if (raw) return JSON.parse(raw)
  } catch {
    /* ignore */
  }
  return { users: [], tokens: {}, carts: {}, addresses: {}, orders: {}, subscriptions: {}, notifications: {}, location: {} }
}
function save(db: DemoDb) {
  localStorage.setItem(DB_KEY, JSON.stringify(db))
}

const id = (prefix: string) => `${prefix}${Math.random().toString(36).slice(2, 12)}`
const ok = (data: unknown, status = 200) =>
  new Response(JSON.stringify({ data }), { status, headers: { 'Content-Type': 'application/json' } })
const fail = (message: string, status = 400) =>
  new Response(JSON.stringify({ error: { message } }), { status, headers: { 'Content-Type': 'application/json' } })
const publicUser = ({ password: _pw, ...u }: User & { password: string }): User => u

function findItem(ref: { dishId?: string; productId?: string }) {
  const key = ref.dishId ?? ref.productId
  return products.find((p) => p.id === key)
}

function cartView(lines: DemoDb['carts'][string]): CartItem[] {
  return lines.flatMap<CartItem>((l) => {
    const p = findItem(l)
    if (!p) return []
    return l.dishId
      ? [{ dish: { ...p, imageUrl: p.imageUrl ?? '' }, quantity: l.quantity }]
      : [{ product: p, quantity: l.quantity }]
  })
}

async function handle(method: string, path: string, headers: Headers, body: any, query = new URLSearchParams()): Promise<Response> {
  const db = load()
  const token = headers.get('Authorization')?.replace('Bearer ', '') ?? ''
  const userId = db.tokens[token]
  const user = db.users.find((u) => u.id === userId)

  // Public endpoints
  if (method === 'GET' && path === '/api/products') return ok(products)
  if (method === 'GET' && path === '/api/meal-plans') return ok(mealPlans)
  if (method === 'GET' && path === '/api/serviceable-areas') return ok(serviceableAreas)
  if (method === 'GET' && path === '/api/check-pincode') {
    const pincode = (query.get('pincode') ?? '').trim()
    if (!/^[1-9]\d{5}$/.test(pincode)) return fail('Enter a valid 6-digit pincode.')
    const a = serviceableAreas.find((x) => x.pincode === pincode)
    return ok(a ? { pincode, serviceable: true, area_name: a.areaName, localities: a.localities, zone: a.zone } : { pincode, serviceable: false })
  }

  if (method === 'POST' && path === '/api/auth/register') {
    if (!body?.email || !body?.password || body.password.length < 8) return fail('Please enter a valid email and password.')
    if (db.users.some((u) => u.email === body.email)) return fail('An account with this email already exists.')
    const u = { id: id('usr'), name: body.name, email: body.email, phone: null, isLoyalty: false, password: body.password }
    const t = id('tok')
    db.users.push(u)
    db.tokens[t] = u.id
    save(db)
    return ok({ token: t, user: publicUser(u) }, 201)
  }
  if (method === 'POST' && path === '/api/auth/login') {
    let u = db.users.find((x) => x.email === body?.email)
    if (!u) {
      // Demo convenience: first sign-in with any email creates the account.
      if (!body?.password || body.password.length < 8) return fail('Invalid email or password.', 401)
      u = { id: id('usr'), name: String(body.email).split('@')[0], email: body.email, phone: null, isLoyalty: false, password: body.password }
      db.users.push(u)
    } else if (u.password !== body.password) {
      return fail('Invalid email or password.', 401)
    }
    const t = id('tok')
    db.tokens[t] = u.id
    save(db)
    return ok({ token: t, user: publicUser(u) })
  }

  if (!user) return fail('Unauthorized', 401)
  const uid = user.id

  if (path === '/api/me') {
    if (method === 'GET') return ok(publicUser(user))
    if (method === 'PATCH') {
      if (body.newPassword) {
        if (body.currentPassword !== user.password) return fail('Current password is incorrect.')
        user.password = body.newPassword
      }
      for (const k of ['name', 'email', 'phone'] as const) if (k in body) (user as any)[k] = body[k]
      save(db)
      return ok(publicUser(user))
    }
  }

  // Cart
  const cart = (db.carts[uid] ??= [])
  if (path === '/api/me/cart' && method === 'GET') return ok(cartView(cart))
  if (path === '/api/me/cart' && method === 'DELETE') {
    db.carts[uid] = []
    save(db)
    return new Response(null, { status: 204 })
  }
  if (path === '/api/me/cart/items' && method === 'POST') {
    const key = body.dishId ?? body.productId
    const line = cart.find((l) => (l.dishId ?? l.productId) === key)
    if (line) line.quantity = body.quantity
    else cart.push({ dishId: body.dishId, productId: body.productId, quantity: body.quantity })
    save(db)
    return ok(cartView(cart))
  }
  if (path.startsWith('/api/me/cart/items/') && method === 'DELETE') {
    const key = path.split('/').pop()
    db.carts[uid] = cart.filter((l) => (l.dishId ?? l.productId) !== key)
    save(db)
    return new Response(null, { status: 204 })
  }
  if (path === '/api/me/cart/sync' && method === 'PUT') {
    for (const item of body.items) {
      const key = item.dishId ?? item.productId
      const line = cart.find((l) => (l.dishId ?? l.productId) === key)
      if (line) line.quantity += item.quantity
      else cart.push(item)
    }
    save(db)
    return ok(cartView(cart))
  }

  // Addresses
  const addresses = (db.addresses[uid] ??= [])
  if (path === '/api/me/addresses/current-location') {
    if (method === 'GET') return ok(db.location[uid] ?? null)
    db.location[uid] = body
    save(db)
    return ok(body)
  }
  if (path === '/api/me/addresses' && method === 'GET') return ok(addresses)
  if (path === '/api/me/addresses' && method === 'POST') {
    const a = { id: id('adr'), ...body }
    addresses.push(a)
    save(db)
    return ok(a, 201)
  }
  if (path.startsWith('/api/me/addresses/')) {
    const aid = path.split('/').pop()
    const idx = addresses.findIndex((a) => a.id === aid)
    if (idx < 0) return fail('Address not found', 404)
    if (method === 'PATCH') {
      addresses[idx] = { ...addresses[idx], ...body }
      save(db)
      return ok(addresses[idx])
    }
    if (method === 'DELETE') {
      addresses.splice(idx, 1)
      save(db)
      return new Response(null, { status: 204 })
    }
  }

  // Notifications
  const notes = (db.notifications[uid] ??= [])
  if (path === '/api/notifications' && method === 'GET') return ok([...notes].reverse())
  if (path === '/api/notifications/unread-count') return ok({ count: notes.filter((n) => !n.isRead).length })
  if (path === '/api/notifications/mark-read') {
    notes.forEach((n) => (n.isRead = true))
    save(db)
    return ok({})
  }

  // Ordering
  if (path === '/api/customer/timeslots') return ok(timeSlots)
  if (path === '/api/customer/campaigns' && method === 'GET') return ok(campaigns)
  if (path.startsWith('/api/customer/campaigns/') && method === 'POST') return ok({ id: id('ctb') }, 201)

  const orders = (db.orders[uid] ??= [])
  if (path === '/api/customer/orders' && method === 'GET') return ok([...orders].reverse())
  if (path === '/api/customer/orders' && method === 'POST') {
    const addr = (db.addresses[uid] ?? []).find((a) => a.id === body.addressId)
    if (!addr || !serviceableAreas.some((a) => a.pincode === addr.pin)) {
      return new Response(
        JSON.stringify({ error: { message: "Sorry, we don't deliver to this pincode yet.", code: 'OUT_OF_DELIVERY_ZONE' } }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      )
    }
    const items = body.items.flatMap((i: { dishId?: string; productId?: string; quantity: number }) => {
      const p = findItem(i)
      return p ? [{ dish: { ...p, imageUrl: p.imageUrl ?? '' }, quantity: i.quantity }] : []
    })
    const total = items.reduce((s: number, i: { dish: { price: number }; quantity: number }) => s + i.dish.price * i.quantity, 0)
    const order: Order = {
      id: id('ord'),
      status: 'PENDING',
      createdAt: new Date().toISOString(),
      deliveryDate: body.deliveryDate,
      items,
      settlement: { totalAmount: total },
    }
    orders.push(order)
    notes.push({
      id: id('ntf'),
      type: 'ORDER_PLACED',
      title: 'Order placed',
      body: `We've received your order for ${new Date(body.deliveryDate + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}.`,
      isRead: false,
      createdAt: new Date().toISOString(),
    })
    save(db)
    return ok(order, 201)
  }

  const subs = (db.subscriptions[uid] ??= [])
  if (path === '/api/customer/subscriptions' && method === 'GET') return ok(subs)
  if (path === '/api/customer/subscriptions' && method === 'POST') {
    const s = { id: id('sub'), mealPlanId: body.mealPlanId, status: 'ACTIVE' }
    subs.push(s)
    save(db)
    return ok(s, 201)
  }

  return fail(`Demo API has no handler for ${method} ${path}`, 404)
}

export function installDemoApi() {
  const realFetch = window.fetch.bind(window)
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (!url.startsWith(API_BASE)) return realFetch(input, init)
    const { pathname, searchParams } = new URL(url)
    const method = (init?.method ?? 'GET').toUpperCase()
    const headers = new Headers(init?.headers)
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    await new Promise((r) => setTimeout(r, 150)) // feel like a network call
    return handle(method, pathname, headers, body, searchParams)
  }
}
