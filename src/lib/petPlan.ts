import type { Activity, Allergen, DishSize, MealPlan, Pet, PetInput, PortionStyle, Product } from '../types'
import { dayPrice, deliveryPerDay, sizeForWeight } from './sizing'

export const ALLERGEN_LABELS: Record<Allergen, string> = {
  chicken: 'Chicken',
  mutton: 'Mutton',
  fish: 'Fish',
  egg: 'Egg',
  dairy: 'Dairy',
  wheat: 'Wheat',
  rice: 'Rice',
  soy: 'Soy',
}

export const ACTIVITY_LABELS: Record<Activity, { label: string; hint: string }> = {
  LOW: { label: 'Relaxed', hint: 'Short walks, lots of naps' },
  NORMAL: { label: 'Playful', hint: 'Daily walks and play' },
  HIGH: { label: 'Very active', hint: 'Runs, hikes, long play sessions' },
}

// Used for the portion when a plan's dishes don't list calories yet: typical for fresh-cooked dog food.
export const DEFAULT_KCAL_PER_100G = 130

// Dish names often say what is in them ("Classic Chicken Bowl"), so we also look there, in case the
// kitchen hasn't ticked the allergens on the admin page yet.
const NAME_HINTS: Record<Allergen, RegExp> = {
  chicken: /chicken/i,
  mutton: /mutton|lamb|goat/i,
  fish: /fish|salmon|tuna|sardine|mackerel/i,
  egg: /\beggs?\b/i,
  dairy: /milk|curd|paneer|cheese|dairy|yogh?urt/i,
  wheat: /wheat|atta|roti/i,
  rice: /\brice\b/i,
  soy: /\bsoy/i,
}

export function formatAge(months: number) {
  if (months < 12) return `${months} month${months === 1 ? '' : 's'}`
  const years = Math.floor(months / 12)
  const rest = months % 12
  return `${years} yr${years === 1 ? '' : 's'}${rest ? ` ${rest} mo` : ''}`
}

/** Life stage the feeding guide uses. */
export function lifeStage(ageMonths: number) {
  if (ageMonths < 12) return 'puppy' as const
  if (ageMonths >= 84) return 'senior' as const
  return 'adult' as const
}

/**
 * Daily calories from the standard vet formula: resting energy (70 × kg^0.75) times a factor for
 * life stage, neutering and activity. A starting point only; we say so in the app.
 */
export function dailyCalories(pet: Pick<PetInput, 'ageMonths' | 'weightKg' | 'activity' | 'isNeutered'>) {
  const rer = 70 * Math.pow(pet.weightKg, 0.75)
  let factor: number
  if (pet.ageMonths < 4) factor = 3
  else if (pet.ageMonths < 12) factor = 2
  else {
    factor = lifeStage(pet.ageMonths) === 'senior' ? 1.4 : pet.isNeutered ? 1.6 : 1.8
    if (pet.activity === 'LOW') factor -= 0.2
    if (pet.activity === 'HIGH') factor += 0.4
  }
  return Math.round((rer * factor) / 10) * 10
}

export function mealsPerDay(ageMonths: number) {
  return ageMonths < 6 ? 3 : 2
}

/** Allergens in a list of dishes, from the ticked allergens and from the dish names. */
function allergensIn(dishes: { name: string; description?: string; allergens?: Allergen[] }[]): Set<Allergen> {
  const found = new Set<Allergen>()
  for (const d of dishes) {
    for (const a of d.allergens ?? []) found.add(a)
    const text = `${d.name} ${d.description ?? ''}`
    for (const [a, re] of Object.entries(NAME_HINTS) as [Allergen, RegExp][]) if (re.test(text)) found.add(a)
  }
  return found
}

/** Allergens a plan's dishes contain, from the ticked allergens and from the dish names. */
export function planAllergens(plan: MealPlan): Set<Allergen> {
  return allergensIn(plan.dishes)
}

/** A dish sized by the dog's weight (EasyBase), in the size that fits this dog. */
export interface DishPick {
  product: Product
  size: DishSize
  style: PortionStyle
  meals: number
  gramsPerMeal: number
  /** One day's food plus delivery, paise (the price customers see). */
  perDay: number
}

/** The size, style and price of a sized dish for this weight, or null when the dog is heavier than every size. */
export function pickDishSize(product: Product, weightKg: number): DishPick | null {
  const s = product.sizing
  if (!s) return null
  const size = sizeForWeight(s, weightKg)
  if (!size) return null
  const style = s.styles.map((x) => x.id).find((id) => size.options[id]) ?? (Object.keys(size.options)[0] as PortionStyle | undefined)
  const option = style ? size.options[style] : undefined
  if (!style || !option) return null
  const meals = s.mealsPerDay
  return { product, size, style, meals, gramsPerMeal: Math.round(option.grams), perDay: (dayPrice(s, size, style, 0, meals) ?? 0) + deliveryPerDay(s) }
}

export interface Recommendation {
  kcal: number
  grams: number
  meals: number
  /** True when the portion uses DEFAULT_KCAL_PER_100G because the dishes don't list calories. */
  estimatedDensity: boolean
  /** Our pick: a dish sized by weight (the main way to buy), else a meal plan. */
  dish: DishPick | null
  plan: MealPlan | null
  /** Dishes and plans that contain something the pet is allergic to, with what. */
  avoid: { id: string; name: string; allergens: Allergen[] }[]
  /** Why nothing fits: the dog is heavier than every size, or every dish has an allergen. */
  noFit: 'allergy' | 'size' | null
  /** The heaviest dog our sized dishes are made for (kg), for the "too big" message. */
  biggestKg: number | null
}

export function recommend(
  pet: PetInput | Pet,
  plans: MealPlan[],
  density?: (plan: MealPlan) => number | null,
  sizedDishes: Product[] = [],
): Recommendation {
  const allergies = new Set(pet.allergies)
  const conflictsOf = (found: Set<Allergen>) => [...found].filter((a) => allergies.has(a))
  const scored = plans.map((plan) => ({ plan, conflicts: conflictsOf(planAllergens(plan)) }))
  const safe = scored.filter((s) => s.conflicts.length === 0).map((s) => s.plan)
  // A pet's plan, not a community-dog plan, when there's a choice.
  const isCommunity = (p: MealPlan) => /community|streetie/i.test(`${p.name} ${p.dishes.map((d) => d.name).join(' ')}`)

  // Dishes sized by the dog's weight come first: they are what customers buy (the meal plan list can be empty).
  // Sized dishes are always pet food, even when ticked "Feeds community dogs" (that only counts towards the meter).
  const dishes = sizedDishes.filter((p) => p.isActive && p.sizing)
  const dishScored = dishes.map((product) => ({ product, conflicts: conflictsOf(allergensIn([product])) }))
  const fits = dishScored.filter((d) => d.conflicts.length === 0).map((d) => pickDishSize(d.product, pet.weightKg))
  const dish = fits.find((d) => d != null) ?? null
  const plan = dish ? null : (safe.find((p) => !isCommunity(p)) ?? safe[0] ?? null)

  const kcal = dailyCalories(pet)
  const kcalPer100g = (plan && density?.(plan)) || DEFAULT_KCAL_PER_100G
  const avoid = [
    ...dishScored.filter((d) => d.conflicts.length > 0).map((d) => ({ id: d.product.id, name: d.product.name, allergens: d.conflicts })),
    ...scored.filter((s) => s.conflicts.length > 0).map((s) => ({ id: s.plan.id, name: s.plan.name, allergens: s.conflicts })),
  ]
  const tooBig = dishScored.some((d) => d.conflicts.length === 0) && !dish
  return {
    kcal,
    grams: dish ? dish.gramsPerMeal * dish.meals : Math.round((kcal / kcalPer100g) * 10) * 10,
    meals: dish ? dish.meals : mealsPerDay(pet.ageMonths),
    estimatedDensity: !dish && !(plan && density?.(plan)),
    dish,
    plan,
    avoid,
    noFit: dish || plan ? null : tooBig ? 'size' : avoid.length ? 'allergy' : null,
    biggestKg: dishes.length ? Math.max(...dishes.flatMap((p) => p.sizing!.sizes.map((x) => x.maxWeightKg))) : null,
  }
}
