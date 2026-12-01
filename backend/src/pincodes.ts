import { one, type Queryable } from './db.js'
import { HttpError } from './http.js'

/** Indian PIN codes are 6 digits and never start with 0. */
export const PINCODE_RE = /^[1-9]\d{5}$/

export const OUT_OF_DELIVERY_ZONE = 'OUT_OF_DELIVERY_ZONE'

export function serviceablePincode(r: any) {
  return {
    id: r.id,
    pincode: r.pincode,
    areaName: r.area_name,
    localities: r.localities ?? [],
    zone: r.zone,
    latitude: r.latitude,
    longitude: r.longitude,
    isActive: r.is_active,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** The active coverage row for a pincode, or undefined when we don't deliver there. */
export async function findActivePincode(pincode: string | null | undefined, db?: Queryable) {
  const pin = String(pincode ?? '').trim()
  if (!PINCODE_RE.test(pin)) return undefined
  return one('SELECT * FROM serviceable_pincodes WHERE pincode = $1 AND is_active', [pin], db)
}

/** Throws 400 OUT_OF_DELIVERY_ZONE unless the pincode is active in serviceable_pincodes. */
export async function assertDeliverable(pincode: string | null | undefined, db?: Queryable) {
  const row = await findActivePincode(pincode, db)
  if (row) return row
  const pin = String(pincode ?? '').trim()
  const message = PINCODE_RE.test(pin)
    ? `Sorry, we don't deliver to ${pin} yet. Please choose an address in our delivery area.`
    : 'This address needs a valid 6-digit pincode before we can deliver.'
  throw new HttpError(400, message, [{ path: 'addressId', message: 'Pincode is outside our delivery area' }], OUT_OF_DELIVERY_ZONE)
}
