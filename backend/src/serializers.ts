import { config } from './config.js'
import { query, type Queryable } from './db.js'
import { publicSizing, readSizing } from './sizing.js'
import { publicAddons, readAddons } from './addons.js'
import { readProductSeo } from './seo.js'

/** Stored image paths like /storage/x.jpg become full links; full URLs pass through unchanged. */
/** Public link to an invoice PDF (unguessable token), safe to send to the customer. */
export function invoiceUrl(token: string) {
  return `${config.publicUrl}/invoices/${token}.pdf`
}

export function imageUrl(value: string | null | undefined): string | null {
  if (!value) return null
  if (/^https?:\/\//i.test(value)) return value
  return `${config.publicUrl}${value.startsWith('/') ? '' : '/'}${value}`
}

/** A dish's photos: the saved gallery, or just its main image for dishes set up before galleries. */
export function productImages(r: { images?: unknown; image_url?: string | null }): { url: string; alt: string }[] {
  const list = Array.isArray(r.images) ? r.images : []
  const out = list
    .map((i: any) => ({ url: imageUrl(typeof i?.url === 'string' ? i.url : null), alt: typeof i?.alt === 'string' ? i.alt : '' }))
    .filter((i): i is { url: string; alt: string } => !!i.url)
  if (out.length) return out
  const main = imageUrl(r.image_url)
  return main ? [{ url: main, alt: '' }] : []
}

/** A dish for the menu. Sized dishes (priced by the dog's weight) carry their sizes; admins also get the recipe. */
export function product(r: any, opts: { admin?: boolean } = {}) {
  const sizing = readSizing(r.sizing)
  return {
    id: r.id,
    /** The dish's web address: nomnomtails.in/dish/<slug>. */
    slug: r.slug ?? null,
    name: r.name,
    description: r.description,
    price: r.price,
    imageUrl: imageUrl(r.image_url),
    /** All photos in order (the first is imageUrl), for the dish page's carousel. */
    images: productImages(r),
    isActive: r.is_active,
    sortOrder: r.sort_order,
    ingredients: r.ingredients ?? [],
    allergens: r.allergens ?? [],
    nutrition: r.nutrition ?? null,
    benefits: r.benefits ?? '',
    isCommunityMeal: r.is_community_meal ?? false,
    /** Portions that can be cooked per delivery date; null = no limit. */
    dailyCapacity: r.daily_capacity ?? null,
    /** null for a dish with one price. */
    sizing: opts.admin ? sizing : publicSizing(sizing),
    /** Add-on groups customers can pick from (extra chicken, extra vegetables...). */
    addons: opts.admin ? readAddons(r.addons) : publicAddons(readAddons(r.addons)),
    /** What Google and link previews show (admin only; the website gets ready tags from /api/seo/page). */
    ...(opts.admin ? { seo: readProductSeo(r.seo) } : {}),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

export function pet(r: any) {
  return {
    id: r.id,
    name: r.name,
    ageMonths: r.age_months,
    weightKg: Number(r.weight_kg),
    activity: r.activity,
    isNeutered: r.is_neutered,
    allergies: r.allergies ?? [],
    createdAt: r.created_at,
  }
}

export async function mealPlans(where: string, params: unknown[] = [], db?: Queryable) {
  const plans = await query(`SELECT * FROM meal_plans ${where} ORDER BY sort_order, created_at`, params, db)
  if (plans.length === 0) return []
  const items = await query(
    `SELECT i.id, i.meal_plan_id, i.product_id, p.name, p.description, p.price, p.image_url, p.is_active, p.allergens
       FROM meal_plan_items i JOIN products p ON p.id = i.product_id
      WHERE i.meal_plan_id = ANY($1) ORDER BY i.sort_order, p.name`,
    [plans.map((p) => p.id)],
    db,
  )
  return plans.map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    price: p.price,
    imageUrl: imageUrl(p.image_url),
    isActive: p.is_active,
    sortOrder: p.sort_order,
    createdAt: p.created_at,
    updatedAt: p.updated_at,
    dishes: items
      .filter((i) => i.meal_plan_id === p.id)
      .map((i) => ({
        id: i.id,
        dishId: i.product_id,
        name: i.name,
        description: i.description,
        price: i.price,
        imageUrl: imageUrl(i.image_url),
        isActive: i.is_active,
        allergens: i.allergens ?? [],
      })),
  }))
}

export function address(r: any) {
  return {
    id: r.id,
    type: r.type,
    fullName: r.full_name,
    phone: r.phone,
    line1: r.line1,
    line2: r.line2,
    city: r.city,
    state: r.state,
    pin: r.pin,
    lat: r.lat,
    lng: r.lng,
    /** Daily subscriptions deliver to the most recently updated address. */
    updatedAt: r.updated_at,
  }
}

export function timeSlot(r: any) {
  return { id: r.id, day: r.day, startTime: r.start_time, endTime: r.end_time, isActive: r.is_active }
}

/** Orders in the shape the app expects, with lines as { dish | product, quantity }. */
export async function orders(where: string, params: unknown[] = [], extra = '', db?: Queryable) {
  const rows = await query(
    `SELECT o.*, u.name AS user_name, u.email AS user_email, COALESCE(NULLIF(u.phone, ''), o.address->>'phone') AS user_phone, inv.number AS invoice_number, inv.token AS invoice_token
       FROM orders o JOIN users u ON u.id = o.user_id LEFT JOIN invoices inv ON inv.order_id = o.id ${where}
      ORDER BY o.created_at DESC ${extra}`,
    params,
    db,
  )
  if (rows.length === 0) return []
  const ids = rows.map((r) => r.id)
  const lines = await query('SELECT * FROM order_items WHERE order_id = ANY($1) ORDER BY id', [ids], db)
  const gifts = await query(
    `SELECT cc.order_id, cc.amount, cc.status, c.name FROM campaign_contributions cc JOIN campaigns c ON c.id = cc.campaign_id
      WHERE cc.order_id = ANY($1)`,
    [ids],
    db,
  )
  return rows.map((o) => ({
    id: o.id,
    /** FOOD, or SPONSORSHIP: meals sponsored for streeties, with no food (communityMeals holds the count). */
    kind: o.kind ?? 'FOOD',
    status: o.status,
    createdAt: o.created_at,
    updatedAt: o.updated_at,
    deliveryDate: o.delivery_date,
    timeSlotId: o.time_slot_id,
    slot: o.slot_label,
    address: o.address,
    adminNote: o.admin_note,
    customer: { id: o.user_id, name: o.user_name, email: o.user_email, phone: o.user_phone },
    items: lines
      .filter((l) => l.order_id === o.id)
      .map((l) => {
        const subject = {
          id: l.product_id ?? l.id,
          name: l.name,
          description: l.description,
          price: l.price,
          imageUrl: imageUrl(l.image_url),
          isActive: true,
        }
        const portion = l.portion ?? undefined
        const addons = l.addons?.length ? l.addons : undefined
        return l.kind === 'product'
          ? { product: subject, quantity: l.quantity, portion, addons }
          : { dish: subject, quantity: l.quantity, portion, addons }
      }),
    contributions: gifts
      .filter((g) => g.order_id === o.id)
      .map((g) => ({ campaign: g.name, amount: g.amount, status: g.status })),
    settlement: { totalAmount: o.total_amount, paidAmount: o.paid_amount, status: o.payment_status, method: o.payment_method },
    discount: o.discount_amount
      ? { amount: o.discount_amount, label: o.discount_label ?? o.coupon_code ?? 'Discount', couponCode: o.coupon_code ?? null }
      : null,
    creditUsed: o.credit_used ?? 0,
    deliveryFee: o.delivery_fee ?? 0,
    /** Community dog meals the customer added at checkout ("Feed a community dog"). */
    communityMeals: o.community_meals
      ? { count: o.community_meals, pricePerMeal: o.community_meal_price, amount: o.community_meals * o.community_meal_price }
      : null,
    invoice: o.invoice_number ? { number: o.invoice_number, url: invoiceUrl(o.invoice_token) } : null,
  }))
}

export function subscription(r: any) {
  return {
    id: r.id,
    mealPlanId: r.meal_plan_id,
    mealPlanName: r.plan_name ?? r.meal_plan_name ?? undefined,
    /** Set for a weekly or monthly subscription to one sized dish, delivered every day. */
    productId: r.product_id ?? null,
    term: r.term ?? null,
    portion: r.portion ?? null,
    deliveryDay: r.delivery_day,
    timeSlotId: r.time_slot_id,
    slot: r.slot_label,
    startDate: r.start_date,
    endDate: r.end_date,
    isAutoRenew: r.is_auto_renew,
    price: r.price,
    status: r.status,
    pausedFrom: r.paused_from ?? null,
    pausedUntil: r.paused_until ?? null,
    skippedDates: r.skipped_dates ?? [],
    settlement: { totalAmount: r.price, paidAmount: r.paid_amount ?? 0, status: r.payment_status ?? 'UNSETTLED', method: r.payment_method ?? null },
    createdAt: r.created_at,
    ...(r.invoice_number !== undefined ? { invoice: r.invoice_number ? { number: r.invoice_number, sentAt: r.invoice_sent_at ?? null } : null } : {}),
    ...(r.user_name ? { customer: { id: r.user_id, name: r.user_name, email: r.user_email, phone: r.user_phone } } : {}),
  }
}

export async function campaigns(where: string, params: unknown[] = []) {
  const rows = await query(
    `SELECT c.*,
            COALESCE(SUM(cc.amount) FILTER (WHERE cc.status = 'SUCCESS'), 0) AS total_raised,
            COUNT(cc.id) FILTER (WHERE cc.status = 'SUCCESS') AS success_count
       FROM campaigns c LEFT JOIN campaign_contributions cc ON cc.campaign_id = c.id
       ${where}
      GROUP BY c.id ORDER BY c.created_at DESC`,
    params,
  )
  return rows.map((c) => ({
    id: c.id,
    name: c.name,
    description: c.description,
    imageUrl: imageUrl(c.image_url),
    costAmount: c.cost_amount,
    isActive: c.is_active,
    summary: { totalRaised: c.total_raised, successfulContributionCount: c.success_count },
  }))
}

export function notification(r: any) {
  return { id: r.id, type: r.type, title: r.title, body: r.body, isRead: r.is_read, createdAt: r.created_at }
}
