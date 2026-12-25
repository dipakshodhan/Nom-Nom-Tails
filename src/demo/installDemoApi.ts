import { API_BASE } from '../lib/api'
import type { Address, AppNotification, CartItem, Order, Pet, Subscription, User } from '../types'
import { campaigns, mealPlans, products, serviceableAreas } from './data'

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
  pets?: Record<string, Pet[]>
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
  if (method === 'GET' && path.startsWith('/api/products/')) {
    const key = decodeURIComponent(path.split('/').pop() ?? '')
    const p = products.find((x) => x.id === key || x.slug === key.toLowerCase())
    return p ? ok(p) : fail('Product not found', 404)
  }
  if (method === 'GET' && path === '/api/meal-plans') return ok(mealPlans)
  if (method === 'GET' && path === '/api/business')
    return ok({ businessName: 'Nom Nom Tails Care Collective', legalName: '', gstin: '', address: '', state: 'Karnataka', phone: '+91 99168 69595', email: '', website: '', grievanceOfficer: '', supportHours: '' })
  if (method === 'GET' && path === '/api/availability') return ok([])
  if (method === 'GET' && path === '/api/community-meal') return ok({ enabled: true, price: 1500 })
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

  // Pets
  const pets = ((db.pets ??= {})[uid] ??= [])
  if (path === '/api/me/pets' && method === 'GET') return ok(pets)
  if (path === '/api/me/pets' && method === 'POST') {
    if (!body?.name || !(body.weightKg > 0) || !(body.ageMonths > 0)) return fail("Enter your pet's name, age and weight.")
    const pet = { id: id('pet'), ...body }
    pets.push(pet)
    save(db)
    return ok(pet, 201)
  }
  if (path.startsWith('/api/me/pets/')) {
    const idx = pets.findIndex((p) => p.id === path.split('/').pop())
    if (idx < 0) return fail('Pet not found', 404)
    if (method === 'PATCH') {
      pets[idx] = { ...pets[idx], ...body }
      save(db)
      return ok(pets[idx])
    }
    if (method === 'DELETE') {
      pets.splice(idx, 1)
      save(db)
      return new Response(null, { status: 204 })
    }
  }

  // Kindness impact: paid, non-cancelled orders only (see demoSettle below).
  if (path === '/api/me/impact' && method === 'GET') {
    const paid = (db.orders[uid] ?? []).map(demoSettle).filter((o) => o.status !== 'CANCELLED' && o.settlement?.status === 'SETTLED')
    let kindnessRupees = 0
    let communityDogsFed = 0
    for (const o of paid) {
      const paise = o.items.reduce((sum, i) => sum + (i.dish ?? i.product)!.price * i.quantity, 0)
      kindnessRupees += Math.round((paise / 100) * 0.05) + Math.round((o.communityMeals?.amount ?? 0) / 100)
      communityDogsFed += o.communityMeals?.count ?? 0
      for (const i of o.items) if (products.find((p) => p.id === (i.dish ?? i.product)?.id)?.isCommunityMeal) communityDogsFed += i.quantity
    }
    return ok({ paidOrders: paid.length, communityDogsFed, kindnessRupees })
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
  if (path === '/api/me/rewards' && method === 'GET') {
    return ok({
      referralCode: 'DEMO2K4P', creditBalance: 0, referralsEnabled: true, rewardAmount: 10000, friendDiscount: 10000,
      friendsJoined: 0, friendsRewarded: 0, welcomeDiscount: 0, history: [],
    })
  }
  if (path === '/api/customer/coupons/check' && method === 'POST') {
    return new Response(JSON.stringify({ error: { message: 'Coupons work on the live site only.', code: 'INVALID_COUPON' } }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })
  }
  if (path === '/api/customer/campaigns' && method === 'GET') return ok(campaigns)
  if (path.startsWith('/api/customer/campaigns/') && method === 'POST') return ok({ id: id('ctb') }, 201)

  const orders = (db.orders[uid] ??= [])
  if (path === '/api/customer/orders' && method === 'GET') return ok([...orders].reverse().map(demoSettle))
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
    const meals = Math.max(0, Math.min(500, Number(body.communityMeals) || 0))
    const total = items.reduce((s: number, i: { dish: { price: number }; quantity: number }) => s + i.dish.price * i.quantity, 0) + meals * 1500
    const order: Order = {
      id: id('ord'),
      status: 'PENDING',
      createdAt: new Date().toISOString(),
      deliveryDate: body.deliveryDate,
      items,
      settlement: { totalAmount: total, status: 'UNSETTLED' },
      communityMeals: meals ? { count: meals, pricePerMeal: 1500, amount: meals * 1500 } : null,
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
  if (path === '/api/customer/subscriptions' && method === 'GET') {
    for (const s of subs) {
      if (s.status === 'PAUSED' && s.pausedUntil && s.pausedUntil <= today()) Object.assign(s, { status: 'ACTIVE', pausedFrom: null, pausedUntil: null })
    }
    save(db)
    return ok([...subs].reverse())
  }
  if (path === '/api/customer/subscriptions' && method === 'POST') {
    const plan = mealPlans.find((m) => m.id === body.mealPlanId)
    const months = Math.max(1, Math.round((Date.parse(body.endDate) - Date.parse(body.startDate)) / 86400000 / 30.44))
    const s: Subscription = {
      id: id('sub'),
      mealPlanId: body.mealPlanId,
      mealPlanName: plan?.name,
      status: 'ACTIVE',
      deliveryDay: body.deliveryDay,
      startDate: body.startDate,
      endDate: body.endDate,
      isAutoRenew: !!body.isAutoRenew,
      price: (plan?.price ?? 0) * months,
      pausedFrom: null,
      pausedUntil: null,
      skippedDates: [],
    }
    subs.push(s)
    save(db)
    return ok(s, 201)
  }
  if (path.startsWith('/api/customer/subscriptions/') && method === 'PATCH') {
    const s = subs.find((x) => x.id === path.split('/').pop())
    if (!s) return fail('Subscription not found', 404)
    let result: string
    try {
      result = changeSubscription(s, body)
    } catch (e) {
      return fail((e as Error).message)
    }
    notes.push({ id: id('ntf'), type: 'SUBSCRIPTION_UPDATED', title: `${s.mealPlanName ?? 'Subscription'} updated`, body: result, isRead: false, createdAt: new Date().toISOString() })
    save(db)
    return ok(s)
  }

  return fail(`Demo API has no handler for ${method} ${path}`, 404)
}

const today = () => new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10)
const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const WEEK = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY']
const weekday = (date: string) => WEEK[new Date(`${date}T00:00:00Z`).getUTCDay()]
function deliveries(day: string, from: string, to: string, skipped: string[]) {
  let n = 0
  for (let d = from; d < to; d = addDays(d, 1)) if (weekday(d) === day && !skipped.includes(d)) n++
  return n
}

/**
 * Demo only: there is no kitchen to mark orders paid, so an order counts as delivered and paid a
 * minute after it's placed. That lets the kindness counter and badges be previewed.
 */
function demoSettle(o: Order): Order {
  if (o.status !== 'PENDING' || Date.now() - Date.parse(o.createdAt) < 60_000) return o
  return { ...o, status: 'DELIVERED', settlement: { totalAmount: o.settlement?.totalAmount ?? null, status: 'SETTLED' } }
}

/** Same rules as the real API (backend/src/routes/customer.ts). Returns the note, or an error message. */
function changeSubscription(s: Subscription, body: any): string {
  const tomorrow = addDays(today(), 1)
  const skipped = s.skippedDates ?? []
  const day = s.deliveryDay ?? 'MONDAY'
  if (!['ACTIVE', 'PAUSED'].includes(s.status) || (s.status === 'ACTIVE' && (s.endDate ?? '') < tomorrow)) throw new Error('This subscription has ended.')
  switch (body.action) {
    case 'pause': {
      if (s.status !== 'ACTIVE') throw new Error('This subscription is already paused.')
      const until = body.resumeOn ?? null
      Object.assign(s, { status: 'PAUSED', pausedFrom: tomorrow, pausedUntil: until })
      if (until) s.endDate = addDays(s.endDate!, 7 * deliveries(day, tomorrow, until, skipped))
      return until ? `Paused until ${until}.` : 'Paused until you resume it.'
    }
    case 'resume': {
      if (s.status !== 'PAUSED' || !s.pausedFrom) throw new Error('This subscription is not paused.')
      const planned = s.pausedUntil ? deliveries(day, s.pausedFrom, s.pausedUntil, skipped) : 0
      const actual = tomorrow > s.pausedFrom ? deliveries(day, s.pausedFrom, tomorrow, skipped) : 0
      Object.assign(s, { status: 'ACTIVE', pausedFrom: null, pausedUntil: null, endDate: addDays(s.endDate!, 7 * (actual - planned)) })
      return 'Resumed. Deliveries restart from tomorrow.'
    }
    case 'skip':
      if (s.status !== 'ACTIVE') throw new Error('Resume this subscription before skipping a delivery.')
      if (body.date < tomorrow || weekday(body.date) !== day || skipped.includes(body.date)) throw new Error("That delivery can't be skipped.")
      s.skippedDates = [...skipped, body.date].sort()
      s.endDate = addDays(s.endDate!, 7)
      return `Skipped the delivery on ${body.date}.`
    case 'unskip':
      if (s.status !== 'ACTIVE') throw new Error('Resume this subscription before bringing back a delivery.')
      if (!skipped.includes(body.date)) throw new Error('That delivery is not skipped.')
      s.skippedDates = skipped.filter((d) => d !== body.date)
      s.endDate = addDays(s.endDate!, -7)
      return `The delivery on ${body.date} is back on.`
    case 'change': {
      let note = ''
      if (body.mealPlanId && body.mealPlanId !== s.mealPlanId) {
        const plan = mealPlans.find((m) => m.id === body.mealPlanId)
        const old = mealPlans.find((m) => m.id === s.mealPlanId)
        if (!plan) throw new Error('That meal plan is no longer available.')
        s.price = old?.price ? Math.round(((s.price ?? 0) * plan.price) / old.price) : plan.price
        Object.assign(s, { mealPlanId: plan.id, mealPlanName: plan.name })
        note = `Switched to ${plan.name}.`
      }
      if (body.deliveryDay && body.deliveryDay !== day) {
        if (s.status === 'PAUSED') throw new Error('Resume this subscription before changing the delivery day.')
        const upcoming = skipped.filter((d) => d >= tomorrow)
        Object.assign(s, { deliveryDay: body.deliveryDay, skippedDates: skipped.filter((d) => d < tomorrow), endDate: addDays(s.endDate!, -7 * upcoming.length) })
        note += ' Delivery day changed.'
      }
      if (!note) throw new Error('Choose a different meal plan or delivery day.')
      return note.trim()
    }
    case 'autoRenew':
      s.isAutoRenew = !!body.isAutoRenew
      return body.isAutoRenew ? 'We’ll get in touch to renew when it ends.' : 'No renewal reminder.'
  }
  throw new Error('Unknown change.')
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
