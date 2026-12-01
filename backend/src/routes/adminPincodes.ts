import { Router } from 'express'
import { z } from 'zod'
import { one, query } from '../db.js'
import { badRequest, conflict, noContent, notFound, ok, parse } from '../http.js'
import { PINCODE_RE, serviceablePincode } from '../pincodes.js'

/** Admin management of delivery coverage. Mounted inside adminRouter, so admin sign-in is already required. */
export const adminPincodesRouter = Router()

const localities = z
  .union([z.array(z.string()), z.string()])
  .transform((v) => (Array.isArray(v) ? v : v.split(',')).map((s) => s.trim()).filter(Boolean))
  .pipe(z.array(z.string().max(120)).max(100))

const pincodeSchema = z.object({
  pincode: z.string().trim().regex(PINCODE_RE, 'Enter a valid 6-digit pincode'),
  areaName: z.string().trim().min(1, 'Enter the area name').max(120),
  localities: localities.default([]),
  zone: z.string().trim().min(1, 'Enter the zone').max(80),
  latitude: z.number().min(-90).max(90).nullable().default(null),
  longitude: z.number().min(-180).max(180).nullable().default(null),
  isActive: z.boolean().default(true),
})

const isUniqueViolation = (err: any) => err?.code === '23505'

function checkCoords(p: { latitude: number | null; longitude: number | null }) {
  if ((p.latitude === null) !== (p.longitude === null)) {
    throw badRequest('Enter both latitude and longitude, or leave both empty.', [{ path: 'latitude', message: 'Enter both or neither' }])
  }
}

adminPincodesRouter.get('/', async (req, res) => {
  const where: string[] = []
  const params: unknown[] = []
  const q = String(req.query.q ?? '').trim()
  if (q) {
    params.push(`%${q}%`)
    const n = params.length
    where.push(`(pincode ILIKE $${n} OR area_name ILIKE $${n} OR array_to_string(localities, ', ') ILIKE $${n})`)
  }
  const zone = String(req.query.zone ?? '').trim()
  if (zone) {
    params.push(zone)
    where.push(`zone = $${params.length}`)
  }
  if (req.query.status === 'active') where.push('is_active')
  if (req.query.status === 'inactive') where.push('NOT is_active')
  const rows = await query(
    `SELECT * FROM serviceable_pincodes ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY zone, pincode`,
    params,
  )
  ok(res, rows.map(serviceablePincode))
})

adminPincodesRouter.post('/', async (req, res) => {
  const p = parse(pincodeSchema, req.body)
  checkCoords(p)
  try {
    const row = await one(
      `INSERT INTO serviceable_pincodes (pincode, area_name, localities, zone, latitude, longitude, is_active)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [p.pincode, p.areaName, p.localities, p.zone, p.latitude, p.longitude, p.isActive],
    )
    ok(res, serviceablePincode(row), 201)
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict(`${p.pincode} is already in the list.`, [{ path: 'pincode', message: 'Already added' }])
    throw err
  }
})

adminPincodesRouter.patch('/:id', async (req, res) => {
  const current = await one('SELECT * FROM serviceable_pincodes WHERE id = $1', [req.params.id])
  if (!current) throw notFound('Pincode not found')
  const merged = parse(pincodeSchema, { ...serviceablePincode(current), ...(req.body ?? {}) })
  checkCoords(merged)
  try {
    const row = await one(
      `UPDATE serviceable_pincodes
          SET pincode=$2, area_name=$3, localities=$4, zone=$5, latitude=$6, longitude=$7, is_active=$8, updated_at=now()
        WHERE id=$1 RETURNING *`,
      [current.id, merged.pincode, merged.areaName, merged.localities, merged.zone, merged.latitude, merged.longitude, merged.isActive],
    )
    ok(res, serviceablePincode(row))
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict(`${merged.pincode} is already in the list.`, [{ path: 'pincode', message: 'Already added' }])
    throw err
  }
})

adminPincodesRouter.delete('/:id', async (req, res) => {
  const row = await one('DELETE FROM serviceable_pincodes WHERE id = $1 RETURNING id', [req.params.id])
  if (!row) throw notFound('Pincode not found')
  noContent(res)
})
