import { Router } from 'express'
import { z } from 'zod'
import { one, query, type Queryable } from '../db.js'
import { todayIST } from '../dates.js'
import { noContent, ok, parse } from '../http.js'

/**
 * Runner live location (Dipak, 2026-12-15). A delivery runner taps "Share my location" once; while the
 * admin app is open on their phone it sends where they are, and each drop they tick is noted with the time.
 * Only the owner sees the map (GET /runners is not in the staff allowlist). The browser can only send while
 * the app is open, so the owner sees the last known spot and how old it is. Points are kept for 7 days.
 */
export const adminRunnersRouter = Router()

/** A point is saved at most this often per runner (the phone sends about once a minute). */
const MIN_GAP_SECONDS = 20
const KEEP_DAYS = 7

const point = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracy: z.number().min(0).max(100000).optional(),
})

// A runner's phone: here I am.
adminRunnersRouter.post('/location', async (req, res) => {
  const p = parse(point, req.body)
  const id = req.user!.id
  const accuracy = p.accuracy === undefined ? null : Math.round(p.accuracy)
  const before = await one<{ at: Date | null }>('SELECT at FROM staff_live WHERE user_id = $1', [id])
  await query(
    `INSERT INTO staff_live (user_id, sharing, lat, lng, accuracy_m, at, changed_at) VALUES ($1, TRUE, $2, $3, $4, now(), now())
     ON CONFLICT (user_id) DO UPDATE SET sharing = TRUE, lat = $2, lng = $3, accuracy_m = $4, at = now(),
       changed_at = CASE WHEN staff_live.sharing THEN staff_live.changed_at ELSE now() END`,
    [id, p.lat, p.lng, accuracy],
  )
  // The trail on the owner's map: one point per MIN_GAP_SECONDS is plenty.
  if (!before?.at || Date.now() - new Date(before.at).getTime() >= MIN_GAP_SECONDS * 1000) {
    await query('INSERT INTO staff_track (user_id, lat, lng) VALUES ($1, $2, $3)', [id, p.lat, p.lng])
    await query(`DELETE FROM staff_track WHERE at < now() - interval '${KEEP_DAYS} days'`)
  }
  noContent(res)
})

// A runner's phone: stop sharing. The last spot stays, marked as stopped.
adminRunnersRouter.post('/location/stop', async (req, res) => {
  await query(
    `INSERT INTO staff_live (user_id, sharing) VALUES ($1, FALSE)
     ON CONFLICT (user_id) DO UPDATE SET sharing = FALSE, changed_at = now()`,
    [req.user!.id],
  )
  noContent(res)
})

/**
 * Notes a drop a runner ticked as delivered, with where they were if their phone sent a spot in the last
 * 10 minutes. Only staff logins: the owner ticking from the office is not a runner on the road.
 */
export async function noteDrop(user: { id: string; role: string }, name: string, db?: Queryable) {
  if (user.role !== 'STAFF') return
  await query(
    `INSERT INTO staff_track (user_id, lat, lng, drop_name)
     SELECT $1, l.lat, l.lng, $2 FROM (SELECT 1) x
       LEFT JOIN staff_live l ON l.user_id = $1 AND l.at > now() - interval '10 minutes'`,
    [user.id, name.slice(0, 200)],
    db,
  )
}

/** "2026-12-15" -> where clause for that IST day on staff_track.at. */
const IST_DAY = `(t.at AT TIME ZONE 'Asia/Kolkata')::date = $1::date`

// Owner: every runner, where they are, and today's drops and trail.
adminRunnersRouter.get('/runners', async (req, res) => {
  const date = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : todayIST()
  const people = await query(
    `SELECT u.id, u.name, u.phone, l.sharing, l.lat, l.lng, l.accuracy_m, l.at, l.changed_at
       FROM users u LEFT JOIN staff_live l ON l.user_id = u.id
      WHERE u.is_active AND (
            (u.role = 'STAFF' AND u.staff_access && ARRAY['delivery', 'cf_delivery']::text[])
         OR l.user_id IS NOT NULL)
      ORDER BY (l.at IS NULL), l.at DESC, lower(u.name)`,
  )
  const track = await query(
    `SELECT t.user_id, t.at, t.lat, t.lng, t.drop_name FROM staff_track t WHERE ${IST_DAY} ORDER BY t.at`,
    [date],
  )
  const now = Date.now()
  ok(res, {
    date,
    runners: people.map((u) => {
      const mine = track.filter((t) => t.user_id === u.id)
      const drops = mine.filter((t) => t.drop_name)
      return {
        id: u.id,
        name: u.name,
        phone: u.phone,
        sharing: !!u.sharing,
        position: u.lat == null ? null : { lat: u.lat, lng: u.lng, accuracy: u.accuracy_m, at: u.at, minutesAgo: Math.max(0, Math.floor((now - new Date(u.at).getTime()) / 60000)) },
        sharingSince: u.sharing ? u.changed_at : null,
        trail: mine.filter((t) => !t.drop_name && t.lat != null).map((t) => [t.lat, t.lng]),
        drops: drops.map((t) => ({ name: t.drop_name, at: t.at, lat: t.lat, lng: t.lng })),
      }
    }),
  })
})
