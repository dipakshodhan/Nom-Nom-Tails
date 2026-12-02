/**
 * Prices come from the API in paise and are always whole rupees. Shown in rupees, rounded to the
 * nearest rupee, the same way the server rounds them.
 */
export function toRupees(paise: number) {
  return Math.round(paise / 100)
}

/** The nearest whole rupee, in paise (5326 → 5300). */
export const roundRupee = (paise: number) => Math.round(paise / 100) * 100
