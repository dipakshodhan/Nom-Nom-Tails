export interface User {
  id: string
  name: string
  email: string
  phone?: string | null
  isLoyalty?: boolean
  /** The customer clicked the link we emailed (or signed in with Google). */
  emailVerified?: boolean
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
/** One photo of a dish; alt describes it for screen readers. */
export interface ProductImage {
  url: string
  alt: string
}

export interface FoodDetails {
  /** All photos in order, the first is imageUrl (older API builds don't send this). */
  images?: ProductImage[]
  ingredients?: string[]
  allergens?: Allergen[]
  nutrition?: Nutrition | null
  benefits?: string
  isCommunityMeal?: boolean
}

/** Gravy only or gravy + rice, for dishes priced by the dog's weight. */
export type PortionStyle = 'GRAVY_RICE' | 'GRAVY'
export type PlanTerm = 'WEEK' | 'MONTH' | 'QUARTER'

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
  /** The usual meals a day (picked first). */
  mealsPerDay: number
  /** Meals a day customers can choose from (older API builds don't send it: only mealsPerDay). */
  mealOptions?: number[]
  /** Charge per delivery (paise): every day, or once a week when weeklyDelivery is on. */
  deliveryFeePerDay: number
  /** Frozen dishes: plans deliver a week of meals once a week; the monthly plan is 28 days. */
  weeklyDelivery?: boolean
  trial: boolean
  weeklyDiscountPct: number
  monthlyDiscountPct: number
  quarterlyDiscountPct?: number
  sizes: DishSize[]
  styles: { id: PortionStyle; label: string }[]
  /** Only the plans on sale now. */
  terms: { id: PlanTerm; label: string; days: number; discountPct: number }[]
}

/** An add-on customers can pick on a dish ("Extra chicken"). price is paise per portion, or per meal for a sized dish. */
export interface AddonOption {
  id: string
  name: string
  price: number
  grams?: number | null
  /** Sized dishes: price and grams per meal for each size id (others use price and grams). */
  sizes?: Record<string, { price: number; grams?: number | null }>
}

/** A group of add-ons: required = pick at least one; multiple = can pick more than one. */
export interface AddonGroup {
  id: string
  name: string
  required: boolean
  multiple: boolean
  options: AddonOption[]
}

/** An add-on as picked (priced for the chosen size), on cart lines, order lines and subscriptions. */
export interface ChosenAddon {
  groupId?: string
  group?: string
  id: string
  name: string
  price: number
  grams?: number | null
}

export interface PortionChoice {
  sizeId: string
  style: PortionStyle
  /** Meals a day; the dish's usual number when left out. */
  mealsPerDay?: number
}

/** A chosen size, worked out by the server (cart lines, order lines, subscriptions). */
export interface Portion extends PortionChoice {
  mealsPerDay: number
  sizeName: string
  maxWeightKg: number
  styleLabel: string
  mealGrams: number
  mealPrice: number
  /** One day's food, without delivery (paise). */
  dayPrice: number
  deliveryFeePerDay: number
  /** Days of meals in each plan delivery (7 for weekly-delivered dishes). */
  daysPerDelivery?: number
  label: string
  trial?: boolean
  /** Add-ons with it; dayPrice already includes them. */
  addons?: ChosenAddon[]
  addonsMealPrice?: number
}

export interface Product extends FoodDetails {
  id: string
  /** Web address: /dish/<slug> (older API builds don't send it; the id works too). */
  slug?: string | null
  name: string
  description: string
  price: number // paise; for a sized dish, its cheapest day
  imageUrl: string | null
  isActive: boolean
  /** Set when the dish is portioned and priced by the dog's weight. */
  sizing?: Sizing | null
  /** Add-ons customers can pick (older API builds don't send this). */
  addons?: AddonGroup[]
  createdAt?: string
  updatedAt?: string
}

export interface Dish extends FoodDetails {
  id: string
  slug?: string | null
  name: string
  description: string
  price: number // paise
  imageUrl: string
  isActive: boolean
  sizing?: Sizing | null
  addons?: AddonGroup[]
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

/**
 * portion is set for a sized dish's trial day (always quantity 1). addons are the extras picked; the
 * same dish with other add-ons is another line.
 */
export type CartItem =
  | { dish: Dish; product?: undefined; quantity: number; portion?: Portion; addons?: ChosenAddon[] }
  | { product: Product; dish?: undefined; quantity: number; portion?: Portion; addons?: ChosenAddon[] }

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
  addons?: ChosenAddon[] | null
}

/** The dish or product an order line is for. */
export function orderItemSubject(item: OrderItem) {
  return (item.dish ?? item.product) as { name: string; price: number }
}

export interface Order {
  id: string
  /** SPONSORSHIP: meals sponsored for streeties with no food (communityMeals holds the count). */
  kind?: 'FOOD' | 'SPONSORSHIP'
  status: OrderStatus
  createdAt: string
  deliveryDate: string
  /** Lines can reference a dish or a product, mirroring the cart. */
  items: OrderItem[]
  settlement?: { totalAmount: number | null; paidAmount?: number | null; status?: 'UNSETTLED' | 'PARTIAL' | 'SETTLED' | null; method?: string | null } | null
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
  /** Streetie meals customers have paid for so far (newer API only). */
  mealsSponsored?: number
  /** All streetie meals served: sponsored meals plus the kindness meter (5% of paid orders and plans) in meals. */
  mealsServed?: number
  /** mealsServed for orders and plans placed this month. */
  mealsServedThisMonth?: number
  /** Streetie meals to serve each month (owner setting). */
  monthlyGoal?: number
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
  /** What has been paid for this plan (paise). */
  settlement?: { totalAmount: number | null; paidAmount?: number | null; status?: 'UNSETTLED' | 'PARTIAL' | 'SETTLED' | null; method?: string | null } | null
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
