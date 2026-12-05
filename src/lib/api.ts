import type {
  Address,
  AddressInput,
  AppNotification,
  Campaign,
  CommunityMealOffer,
  CouponCheck,
  DishAvailability,
  Rewards,
  MealPlan,
  Order,
  PincodeCheck,
  Product,
  ServiceableArea,
  Subscription,
  Day,
  Impact,
  Pet,
  PetInput,
  PlanTerm,
  Portion,
  PortionChoice,
  SubscriptionChange,
  User,
} from '../types'

export const API_BASE: string = import.meta.env.VITE_API_URL ?? 'https://api.nomnomtails.in'

export class ApiError extends Error {
  fields?: { path: string; message: string }[]
  /** Machine-readable reason from the server, e.g. OUT_OF_DELIVERY_ZONE. */
  code?: string
  status?: number
  constructor(message: string, fields?: { path: string; message: string }[], code?: string, status?: number) {
    super(message)
    this.name = 'ApiError'
    this.fields = fields
    this.code = code
    this.status = status
  }
}

async function handle<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T
  const text = await res.text()
  let body: any
  try {
    body = JSON.parse(text)
  } catch {
    throw new ApiError(`Server error (${res.status})`, undefined, undefined, res.status)
  }
  if (!res.ok) {
    const err = body.error
    throw new ApiError(err?.message ?? 'Something went wrong', err?.fields, err?.code, res.status)
  }
  return body.data as T
}

function authHeaders(token: string) {
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
}

function jsonHeaders() {
  return { 'Content-Type': 'application/json' }
}

export interface AuthResponse {
  token: string
  user: User
}

export class AuthApi {
  constructor(private baseUrl = API_BASE) {}
  /** Whether "Continue with Google" is switched on, and the Google client ID for the button. */
  async googleConfig() {
    return handle<{ enabled: boolean; clientId: string | null }>(await fetch(`${this.baseUrl}/api/auth/google/config`))
  }
  async google(body: { credential: string; referralCode?: string }) {
    return handle<AuthResponse & { isNew: boolean }>(
      await fetch(`${this.baseUrl}/api/auth/google`, { method: 'POST', headers: jsonHeaders(), body: JSON.stringify(body) }),
    )
  }
  async login(body: { email: string; password: string }) {
    return handle<AuthResponse>(
      await fetch(`${this.baseUrl}/api/auth/login`, { method: 'POST', headers: jsonHeaders(), body: JSON.stringify(body) }),
    )
  }
  /** What the sign-in pages can offer: email links need the server's email settings. */
  async config() {
    return handle<{ email: boolean; google: boolean }>(await fetch(`${this.baseUrl}/api/auth/config`))
  }
  async forgotPassword(email: string) {
    return handle<{ sent: boolean }>(
      await fetch(`${this.baseUrl}/api/auth/forgot-password`, { method: 'POST', headers: jsonHeaders(), body: JSON.stringify({ email }) }),
    )
  }
  async resetPassword(token: string, password: string) {
    return handle<AuthResponse>(
      await fetch(`${this.baseUrl}/api/auth/reset-password`, { method: 'POST', headers: jsonHeaders(), body: JSON.stringify({ token, password }) }),
    )
  }
  async verifyEmail(token: string) {
    return handle<{ verified: boolean }>(
      await fetch(`${this.baseUrl}/api/auth/verify-email`, { method: 'POST', headers: jsonHeaders(), body: JSON.stringify({ token }) }),
    )
  }
  async register(body: { name: string; email: string; password: string; referralCode?: string }) {
    return handle<AuthResponse>(
      await fetch(`${this.baseUrl}/api/auth/register`, { method: 'POST', headers: jsonHeaders(), body: JSON.stringify(body) }),
    )
  }
}

export class MeApi {
  constructor(private baseUrl = API_BASE) {}
  async getMe(token: string) {
    return handle<User>(await fetch(`${this.baseUrl}/api/me`, { headers: authHeaders(token) }))
  }
  /** A new password signs out other devices and comes back with a fresh token for this one. */
  async updateMe(token: string, body: Record<string, unknown>) {
    return handle<User & { token?: string }>(
      await fetch(`${this.baseUrl}/api/me`, { method: 'PATCH', headers: authHeaders(token), body: JSON.stringify(body) }),
    )
  }
  /** Emails the link that confirms the customer's email. */
  async sendVerifyEmail(token: string) {
    return handle<{ sent: boolean; verified: boolean }>(await fetch(`${this.baseUrl}/api/me/verify-email`, { method: 'POST', headers: authHeaders(token) }))
  }
  /** Invite code, referral credit and the friend's welcome discount. */
  async rewards(token: string) {
    return handle<Rewards>(await fetch(`${this.baseUrl}/api/me/rewards`, { headers: authHeaders(token) }))
  }
  /** Community dogs fed and kindness raised, from paid, non-cancelled orders. */
  async impact(token: string) {
    return handle<Impact>(await fetch(`${this.baseUrl}/api/me/impact`, { headers: authHeaders(token) }))
  }
}

export class PetsApi {
  constructor(private baseUrl = API_BASE) {}
  async list(token: string) {
    return handle<Pet[]>(await fetch(`${this.baseUrl}/api/me/pets`, { headers: authHeaders(token) }))
  }
  async create(token: string, body: PetInput) {
    return handle<Pet>(
      await fetch(`${this.baseUrl}/api/me/pets`, { method: 'POST', headers: authHeaders(token), body: JSON.stringify(body) }),
    )
  }
  async update(token: string, id: string, body: Partial<PetInput>) {
    return handle<Pet>(
      await fetch(`${this.baseUrl}/api/me/pets/${id}`, { method: 'PATCH', headers: authHeaders(token), body: JSON.stringify(body) }),
    )
  }
  async remove(token: string, id: string) {
    return handle(await fetch(`${this.baseUrl}/api/me/pets/${id}`, { method: 'DELETE', headers: authHeaders(token) }))
  }
}

export interface ServerCartItem {
  dish?: (Omit<import('../types').Dish, 'imageUrl'> & { imageUrl?: string | null }) | null
  product?: Product | null
  quantity: number
  portion?: Portion
  /** Add-ons on this line, priced. */
  addons?: import('../types').ChosenAddon[]
}

export class CartApi {
  constructor(private base = API_BASE) {}
  async getCart(token: string) {
    return handle<ServerCartItem[]>(await fetch(`${this.base}/api/me/cart`, { headers: authHeaders(token) }))
  }
  /** addons are the picked option ids; the same dish with other add-ons is another line. */
  async upsertItem(token: string, id: string, quantity: number, kind: 'dish' | 'product' = 'dish', portion?: PortionChoice, addons?: string[]) {
    const choice = {
      ...(portion ? { portion: { sizeId: portion.sizeId, style: portion.style, ...(portion.mealsPerDay ? { mealsPerDay: portion.mealsPerDay } : {}) } } : {}),
      ...(addons?.length ? { addons } : {}),
    }
    const body = kind === 'dish' ? { dishId: id, quantity, ...choice } : { productId: id, quantity, ...choice }
    return handle(
      await fetch(`${this.base}/api/me/cart/items`, { method: 'POST', headers: authHeaders(token), body: JSON.stringify(body) }),
    )
  }
  /** Removes one line of a dish: the one with these add-ons (key), or every line when key is undefined. */
  async removeItem(token: string, id: string, key?: string) {
    const q = key === undefined ? '' : `?key=${encodeURIComponent(key)}`
    return handle(await fetch(`${this.base}/api/me/cart/items/${id}${q}`, { method: 'DELETE', headers: authHeaders(token) }))
  }
  async clearCart(token: string) {
    return handle(await fetch(`${this.base}/api/me/cart`, { method: 'DELETE', headers: authHeaders(token) }))
  }
  async syncCart(token: string, items: { dishId?: string; productId?: string; quantity: number; portion?: PortionChoice; addons?: string[] }[]) {
    return handle<ServerCartItem[]>(
      await fetch(`${this.base}/api/me/cart/sync`, { method: 'PUT', headers: authHeaders(token), body: JSON.stringify({ items }) }),
    )
  }
  static toCartItems(items: ServerCartItem[]): import('../types').CartItem[] {
    return items.map((i) =>
      i.dish
        ? { dish: { ...i.dish, imageUrl: i.dish.imageUrl ?? '' }, quantity: i.quantity, portion: i.portion, addons: i.addons }
        : { product: i.product as Product, quantity: i.quantity, portion: i.portion, addons: i.addons },
    )
  }
}

export class ProductsApi {
  constructor(private baseUrl = API_BASE) {}
  async list() {
    return handle<Product[]>(await fetch(`${this.baseUrl}/api/products`, { headers: jsonHeaders() }))
  }
  async get(id: string) {
    return handle<Product>(await fetch(`${this.baseUrl}/api/products/${encodeURIComponent(id)}`, { headers: jsonHeaders() }))
  }
}

export class NotificationsApi {
  constructor(private baseUrl = API_BASE) {}
  async list(token: string) {
    return handle<AppNotification[]>(await fetch(`${this.baseUrl}/api/notifications`, { headers: authHeaders(token) }))
  }
  async getUnreadCount(token: string) {
    const res = await handle<{ count: number }>(
      await fetch(`${this.baseUrl}/api/notifications/unread-count`, { headers: authHeaders(token) }),
    )
    return res.count
  }
  async markAllRead(token: string) {
    return handle(await fetch(`${this.baseUrl}/api/notifications/mark-read`, { method: 'PATCH', headers: authHeaders(token) }))
  }
}

export interface CurrentLocation {
  lat: number
  lng: number
  displayName: string
}

export class AddressesApi {
  constructor(private baseUrl = API_BASE) {}
  async getCurrentLocation(token: string) {
    return handle<CurrentLocation | null>(
      await fetch(`${this.baseUrl}/api/me/addresses/current-location`, { headers: authHeaders(token) }),
    )
  }
  async upsertCurrentLocation(token: string, lat: number, lng: number, displayName: string) {
    return handle(
      await fetch(`${this.baseUrl}/api/me/addresses/current-location`, {
        method: 'PUT',
        headers: authHeaders(token),
        body: JSON.stringify({ lat, lng, displayName }),
      }),
    )
  }
  async list(token: string) {
    return handle<Address[]>(await fetch(`${this.baseUrl}/api/me/addresses`, { headers: authHeaders(token) }))
  }
  async create(token: string, body: AddressInput) {
    return handle<Address>(
      await fetch(`${this.baseUrl}/api/me/addresses`, { method: 'POST', headers: authHeaders(token), body: JSON.stringify(body) }),
    )
  }
  async update(token: string, id: string, body: Partial<AddressInput>) {
    return handle<Address>(
      await fetch(`${this.baseUrl}/api/me/addresses/${id}`, { method: 'PATCH', headers: authHeaders(token), body: JSON.stringify(body) }),
    )
  }
  async remove(token: string, id: string) {
    return handle(await fetch(`${this.baseUrl}/api/me/addresses/${id}`, { method: 'DELETE', headers: authHeaders(token) }))
  }
}

/** GET /api/business: details for the About, Contact and policy pages (from admin Invoice settings). */
export interface BusinessDetails {
  businessName: string
  legalName: string
  gstin: string
  address: string
  state: string
  phone: string
  email: string
  website: string
  grievanceOfficer: string
  supportHours: string
}

export class BusinessApi {
  constructor(private baseUrl = API_BASE) {}
  async get() {
    return handle<BusinessDetails>(await fetch(`${this.baseUrl}/api/business`, { headers: jsonHeaders() }))
  }
}

export class MealPlansApi {
  constructor(private baseUrl = API_BASE) {}
  async list() {
    return handle<MealPlan[]>(await fetch(`${this.baseUrl}/api/meal-plans`, { headers: jsonHeaders() }))
  }
}

export class SubscriptionsApi {
  constructor(private baseUrl = API_BASE) {}
  async create(
    token: string,
    body: { mealPlanId: string; deliveryDay: Day; startDate: string; endDate: string; isAutoRenew: boolean },
  ) {
    return handle<Subscription>(
      await fetch(`${this.baseUrl}/api/customer/subscriptions`, { method: 'POST', headers: authHeaders(token), body: JSON.stringify(body) }),
    )
  }
  /** Weekly or monthly plan of a dish priced by the dog's weight, delivered every day. */
  async createForDish(
    token: string,
    body: { dishId: string; portion: PortionChoice; addons?: string[]; term: PlanTerm; startDate: string; isAutoRenew: boolean },
  ) {
    return handle<Subscription>(
      await fetch(`${this.baseUrl}/api/customer/subscriptions/dish`, { method: 'POST', headers: authHeaders(token), body: JSON.stringify(body) }),
    )
  }
  /** Sized dishes this customer has already had their one trial day of. */
  async usedTrials(token: string) {
    return handle<{ usedProductIds: string[] }>(await fetch(`${this.baseUrl}/api/customer/trials`, { headers: authHeaders(token) }))
  }
  async listMine(token: string) {
    return handle<Subscription[]>(await fetch(`${this.baseUrl}/api/customer/subscriptions`, { headers: authHeaders(token) }))
  }
  /** Cancels a plan that is still waiting for payment with nothing paid. */
  async cancel(token: string, id: string) {
    return handle<Subscription>(await fetch(`${this.baseUrl}/api/customer/subscriptions/${id}/cancel`, { method: 'POST', headers: authHeaders(token) }))
  }
  /** Pause, resume, skip a delivery, change plan or day, or auto-renewal. */
  async update(token: string, id: string, change: SubscriptionChange) {
    return handle<Subscription>(
      await fetch(`${this.baseUrl}/api/customer/subscriptions/${id}`, {
        method: 'PATCH',
        headers: authHeaders(token),
        body: JSON.stringify(change),
      }),
    )
  }
}

export class OrdersApi {
  constructor(private baseUrl = API_BASE) {}
  async create(
    token: string,
    body: {
      items: { dishId?: string; productId?: string; quantity: number; portion?: PortionChoice; addons?: string[] }[]
      deliveryDate: string
      addressId: string
      couponCode?: string
      useCredit?: boolean
      /** "Feed a community dog": community dog meals to add to this order. */
      communityMeals?: number
    },
  ) {
    return handle<Order>(
      await fetch(`${this.baseUrl}/api/customer/orders`, { method: 'POST', headers: authHeaders(token), body: JSON.stringify(body) }),
    )
  }
  /** How much a coupon takes off an items subtotal (paise); throws with code INVALID_COUPON if it can't be used. */
  async checkCoupon(token: string, code: string, subtotal: number) {
    return handle<CouponCheck>(
      await fetch(`${this.baseUrl}/api/customer/coupons/check`, {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({ code, subtotal }),
      }),
    )
  }
  /** Price of one "Feed a community dog" meal, and whether it is offered right now. */
  async communityMeal() {
    return handle<CommunityMealOffer>(await fetch(`${this.baseUrl}/api/community-meal`, { headers: jsonHeaders() }))
  }
  /** Dishes with a daily limit and what's booked per date, so sold-out dates can be greyed out. */
  async availability() {
    return handle<DishAvailability[]>(await fetch(`${this.baseUrl}/api/availability`, { headers: jsonHeaders() }))
  }
  async listMine(token: string) {
    return handle<Order[]>(await fetch(`${this.baseUrl}/api/customer/orders`, { headers: authHeaders(token) }))
  }
  /** Cancels an order that is still waiting for payment with nothing paid. */
  async cancel(token: string, id: string) {
    return handle<Order>(await fetch(`${this.baseUrl}/api/customer/orders/${id}/cancel`, { method: 'POST', headers: authHeaders(token) }))
  }
}

/** Sponsor meals for streeties, with no food order. Paid like an order (WhatsApp invoice or Pay online). */
export class SponsorshipsApi {
  constructor(private baseUrl = API_BASE) {}
  async create(token: string, meals: number) {
    return handle<Order>(
      await fetch(`${this.baseUrl}/api/customer/sponsorships`, { method: 'POST', headers: authHeaders(token), body: JSON.stringify({ meals }) }),
    )
  }
  async listMine(token: string) {
    return handle<Order[]>(await fetch(`${this.baseUrl}/api/customer/sponsorships`, { headers: authHeaders(token) }))
  }
}

/** Public delivery coverage: the pincode checker and the coverage map read from here. */
export class ServiceabilityApi {
  constructor(private baseUrl = API_BASE) {}
  async areas() {
    return handle<ServiceableArea[]>(await fetch(`${this.baseUrl}/api/serviceable-areas`, { headers: jsonHeaders() }))
  }
  async check(pincode: string) {
    return handle<PincodeCheck>(
      await fetch(`${this.baseUrl}/api/check-pincode?pincode=${encodeURIComponent(pincode)}`, { headers: jsonHeaders() }),
    )
  }
}

export class CampaignsApi {
  private base = `${API_BASE}/api/customer/campaigns`
  async list(token: string) {
    return handle<Campaign[]>(await fetch(this.base, { headers: authHeaders(token) }))
  }
  async contribute(token: string, campaignId: string) {
    return handle(
      await fetch(`${this.base}/${campaignId}/contributions`, { method: 'POST', headers: authHeaders(token), body: JSON.stringify({}) }),
    )
  }
}
