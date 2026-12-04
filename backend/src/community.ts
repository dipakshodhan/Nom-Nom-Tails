import { one, type Queryable } from './db.js'
import { roundRupee } from './money.js'

/** "Feed a community dog" add-on at checkout: price per meal in paise, and whether it is offered. */
export interface CommunityMealSettings {
  enabled: boolean
  price: number
  /** Streetie meals to serve each month, for the Kindness page ring. */
  monthlyGoal: number
}

const DEFAULTS: CommunityMealSettings = { enabled: true, price: 1500, monthlyGoal: 5000 }

/** Most community meals one order can carry (a typo guard, not a limit on kindness). */
export const MAX_COMMUNITY_MEALS = 500

export async function communityMealSettings(db?: Queryable): Promise<CommunityMealSettings> {
  const row = await one("SELECT value FROM settings WHERE key = 'community_meal'", [], db)
  const s = { ...DEFAULTS, ...(row?.value ?? {}) }
  return { ...s, price: roundRupee(s.price) }
}
