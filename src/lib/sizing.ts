import type { DishSize, PlanTerm, PortionChoice, PortionStyle, Sizing } from '../types'
import { roundRupee, toRupees } from './money'

/** Helpers for dishes priced by the dog's weight. The server does the same sums when it takes the order. */

/** The smallest size that covers this weight, or null when the dog is heavier than every size. */
export function sizeForWeight(sizing: Sizing, weightKg: number): DishSize | null {
  return [...sizing.sizes].sort((a, b) => a.maxWeightKg - b.maxWeightKg).find((s) => weightKg <= s.maxWeightKg) ?? null
}

/** The size below this one (for "From x kg"), so a band reads "10 to 15 kg". */
export function minWeight(sizing: Sizing, size: DishSize) {
  const lower = sizing.sizes.filter((s) => s.maxWeightKg < size.maxWeightKg).map((s) => s.maxWeightKg)
  return lower.length ? Math.max(...lower) : 0
}

/** One day's food; extraPerMeal is the add-ons' price per meal. */
export function dayPrice(sizing: Sizing, size: DishSize, style: PortionStyle, extraPerMeal = 0) {
  const o = size.options[style]
  return o ? (o.mealPrice + extraPerMeal) * sizing.mealsPerDay : null
}

/** Weekly, monthly or quarterly price: discount on the food only (rounded to the rupee), delivery every day. */
export function termPrice(sizing: Sizing, size: DishSize, style: PortionStyle, term: PlanTerm, extraPerMeal = 0) {
  const t = sizing.terms.find((x) => x.id === term)
  const day = dayPrice(sizing, size, style, extraPerMeal)
  if (!t || day == null) return null
  const food = day * t.days
  const discount = roundRupee((food * t.discountPct) / 100)
  const delivery = sizing.deliveryFeePerDay * t.days
  return { days: t.days, food, discount, discountPct: t.discountPct, delivery, total: roundRupee(food - discount + delivery) }
}

export const grams = (g: number) => `${Math.round(g)} g`

/** Whole rupees with Indian grouping: 572600 → "5,726". Prices are always rounded to the rupee. */
export function rupees(paise: number) {
  return toRupees(paise).toLocaleString('en-IN', { maximumFractionDigits: 0 })
}

export function sameChoice(a: PortionChoice | undefined, b: PortionChoice | undefined) {
  return !!a && !!b && a.sizeId === b.sizeId && a.style === b.style
}
