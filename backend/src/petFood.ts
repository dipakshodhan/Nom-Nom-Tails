import { z } from 'zod'

/** Allergens a dish can contain and a pet can be allergic to. The app shows the same list. */
export const ALLERGENS = ['chicken', 'mutton', 'fish', 'egg', 'dairy', 'wheat', 'rice', 'soy'] as const
export const allergenList = z.array(z.enum(ALLERGENS)).max(ALLERGENS.length).transform((a) => [...new Set(a)])

const pct = z.number().min(0).max(100)
export const nutritionSchema = z
  .object({
    kcalPer100g: z.number().min(0).max(1000).optional(),
    proteinPct: pct.optional(),
    fatPct: pct.optional(),
    fibrePct: pct.optional(),
    moisturePct: pct.optional(),
  })
  .strict()
  .nullable()
