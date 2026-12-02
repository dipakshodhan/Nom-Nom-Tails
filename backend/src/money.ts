import { z } from 'zod'

/**
 * Prices are always whole rupees. Amounts are kept in paise (so old orders and GST splits still
 * work), but every price the owner enters and every total a customer pays is rounded to the nearest
 * rupee, the same way on the website and here, so what the customer sees is what the order charges.
 */
export const roundRupee = (paise: number) => Math.round(paise / 100) * 100

/** A price in paise, rounded to the nearest rupee when saved (₹53.26 is stored as ₹53). */
export const rupeePrice = (max = 10_000_000) => z.number().min(0).max(max).transform(roundRupee)
