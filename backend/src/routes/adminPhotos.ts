import { randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { readFile, rename, unlink } from 'node:fs/promises'
import path from 'node:path'
import type { Request } from 'express'
import { Router } from 'express'
import multer from 'multer'
import { z } from 'zod'
import { runnerOf } from '../communityFood.js'
import { config } from '../config.js'
import { one, query } from '../db.js'
import { isValidDate } from '../dates.js'
import { badRequest, forbidden, noContent, notFound, ok, parse } from '../http.js'
import { checkUploadedImage } from '../imageType.js'

/**
 * Delivery proof (Dipak, 2026-12-16). A runner takes a photo at each stop before ticking Delivered; staff
 * can't tick Delivered without one (the owner can, from the office). Photos show customers' doorsteps, so
 * they are not public: they live outside the public /storage folder's reach (app.ts blocks that folder)
 * and are served only to signed-in admin logins. Each photo is deleted 30 days after it was taken.
 *
 * Packed ticks on the community Packing screen are saved here too, so a runner's phone knows when every
 * bag on the route is packed and the route can start.
 */
export const adminPhotosRouter = Router()

export const PHOTO_DIR_NAME = 'delivery-photos'
export const KEEP_PHOTO_DAYS = 30
const photoDir = () => path.join(config.uploadDir, PHOTO_DIR_NAME)
mkdirSync(photoDir(), { recursive: true })

export type StopKind = 'cf' | 'order' | 'subscription'
const kind = z.enum(['cf', 'order', 'subscription'])
const day = z.string().refine(isValidDate, 'Pick a valid date')
const isOwner = (req: Request) => req.user!.role === 'ADMIN'
const hasArea = (req: Request, a: string) => isOwner(req) || (req.user!.staff_access as string[]).includes(a)

const upload = multer({
  storage: multer.diskStorage({
    destination: photoDir(),
    filename: (_req, _file, cb) => cb(null, `${Date.now()}-${randomBytes(8).toString('hex')}.upload`),
  }),
  // Phones shrink the photo before sending (about 200 KB); a full camera picture still fits if that fails.
  limits: { fileSize: 12 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, /^image\//.test(file.mimetype)),
})

/** A community runner: a staff login with Community delivery but not shop Orders, shop Delivery or Community packing. */
export const isCfRunnerOnly = (req: Request) =>
  req.user!.role === 'STAFF' && !(['orders', 'delivery', 'cf_packing'] as const).some((a) => (req.user!.staff_access as string[]).includes(a))

/**
 * A community runner may only handle the shop orders and plan deliveries put on their own run that day
 * (other staff and the owner are not limited). Loaded when needed, as the route planner imports the delivery run.
 */
export async function checkCfRunnerShopStop(req: Request, k: 'order' | 'subscription', id: string, d: string) {
  if (!isCfRunnerOnly(req)) return
  const { shopStopRunner } = await import('../communityRoutes.js')
  if ((await shopStopRunner(d, k, id)) !== req.user!.id) throw forbidden('This delivery is not on your run.')
}

/** The stop exists, and a runner without the packing sheet may only photograph a stop on their run. */
async function checkStop(req: Request, k: StopKind, ref: string, d: string) {
  if (k === 'cf') {
    const spot = await one('SELECT s.id, r.default_runner_id FROM cf_spots s LEFT JOIN cf_routes r ON r.id = s.route_id WHERE s.id = $1', [ref])
    if (!spot) throw notFound('Drop not found')
    if (!hasArea(req, 'cf_packing')) {
      const row = await one('SELECT runner_id, runner_set FROM cf_deliveries WHERE spot_id = $1 AND date = $2', [ref, d])
      if (runnerOf(row, spot.default_runner_id) !== req.user!.id) throw forbidden('This drop is not on your run.')
    }
  } else if (k === 'order') {
    if (!(await one(`SELECT id FROM orders WHERE id = $1 AND kind = 'FOOD'`, [ref]))) throw notFound('Order not found')
    await checkCfRunnerShopStop(req, k, ref, d)
  } else {
    if (!(await one('SELECT id FROM subscriptions WHERE id = $1', [ref]))) throw notFound('Subscription not found')
    await checkCfRunnerShopStop(req, k, ref, d)
  }
}

// A runner's phone: the photo of this stop (taking it again replaces the old one).
adminPhotosRouter.post('/delivery-photos', upload.single('file'), async (req, res) => {
  const file = req.file
  try {
    const b = parse(z.object({ kind, ref: z.string().trim().min(1).max(100), date: day }), req.body)
    if (!file) throw badRequest('Take a photo first.')
    await checkStop(req, b.kind, b.ref, b.date)
    const ext = await checkUploadedImage(file.path)
    if (!ext) throw badRequest('That file is not a photo. Take the photo again.')
    const id = randomBytes(12).toString('base64url')
    const name = `${id}${ext}`
    await rename(file.path, path.join(photoDir(), name))
    const old = await one<{ file: string }>('SELECT file FROM delivery_photos WHERE day = $1 AND kind = $2 AND ref = $3', [b.date, b.kind, b.ref])
    await query(
      `INSERT INTO delivery_photos (id, day, kind, ref, file, taken_by, taken_name) VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (day, kind, ref) DO UPDATE SET id = EXCLUDED.id, file = EXCLUDED.file, taken_by = EXCLUDED.taken_by,
         taken_name = EXCLUDED.taken_name, taken_at = now()`,
      [id, b.date, b.kind, b.ref, name, req.user!.id, req.user!.name],
    )
    if (old) await unlink(path.join(photoDir(), old.file)).catch(() => {})
    ok(res, { id }, 201)
  } catch (err) {
    if (file) await unlink(file.path).catch(() => {})
    throw err
  }
})

// The photo itself, for signed-in admin logins only (the owner, and delivery and packing staff).
adminPhotosRouter.get('/delivery-photos/:id', async (req, res) => {
  const row = await one<{ file: string }>(`SELECT file FROM delivery_photos WHERE id = $1 AND taken_at > now() - interval '${KEEP_PHOTO_DAYS} days'`, [req.params.id])
  if (!row) throw notFound('Photo not found (photos are kept for 30 days)')
  const bytes = await readFile(path.join(photoDir(), path.basename(row.file))).catch(() => null)
  if (!bytes) throw notFound('Photo not found')
  const ext = path.extname(row.file).slice(1)
  res.setHeader('Content-Type', ext === 'jpg' ? 'image/jpeg' : `image/${ext}`)
  res.setHeader('Cache-Control', 'private, max-age=86400')
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox")
  res.setHeader('X-Robots-Tag', 'noindex')
  res.send(bytes)
})

// Packing screen: this bag is packed (or not). Saved for everyone, so the runner's route opens when all are packed.
adminPhotosRouter.post('/community/packed', async (req, res) => {
  const b = parse(z.object({ date: day, kind, id: z.string().trim().min(1).max(100), packed: z.boolean() }), req.body)
  if (b.packed) {
    await query(
      `INSERT INTO delivery_packed (day, kind, ref, packed_name) VALUES ($1, $2, $3, $4) ON CONFLICT (day, kind, ref) DO NOTHING`,
      [b.date, b.kind, b.id, req.user!.name],
    )
  } else await query('DELETE FROM delivery_packed WHERE day = $1 AND kind = $2 AND ref = $3', [b.date, b.kind, b.id])
  noContent(res)
})

const key = (k: string, ref: string) => `${k}|${ref}`

/** The day's photos by "kind|ref" (order photos by order, whatever the day). */
export async function photosOn(d: string, orderIds: string[] = []) {
  const rows = await query<{ id: string; kind: string; ref: string }>(
    `SELECT id, kind, ref FROM delivery_photos
      WHERE taken_at > now() - interval '${KEEP_PHOTO_DAYS} days' AND (day = $1 OR (kind = 'order' AND ref = ANY($2::text[])))
      ORDER BY taken_at`,
    [d, orderIds],
  )
  return new Map(rows.map((r) => [key(r.kind, r.ref), { id: r.id }]))
}
/** The day's packed bags as a set of "kind|ref". */
export async function packedOn(d: string) {
  const rows = await query<{ kind: string; ref: string }>('SELECT kind, ref FROM delivery_packed WHERE day = $1', [d])
  return new Set(rows.map((r) => key(r.kind, r.ref)))
}

/**
 * Staff must photograph a stop before ticking it Delivered. The owner may tick without one, and so may
 * office staff with the Orders section ticking an order from the Orders page (they aren't at the door).
 */
export async function requirePhoto(req: Request, k: StopKind, ref: string, d: string | null) {
  if (req.user!.role !== 'STAFF') return
  if (k === 'order' && (req.user!.staff_access as string[]).includes('orders')) return
  const row = await one(
    `SELECT 1 FROM delivery_photos WHERE kind = $1 AND ref = $2 AND ($3::date IS NULL OR day = $3::date)`,
    [k, ref, d],
  )
  if (!row) throw badRequest('Take a photo of the delivery first, then tap Delivered.')
}

/** Deletes photos older than 30 days (files and rows), and old packed ticks. */
export async function prunePhotos() {
  const old = await query<{ id: string; file: string }>(`SELECT id, file FROM delivery_photos WHERE taken_at < now() - interval '${KEEP_PHOTO_DAYS} days'`)
  for (const r of old) {
    await unlink(path.join(photoDir(), path.basename(r.file))).catch(() => {})
    await query('DELETE FROM delivery_photos WHERE id = $1', [r.id])
  }
  await query(`DELETE FROM delivery_packed WHERE day < CURRENT_DATE - ${KEEP_PHOTO_DAYS}`)
  return old.length
}

/** Runs the clean-up when the server starts and then every hour. */
export function startPhotoCleanup() {
  const run = () => prunePhotos().catch((e) => console.error('Photo clean-up failed:', e))
  void run()
  const timer = setInterval(run, 60 * 60 * 1000)
  timer.unref()
  return timer
}
