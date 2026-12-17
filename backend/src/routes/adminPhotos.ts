import { randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { readFile, rename, unlink } from 'node:fs/promises'
import path from 'node:path'
import type { Request, Response } from 'express'
import { Router } from 'express'
import multer from 'multer'
import { z } from 'zod'
import { loadSchedule, runnerOf } from '../communityFood.js'
import { config } from '../config.js'
import { one, query } from '../db.js'
import { isValidDate, todayIST } from '../dates.js'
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

/** The stop is already ticked Delivered for that day. */
async function isDelivered(k: StopKind, ref: string, d: string) {
  const row =
    k === 'cf'
      ? await one('SELECT 1 FROM cf_deliveries WHERE spot_id = $1 AND date = $2 AND delivered_at IS NOT NULL', [ref, d])
      : k === 'order'
        ? await one(`SELECT 1 FROM orders WHERE id = $1 AND status = 'DELIVERED'`, [ref])
        : await one(`SELECT 1 FROM subscription_deliveries WHERE subscription_id = $1 AND delivery_date = $2 AND status = 'DELIVERED'`, [ref, d])
  return !!row
}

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
    if (req.user!.role !== 'ADMIN') {
      // Staff photograph a stop on its day, not ahead (the photo would show as taken on a later day's list).
      if (b.date > todayIST()) throw badRequest('Take the photo on the delivery day, at the stop.')
      // Once Delivered, the customer already has the photo link: a new photo would break that link.
      if (await isDelivered(b.kind, b.ref, b.date)) throw badRequest('This stop is already marked Delivered, so its photo stays as sent.')
    }
    const ext = await checkUploadedImage(file.path)
    if (!ext) throw badRequest('That file is not a photo. Take the photo again.')
    const id = randomBytes(12).toString('base64url')
    const name = `${id}${ext}`
    await rename(file.path, path.join(photoDir(), name))
    const old = await one<{ file: string }>('SELECT file FROM delivery_photos WHERE day = $1 AND kind = $2 AND ref = $3', [b.date, b.kind, b.ref])
    // A new photo gets a new customer link and must be sent again.
    const token = randomBytes(18).toString('base64url')
    await query(
      `INSERT INTO delivery_photos (id, day, kind, ref, file, taken_by, taken_name, token) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (day, kind, ref) DO UPDATE SET id = EXCLUDED.id, file = EXCLUDED.file, taken_by = EXCLUDED.taken_by,
         taken_name = EXCLUDED.taken_name, taken_at = now(), token = EXCLUDED.token, sent_at = NULL`,
      [id, b.date, b.kind, b.ref, name, req.user!.id, req.user!.name, token],
    )
    if (old) await unlink(path.join(photoDir(), old.file)).catch(() => {})
    ok(res, { id }, 201)
  } catch (err) {
    if (file) await unlink(file.path).catch(() => {})
    throw err
  }
})

async function sendPhoto(res: Response, row: { file: string } | null | undefined) {
  if (!row) throw notFound('Photo not found (photos are kept for 30 days)')
  const bytes = await readFile(path.join(photoDir(), path.basename(row.file))).catch(() => null)
  if (!bytes) throw notFound('Photo not found')
  const ext = path.extname(row.file).slice(1)
  res.setHeader('Content-Type', ext === 'jpg' ? 'image/jpeg' : `image/${ext}`)
  res.setHeader('Cache-Control', 'private, max-age=86400')
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox")
  res.setHeader('X-Robots-Tag', 'noindex')
  res.send(bytes)
}

// The photo itself, for signed-in admin logins only (the owner, and delivery and packing staff).
adminPhotosRouter.get('/delivery-photos/:id', async (req, res) => {
  await sendPhoto(res, await one<{ file: string }>(`SELECT file FROM delivery_photos WHERE id = $1 AND taken_at > now() - interval '${KEEP_PHOTO_DAYS} days'`, [req.params.id]))
})

// The runner tapped "Send photo on WhatsApp" (WhatsApp opened with the message ready); Delivered opens next.
adminPhotosRouter.post('/delivery-photos/:id/sent', async (req, res) => {
  const row = await one<{ taken_by: string | null }>('SELECT taken_by FROM delivery_photos WHERE id = $1', [req.params.id])
  if (!row) throw notFound('Photo not found')
  // Staff mark only their own photos as sent (the one who took it is the one at the door with the phone).
  if (req.user!.role !== 'ADMIN' && row.taken_by !== req.user!.id) throw forbidden('This photo is not from your run.')
  await query('UPDATE delivery_photos SET sent_at = COALESCE(sent_at, now()) WHERE id = $1', [req.params.id])
  noContent(res)
})

/**
 * The customer's link in the WhatsApp message (/api/p/<token>): opens without signing in, but only with
 * the long random token, and only until the photo is deleted after 30 days.
 */
export const publicPhotoRouter = Router()
publicPhotoRouter.get('/:token', async (req, res) => {
  const token = String(req.params.token)
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(token)) throw notFound('Photo not found')
  await sendPhoto(res, await one<{ file: string }>(`SELECT file FROM delivery_photos WHERE token = $1 AND taken_at > now() - interval '${KEEP_PHOTO_DAYS} days'`, [token]))
})

// Packing screen: this bag is packed (or not). Saved for everyone, so the runner's route opens when all are packed.
adminPhotosRouter.post('/community/packed', async (req, res) => {
  const b = parse(z.object({ date: day, kind, id: z.string().trim().min(1).max(100), packed: z.boolean(), kg: z.number().min(0).max(5000).optional() }), req.body)
  if (b.packed) {
    // The kg packed is kept, so a later change to the customer's kg asks for the bag to be packed again.
    await query(
      `INSERT INTO delivery_packed (day, kind, ref, packed_name, packed_kg) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (day, kind, ref) DO UPDATE SET packed_name = EXCLUDED.packed_name, packed_kg = EXCLUDED.packed_kg, packed_at = now()`,
      [b.date, b.kind, b.id, req.user!.name, b.kg ?? null],
    )
  } else await query('DELETE FROM delivery_packed WHERE day = $1 AND kind = $2 AND ref = $3', [b.date, b.kind, b.id])
  noContent(res)
})

const key = (k: string, ref: string) => `${k}|${ref}`

/** The day's photos by "kind|ref" (order photos by order, whatever the day). */
export async function photosOn(d: string, orderIds: string[] = []) {
  const rows = await query<{ id: string; kind: string; ref: string; token: string | null; taken_at: Date; sent_at: Date | null }>(
    `SELECT id, kind, ref, token, taken_at, sent_at FROM delivery_photos
      WHERE taken_at > now() - interval '${KEEP_PHOTO_DAYS} days' AND (day = $1 OR (kind = 'order' AND ref = ANY($2::text[])))
      ORDER BY taken_at`,
    [d, orderIds],
  )
  return new Map(rows.map((r) => [key(r.kind, r.ref), { id: r.id, token: r.token, at: r.taken_at, sentAt: r.sent_at }]))
}
/**
 * The day's packed bags by "kind|ref". check(k, kg) says whether a bag counts as packed: a community bag
 * packed at a different kg than it has now must be packed again (repack holds the kg it was packed at).
 */
export async function packedOn(d: string) {
  const rows = await query<{ kind: string; ref: string; packed_kg: string | null }>('SELECT kind, ref, packed_kg FROM delivery_packed WHERE day = $1', [d])
  const marks = new Map(rows.map((r) => [key(r.kind, r.ref), r.packed_kg == null ? null : Number(r.packed_kg)]))
  return (k: string, kg?: number) => {
    if (!marks.has(k)) return { packed: false, repack: null }
    const at = marks.get(k)
    if (at != null && kg != null && Math.abs(at - kg) > 0.001) return { packed: false, repack: { kg: at } }
    return { packed: true, repack: null }
  }
}

/**
 * Staff must photograph a stop before ticking it Delivered. The owner may tick without one, and so may
 * office staff with the Orders section ticking an order from the Orders page (they aren't at the door).
 */
export async function requirePhoto(req: Request, k: StopKind, ref: string, d: string | null) {
  if (req.user!.role === 'ADMIN') return
  if (k === 'order' && (req.user!.staff_access as string[]).includes('orders')) return
  const row = await one<{ sent_at: Date | null }>(
    `SELECT sent_at FROM delivery_photos WHERE kind = $1 AND ref = $2 AND ($3::date IS NULL OR day = $3::date) ORDER BY taken_at DESC LIMIT 1`,
    [k, ref, d],
  )
  if (!row) throw badRequest('Take a photo of the delivery first, then tap Delivered.')
  // When the customer has a phone number, the photo must also go to them on WhatsApp first.
  if (!row.sent_at && (await customerPhone(k, ref)).replace(/\D/g, '').length >= 10) {
    throw badRequest('Send the photo to the customer on WhatsApp first, then tap Delivered.')
  }
}

/** The number the staff screen sends the WhatsApp message to ('' when there is none). */
async function customerPhone(k: StopKind, ref: string) {
  const row =
    k === 'cf'
      ? await one(`SELECT COALESCE(NULLIF(s.phone, ''), a.phone) AS phone FROM cf_spots s JOIN cf_accounts a ON a.id = s.account_id WHERE s.id = $1`, [ref])
      : k === 'order'
        ? await one(`SELECT COALESCE(NULLIF(u.phone, ''), o.address->>'phone') AS phone FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = $1`, [ref])
        : await one(`SELECT u.phone FROM subscriptions s JOIN users u ON u.id = s.user_id WHERE s.id = $1`, [ref])
  return String(row?.phone ?? '')
}

/** Staff can't tick a community drop delivered until its bag is packed at today's kg. */
export async function requirePacked(req: Request, spotId: string, d: string) {
  if (req.user!.role === 'ADMIN') return
  const [packed, schedule] = await Promise.all([packedOn(d), loadSchedule(d, d)])
  if (!packed(`cf|${spotId}`, schedule.kg(spotId, d)).packed) throw badRequest('This bag is not packed yet (or its kg changed). Ask the packers to pack it first.')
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
