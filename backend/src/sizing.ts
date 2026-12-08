import { z } from 'zod'
import { badRequest } from './http.js'
import { addonsPrice, addonsText, type ResolvedAddon } from './addons.js'
import { roundRupee, rupeePrice } from './money.js'

/**
 * Dishes portioned and priced by the dog's weight. A sized dish has weight bands ("The Minis, up to
 * 10 kg"), each with grams and a price per meal for every style (gravy only, gravy + rice). The
 * recipe is stored once as percentages of the band's base grams, so the kitchen sheet can work out
 * raw quantities for any mix of sizes. Prices are in paise, always whole rupees.
 */

export const STYLES = ['GRAVY_RICE', 'GRAVY'] as const
export type Style = (typeof STYLES)[number]
export const STYLE_LABELS: Record<Style, string> = { GRAVY_RICE: 'Gravy + rice', GRAVY: 'Gravy only' }

export const TERMS = {
  WEEK: { days: 7, label: 'Weekly' },
  MONTH: { days: 30, label: 'Monthly' },
  QUARTER: { days: 84, label: 'Quarterly' },
} as const
export type Term = keyof typeof TERMS
const TERM_IDS = Object.keys(TERMS) as Term[]
/** Plans customers can pick when the owner hasn't chosen: quarterly stays off until switched on. */
const DEFAULT_TERMS: Term[] = ['WEEK', 'MONTH']

const grams = z.number().positive().max(10000)
const paise = rupeePrice()
const pct = z.number().min(0).max(90)

const option = z.object({ grams, mealPrice: paise }).strict()

export const sizingSchema = z
  .object({
    /** The usual meals a day (picked first for customers). */
    mealsPerDay: z.number().int().min(1).max(4).default(2),
    /** Meals a day customers can choose from (1 or 2...). Only the usual number when not set. */
    mealOptions: z.array(z.number().int().min(1).max(4)).min(1).max(4).optional(),
    /** Delivery charge for each delivery: every day, or once a week when weeklyDelivery is on. */
    deliveryFeePerDay: paise.default(0),
    /**
     * Frozen dishes: plans are delivered once a week (7 days of meals in one bag, on the start date's
     * weekday), the delivery charge is per weekly delivery, and the monthly plan is 4 weeks (28 days).
     */
    weeklyDelivery: z.boolean().default(false),
    /** Customers may order one trial day before they subscribe. */
    trial: z.boolean().default(true),
    weeklyDiscountPct: pct.default(0),
    monthlyDiscountPct: pct.default(0),
    quarterlyDiscountPct: pct.default(0),
    /** Plans customers can subscribe to (weekly and monthly when not set). */
    offeredTerms: z.array(z.enum(TERM_IDS as [Term, ...Term[]])).max(TERM_IDS.length).optional(),
    /** Styles customers can choose now (all priced styles when not set). Prices of the others stay saved. */
    offeredStyles: z.array(z.enum(STYLES)).min(1, 'Offer at least one style').max(STYLES.length).optional(),
    sizes: z
      .array(
        z
          .object({
            id: z.string().trim().max(60).regex(/^[a-z0-9-]*$/, 'Use lowercase letters, numbers and dashes').optional(),
            name: z.string().trim().min(1, 'Give each size a name').max(60),
            maxWeightKg: z.number().positive().max(150),
            baseGrams: grams,
            options: z
              .object({ GRAVY: option.optional(), GRAVY_RICE: option.optional() })
              .strict()
              .refine((o) => !!(o.GRAVY || o.GRAVY_RICE), 'Each size needs a price for at least one style'),
          })
          .strict(),
      )
      .min(1, 'Add at least one size')
      .max(20),
    recipe: z
      .array(
        z
          .object({
            ingredient: z.string().trim().min(1).max(80),
            percent: z.number().min(0).max(200),
            onlyStyle: z.enum(STYLES).optional(),
          })
          .strict(),
      )
      .max(40)
      .default([]),
    /** Water added while cooking the gravy: millilitres per kg of raw gravy mix (rice not counted). */
    waterMlPerKg: z.number().min(0).max(2000).default(0),
    /** Kg of cooked rice from 1 kg of raw rice (about 3.2 for broken rice in a pressure cooker). 0 = rice shown cooked only. */
    riceCookedYield: z.number().min(0).max(10).default(0),
    /** Water to cook the rice in: millilitres per kg of raw rice (2300 = rice to water 1:2.3). 0 = what the yield soaks up. */
    riceWaterMlPerKg: z.number().min(0).max(10000).default(0),
  })
  .strict()
  .transform((s, ctx) => {
    const sizes = [...s.sizes].sort((a, b) => a.maxWeightKg - b.maxWeightKg)
    const ids = new Set<string>()
    for (const size of sizes) {
      size.id ||= `up-to-${String(size.maxWeightKg).replace('.', '-')}kg`
      if (ids.has(size.id)) {
        ctx.addIssue({ code: 'custom', path: ['sizes'], message: `Two sizes are both up to ${size.maxWeightKg} kg. Give each size a different maximum weight.` })
        return z.NEVER
      }
      ids.add(size.id)
    }
    const offeredTerms = s.offeredTerms ? TERM_IDS.filter((t) => s.offeredTerms!.includes(t)) : undefined
    const offeredStyles = s.offeredStyles ? STYLES.filter((st) => s.offeredStyles!.includes(st)) : undefined
    if (offeredStyles && !sizes.some((z) => offeredStyles.some((st) => z.options[st]))) {
      ctx.addIssue({ code: 'custom', path: ['offeredStyles'], message: 'None of the sizes has a price for the styles you offer.' })
      return z.NEVER
    }
    // The usual number is always one of the choices.
    const mealOptions = s.mealOptions ? [...new Set([...s.mealOptions, s.mealsPerDay])].sort((a, b) => a - b) : undefined
    return { ...s, mealOptions, offeredStyles, offeredTerms, sizes: sizes as (typeof sizes[number] & { id: string })[] }
  })

export type Sizing = z.output<typeof sizingSchema>

/** What a customer picked: a size, a style and how many meals a day (the dish's usual number when left out). */
export const portionChoice = z.object({
  sizeId: z.string().min(1).max(60),
  style: z.enum(STYLES),
  mealsPerDay: z.number().int().min(1).max(4).optional(),
})
export type PortionChoice = z.infer<typeof portionChoice>

export interface Portion {
  sizeId: string
  sizeName: string
  maxWeightKg: number
  style: Style
  styleLabel: string
  baseGrams: number
  mealGrams: number
  mealsPerDay: number
  mealPrice: number
  /** One day's food (all meals), without delivery. */
  dayPrice: number
  deliveryFeePerDay: number
  /** Days of meals in each delivery of a plan: 7 for weekly-delivered (frozen) dishes, otherwise 1. */
  daysPerDelivery?: number
  label: string
  trial?: boolean
  /** Add-ons chosen with it (prices per meal); dayPrice already includes them. */
  addons?: ResolvedAddon[]
  addonsMealPrice?: number
}

export function portionLabel(p: Pick<Portion, 'sizeName' | 'maxWeightKg' | 'styleLabel' | 'mealsPerDay' | 'mealGrams'>) {
  return `${p.sizeName} (up to ${p.maxWeightKg} kg) · ${p.styleLabel} · ${p.mealsPerDay} × ${Math.round(p.mealGrams)} g a day`
}

/** Styles customers can pick now. */
export const offeredStyles = (s: Sizing): Style[] => s.offeredStyles ?? [...STYLES]
export const offeredTerms = (s: Sizing): Term[] => s.offeredTerms ?? DEFAULT_TERMS
/** Meals a day customers can pick, smallest first. */
export const mealOptions = (s: Sizing): number[] => s.mealOptions ?? [s.mealsPerDay]
/** The owner's discount on the food for a plan. */
export const termDiscountPct = (s: Sizing, term: Term) =>
  term === 'QUARTER' ? s.quarterlyDiscountPct : term === 'MONTH' ? s.monthlyDiscountPct : s.weeklyDiscountPct

/** Days a plan runs: weekly-delivered dishes have a 4-week (28-day) month. */
export const termDays = (s: Sizing, term: Term) => (s.weeklyDelivery && term === 'MONTH' ? 28 : TERMS[term].days)
/** Days of meals in each plan delivery. */
export const daysPerDelivery = (s: Sizing) => (s.weeklyDelivery ? 7 : 1)

/** The full portion for a size and style of this dish, or a 400 if it doesn't exist (any more). */
export function resolvePortion(sizing: Sizing, choice: PortionChoice | null | undefined, dishName = 'this dish'): Portion {
  if (!choice) throw badRequest(`Choose your furbaby's size for ${dishName}.`, [{ path: 'portion', message: 'Choose a size' }])
  const size = sizing.sizes.find((s) => s.id === choice.sizeId)
  const opt = offeredStyles(sizing).includes(choice.style) ? size?.options[choice.style] : undefined
  if (!size || !opt) {
    throw badRequest(`That size of ${dishName} is no longer available. Please choose your furbaby's size again.`, [
      { path: 'portion', message: 'Choose a size' },
    ])
  }
  const meals = choice.mealsPerDay ?? sizing.mealsPerDay
  if (!mealOptions(sizing).includes(meals)) {
    throw badRequest(`${dishName} isn't available at ${meals} meal${meals === 1 ? '' : 's'} a day. Please choose again.`, [
      { path: 'portion', message: 'Choose meals a day' },
    ])
  }
  const p = {
    sizeId: size.id,
    sizeName: size.name,
    maxWeightKg: size.maxWeightKg,
    style: choice.style,
    styleLabel: STYLE_LABELS[choice.style],
    baseGrams: size.baseGrams,
    mealGrams: opt.grams,
    mealsPerDay: meals,
    mealPrice: opt.mealPrice,
    dayPrice: opt.mealPrice * meals,
    deliveryFeePerDay: sizing.deliveryFeePerDay,
  }
  return { ...p, label: portionLabel(p) }
}

/** The portion with its add-ons: their price per meal is added to every meal of the day. */
export function withAddons(portion: Portion, addons: ResolvedAddon[]): Portion {
  if (!addons.length) return portion
  const addonsMealPrice = addonsPrice(addons)
  return {
    ...portion,
    addons,
    addonsMealPrice,
    dayPrice: (portion.mealPrice + addonsMealPrice) * portion.mealsPerDay,
    label: `${portion.label} · ${addonsText(addons)}`,
  }
}

/**
 * Price of a weekly, monthly or quarterly subscription: discount on the food only (rounded to the rupee),
 * delivery charged per delivery (every day, or once a week for weekly-delivered dishes).
 */
export function termPrice(sizing: Sizing, portion: Portion, term: Term) {
  const days = termDays(sizing, term)
  const discountPct = termDiscountPct(sizing, term)
  const food = portion.dayPrice * days
  const discount = roundRupee((food * discountPct) / 100)
  const deliveries = Math.ceil(days / daysPerDelivery(sizing))
  const delivery = portion.deliveryFeePerDay * deliveries
  return { days, deliveries, food, discountPct, discount, delivery, total: roundRupee(food - discount + delivery) }
}

/** The cheapest day's food (fewest meals a day on offer), shown on the menu as "from ₹…/day". */
export function fromPrice(sizing: Sizing) {
  let min = Infinity
  const meals = Math.min(...mealOptions(sizing))
  for (const s of sizing.sizes) {
    for (const st of offeredStyles(sizing)) {
      const o = s.options[st]
      if (o) min = Math.min(min, o.mealPrice * meals)
    }
  }
  return Number.isFinite(min) ? min : 0
}

/** The two parts of a sized meal, cooked apart: the gravy (with its water) and the rice. */
export type RecipePart = 'GRAVY' | 'RICE'
export const PART_LABELS: Record<RecipePart, string> = { GRAVY: 'Gravy', RICE: 'Rice' }

/** Rice lines are the ones only used in gravy + rice meals; everything else goes into the gravy. */
export const recipePart = (r: { onlyStyle?: Style }): RecipePart => (r.onlyStyle === 'GRAVY_RICE' ? 'RICE' : 'GRAVY')

export interface IngredientAmount {
  ingredient: string
  /** Grams, or millilitres for water. */
  grams: number
  part: RecipePart
  unit: 'g' | 'ml'
  water?: true
  /** Water worked out for the cook: not bought, so left out of the stock count. */
  derived?: true
  /** The cooked weight the raw rice and water make, shown as "Makes …". */
  makes?: true
  /** Recipe name stock items are matched by (raw rice counts against the rice recipe line). */
  stockName?: string
}

/** "Cooked broken rice" → "Broken rice (raw)". */
const rawName = (name: string) => {
  const base = name.replace(/^cooked\s+/i, '')
  return `${base.charAt(0).toUpperCase()}${base.slice(1)} (raw)`
}

/**
 * Raw grams of each ingredient for this many meals of a portion, gravy lines first, then the water
 * for the gravy (waterMlPerKg of the raw gravy mix), then rice.
 */
export function ingredientGrams(sizing: Sizing, portion: Pick<Portion, 'style' | 'baseGrams'>, meals: number): IngredientAmount[] {
  const lines = sizing.recipe
    .filter((r) => r.percent > 0 && (!r.onlyStyle || r.onlyStyle === portion.style))
    .map((r) => ({ ingredient: r.ingredient, grams: (portion.baseGrams * r.percent * meals) / 100, part: recipePart(r), unit: 'g' as const }))
  const gravy = lines.filter((l) => l.part === 'GRAVY')
  const rice = lines.filter((l) => l.part === 'RICE')
  const rawGravy = gravy.reduce((n, l) => n + l.grams, 0)
  const water: IngredientAmount[] =
    sizing.waterMlPerKg > 0 && rawGravy > 0
      ? [{ ingredient: 'Water', grams: (rawGravy * sizing.waterMlPerKg) / 1000, part: 'GRAVY', unit: 'ml', water: true, derived: true }]
      : []
  // Rice is in the recipe as cooked weight. With a yield, the cook gets raw rice + the water it soaks up.
  const y = sizing.riceCookedYield
  const riceLines: IngredientAmount[] =
    y > 1
      ? rice.flatMap((r): IngredientAmount[] => [
          { ingredient: rawName(r.ingredient), grams: r.grams / y, part: 'RICE', unit: 'g', stockName: r.ingredient },
          {
            ingredient: 'Water',
            grams: sizing.riceWaterMlPerKg > 0 ? ((r.grams / y) * sizing.riceWaterMlPerKg) / 1000 : r.grams - r.grams / y,
            part: 'RICE', unit: 'ml', water: true, derived: true,
          },
          { ...r, makes: true },
        ])
      : rice
  return [...gravy, ...water, ...riceLines]
}

/** Reads a stored sizing column; null for normal dishes (or anything unreadable). */
export function readSizing(value: unknown): Sizing | null {
  if (!value) return null
  const parsed = sizingSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}

/** What the public menu shows: everything except the recipe percentages. */
export function publicSizing(s: Sizing | null) {
  if (!s) return null
  const { recipe: _recipe, waterMlPerKg: _water, riceCookedYield: _yield, riceWaterMlPerKg: _riceWater, offeredStyles: _offered, offeredTerms: _terms, ...rest } = s
  const offered = offeredStyles(s)
  // Styles that aren't offered now are left out altogether, prices included.
  const sizes = s.sizes
    .map((z) => ({ ...z, options: Object.fromEntries(Object.entries(z.options).filter(([st]) => offered.includes(st as Style))) }))
    .filter((z) => Object.keys(z.options).length > 0)
  return {
    ...rest,
    mealOptions: mealOptions(s),
    sizes,
    styles: STYLES.filter((st) => sizes.some((z) => (z.options as any)[st])).map((st) => ({ id: st, label: STYLE_LABELS[st] })),
    // Only the plans the owner offers now.
    terms: offeredTerms(s).map((t) => ({ id: t, label: TERMS[t].label, days: termDays(s, t), discountPct: termDiscountPct(s, t) })),
  }
}
