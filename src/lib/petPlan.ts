import type { Activity, Allergen, MealPlan, Pet, PetInput } from '../types'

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

/** Allergens a plan's dishes contain, from the ticked allergens and from the dish names. */
export function planAllergens(plan: MealPlan): Set<Allergen> {
  const found = new Set<Allergen>()
  for (const d of plan.dishes) {
    for (const a of d.allergens ?? []) found.add(a)
    const text = `${d.name} ${d.description ?? ''}`
    for (const [a, re] of Object.entries(NAME_HINTS) as [Allergen, RegExp][]) if (re.test(text)) found.add(a)
  }
  return found
}

export interface Recommendation {
  kcal: number
  grams: number
  meals: number
  /** True when the portion uses DEFAULT_KCAL_PER_100G because the dishes don't list calories. */
  estimatedDensity: boolean
  plan: MealPlan | null
  /** Plans that contain something the pet is allergic to, with what. */
  avoid: { plan: MealPlan; allergens: Allergen[] }[]
}

export function recommend(pet: PetInput | Pet, plans: MealPlan[], density?: (plan: MealPlan) => number | null): Recommendation {
  const allergies = new Set(pet.allergies)
  const scored = plans.map((plan) => {
    const conflicts = [...planAllergens(plan)].filter((a) => allergies.has(a))
    return { plan, conflicts }
  })
  const safe = scored.filter((s) => s.conflicts.length === 0).map((s) => s.plan)
  // A pet's plan, not a community-dog plan, when there's a choice.
  const isCommunity = (p: MealPlan) => /community|streetie/i.test(`${p.name} ${p.dishes.map((d) => d.name).join(' ')}`)
  const plan = safe.find((p) => !isCommunity(p)) ?? safe[0] ?? null

  const kcal = dailyCalories(pet)
  const kcalPer100g = (plan && density?.(plan)) || DEFAULT_KCAL_PER_100G
  return {
    kcal,
    grams: Math.round((kcal / kcalPer100g) * 10) * 10,
    meals: mealsPerDay(pet.ageMonths),
    estimatedDensity: !(plan && density?.(plan)),
    plan,
    avoid: scored.filter((s) => s.conflicts.length > 0).map((s) => ({ plan: s.plan, allergens: s.conflicts })),
  }
}
