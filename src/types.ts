export interface User {
  id: string
  name: string
  email: string
  phone?: string | null
  isLoyalty?: boolean
}

export const ALLERGENS = ['chicken', 'mutton', 'fish', 'egg', 'dairy', 'wheat', 'rice', 'soy'] as const
export type Allergen = (typeof ALLERGENS)[number]

export interface Nutrition {
  kcalPer100g?: number
  proteinPct?: number
  fatPct?: number
  fibrePct?: number
  moisturePct?: number
}

/** Ingredient transparency. Older API builds don't send these, so every field is optional. */
export interface FoodDetails {
  ingredients?: string[]
  allergens?: Allergen[]
  nutrition?: Nutrition | null
  benefits?: string
  isCommunityMeal?: boolean
}

/** Gravy only or gravy + rice, for dishes priced by the dog's weight. */
export type PortionStyle = 'GRAVY_RICE' | 'GRAVY'
export type PlanTerm = 'WEEK' | 'MONTH'

export interface SizeOption {
  grams: number
  mealPrice: number // paise
}

/** A weight band of a sized dish, e.g. The Classics, up to 20 kg. */
export interface DishSize {
  id: string
  name: string
  maxWeightKg: number
  baseGrams: number
  options: Partial<Record<PortionStyle, SizeOption>>
}

/** Sizes, styles and plan terms of a dish priced by the dog's weight. */
export interface Sizing {
  mealsPerDay: number
  deliveryFeePerDay: number // paise
  trial: boolean
  weeklyDiscountPct: number
  monthlyDiscountPct: number
  sizes: DishSize[]
  styles: { id: PortionStyle; label: string }[]
  terms: { id: PlanTerm; label: string; days: number; discountPct: number }[]
}

export interface PortionChoice {
  sizeId: string
  style: PortionStyle
}

/** A chosen size, worked out by the server (cart lines, order lines, subscriptions). */
export interface Portion extends PortionChoice {
  sizeName: string
  maxWeightKg: number
  styleLabel: string
  mealGrams: number
  mealsPerDay: number
  mealPrice: number
  /** One day's food, without delivery (paise). */
  dayPrice: number
  deliveryFeePerDay: number
  label: string
  trial?: boolean
}

export interface Product extends FoodDetails {
  id: string
  name: string
  description: string
  price: number // paise; for a sized dish, its cheapest day
  imageUrl: string | null
  isActive: boolean
  /** Set when the dish is portioned and priced by the dog's weight. */
  sizing?: Sizing | null
  createdAt?: string
  updatedAt?: string
}

export interface Dish extends FoodDetails {
  id: string
  name: string
  description: string
  price: number // paise
  imageUrl: string
  isActive: boolean
  sizing?: Sizing | null
}

export interface MealPlanDish {
  id: string
  dishId: string
  name: string
  description?: string
  price: number
  imageUrl?: string
  isActive: boolean
  allergens?: Allergen[]
}

export interface MealPlan {
  id: string
  name: string
  description: string
  price: number // paise per month
  imageUrl: string
  isActive: boolean
  dishes: MealPlanDish[]
}

/** portion is set for a sized dish's trial day (always quantity 1). */
export type CartItem =
  | { dish: Dish; product?: undefined; quantity: number; portion?: Portion }
  | { product: Product; dish?: undefined; quantity: number; portion?: Portion }

export type AddressType = 'HOME' | 'WORK' | 'OTHER'

export interface AddressInput {
  type: AddressType
  fullName: string
  phone: string
  line1: string
  line2: string
  city: string
  state: string
  pin: string
  lat: number | null
  lng: number | null
}

export interface Address extends Omit<AddressInput, 'line2'> {
  id: string
  line2?: string | null
  updatedAt?: string
}

export type Day = 'SUNDAY' | 'MONDAY' | 'TUESDAY' | 'WEDNESDAY' | 'THURSDAY' | 'FRIDAY' | 'SATURDAY'

export type OrderStatus =
  | 'PENDING'
  | 'CONFIRMED'
  | 'READY_FOR_DELIVERY'
  | 'IN_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED'

export interface OrderItem {
  dish?: Dish | null
  product?: Product | null
  quantity: number
  portion?: Portion | null
}

/** The dish or product an order line is for. */
export function orderItemSubject(item: OrderItem) {
  return (item.dish ?? item.product) as { name: string; price: number }
}

export interface Order {
  id: string
  status: OrderStatus
  createdAt: string
  deliveryDate: string
  /** Lines can reference a dish or a product, mirroring the cart. */
  items: OrderItem[]
  settlement?: { totalAmount: number | null; status?: 'UNSETTLED' | 'PARTIAL' | 'SETTLED' | null } | null
  /** Kindness contributions added to this order at checkout. */
  contributions?: { campaign: string; amount: number; status: 'PENDING' | 'SUCCESS' | 'FAILED' }[]
  /** Money off from a coupon or a friend's invite (paise). */
  discount?: { amount: number; label: string; couponCode: string | null } | null
  /** Referral credit spent on this order (paise). */
  creditUsed?: number
  /** Delivery charge (paise), for orders with a sized dish. */
  deliveryFee?: number
  /** "Feed a community dog" meals added at checkout (paise). */
  communityMeals?: { count: number; pricePerMeal: number; amount: number } | null
  /** The GST invoice we sent for this order, once made. */
  invoice?: { number: string; url: string } | null
}

/** "Feed a community dog" at checkout: price of one meal (paise) and whether it is offered. */
export interface CommunityMealOffer {
  enabled: boolean
  price: number
}

/** Invite code, referral credit and what referrals give (amounts in paise). */
export interface Rewards {
  referralCode: string
  creditBalance: number
  referralsEnabled: boolean
  rewardAmount: number
  friendDiscount: number
  friendsJoined: number
  friendsRewarded: number
  welcomeDiscount: number
  history: { amount: number; reason: string; createdAt: string }[]
}

/** A dish with a daily limit and how many are booked per delivery date (YYYY-MM-DD). */
export interface DishAvailability {
  productId: string
  dailyCapacity: number
  booked: Record<string, number>
}

export interface CouponCheck {
  code: string
  discount: number
  label: string
}

export interface Campaign {
  id: string
  name: string
  description?: string
  imageUrl?: string | null
  costAmount: number
  summary: { totalRaised: number; successfulContributionCount: number }
}

export interface Subscription {
  id: string
  mealPlanId: string | null
  status: string
  mealPlanName?: string
  /** DAILY for a sized dish delivered every day. */
  deliveryDay?: Day | 'DAILY' | null
  /** Set for a weekly or monthly plan of one sized dish. */
  productId?: string | null
  term?: PlanTerm | null
  portion?: Portion | null
  startDate?: string
  endDate?: string
  isAutoRenew?: boolean
  price?: number
  pausedFrom?: string | null
  pausedUntil?: string | null
  skippedDates?: string[]
}

export type SubscriptionChange =
  | { action: 'pause'; resumeOn?: string | null }
  | { action: 'resume' }
  | { action: 'skip'; date: string }
  | { action: 'unskip'; date: string }
  | { action: 'change'; mealPlanId?: string; deliveryDay?: Day }
  | { action: 'autoRenew'; isAutoRenew: boolean }

export type Activity = 'LOW' | 'NORMAL' | 'HIGH'

export interface PetInput {
  name: string
  ageMonths: number
  weightKg: number
  activity: Activity
  isNeutered: boolean
  allergies: Allergen[]
}

export interface Pet extends PetInput {
  id: string
}

/** GET /api/me/impact: counts only paid, non-cancelled orders. */
export interface Impact {
  paidOrders: number
  communityDogsFed: number
  kindnessRupees: number
}

export interface AppNotification {
  id: string
  type: string
  title: string
  body: string
  isRead: boolean
  createdAt: string
}

export interface SavedLocation {
  lat: number
  lng: number
  address: string
}

/** An active delivery pincode, as returned by GET /api/serviceable-areas. */
export interface ServiceableArea {
  pincode: string
  areaName: string
  localities: string[]
  zone: string
  latitude: number | null
  longitude: number | null
}

/** GET /api/check-pincode result. */
export interface PincodeCheck {
  pincode: string
  serviceable: boolean
  area_name?: string
  localities?: string[]
  zone?: string
}
