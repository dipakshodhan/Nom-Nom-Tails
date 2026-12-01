import { Router } from 'express'
import { query } from '../db.js'
import { badRequest, ok } from '../http.js'
import { findActivePincode, PINCODE_RE } from '../pincodes.js'

/** Public delivery-coverage endpoints used by the pincode checker and the coverage map. */
export const serviceabilityRouter = Router()

serviceabilityRouter.get('/serviceable-areas', async (_req, res) => {
  const rows = await query('SELECT * FROM serviceable_pincodes WHERE is_active ORDER BY zone, pincode')
  ok(
    res,
    rows.map((r) => ({
      pincode: r.pincode,
      areaName: r.area_name,
      localities: r.localities ?? [],
      zone: r.zone,
      latitude: r.latitude,
      longitude: r.longitude,
    })),
  )
})

serviceabilityRouter.get('/check-pincode', async (req, res) => {
  const pincode = String(req.query.pincode ?? '').trim()
  if (!PINCODE_RE.test(pincode)) {
    throw badRequest('Enter a valid 6-digit pincode.', [{ path: 'pincode', message: 'Enter a valid 6-digit pincode' }])
  }
  const row = await findActivePincode(pincode)
  ok(
    res,
    row
      ? { pincode, serviceable: true, area_name: row.area_name, localities: row.localities ?? [], zone: row.zone }
      : { pincode, serviceable: false },
  )
})
