import type { NextFunction, Request, Response } from 'express'
import { query } from './db.js'
import { todayIST } from './dates.js'

/**
 * Automatic attendance (Dipak, 2026-12-17): every admin login's work is noted per India day in staff_work,
 * so a payroll person linked to that login gets the day counted as worked without anyone marking it.
 * "seen" (opened the app) is noted too, but it is not work: a day with only "seen" is left for the owner to check.
 */
export const WORK_KINDS = ['cook', 'kitchen', 'pack', 'deliver', 'photo', 'orders', 'office'] as const
export type WorkKind = (typeof WORK_KINDS)[number]

/** Adds n to today's count of this kind of work for a login (first and last time kept). */
export async function logWork(userId: string, kind: WorkKind | 'seen', n = 1, day = todayIST()) {
  await query(
    `INSERT INTO staff_work (user_id, day, kind, n) VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id, day, kind) DO UPDATE SET n = staff_work.n + EXCLUDED.n, last_at = now()`,
    [userId, day, kind, n],
  )
}

/** Which kind of work an admin call is, from its method and path (relative to /api/admin). null = not work. */
export function workKindOf(method: string, path: string, body: any): WorkKind | null {
  const p = path.replace(/\/+$/, '')
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return null
  // Not work on their own: the bell, live location, and the explicit /work call (it logs itself).
  if (/^\/(notifications|location|work)(\/|$)/.test(p)) return null
  if (p === '/community/production/lock') return 'cook'
  if (p === '/community/packed') return 'pack'
  if (/^\/community\/deliveries\/[^/]+\/[^/]+$/.test(p)) return body?.delivered === true ? 'deliver' : 'office'
  if (p === '/delivery-photos' || /^\/delivery-photos\/[^/]+\/sent$/.test(p)) return 'photo'
  if (/^\/subscription-deliveries\//.test(p)) return 'deliver'
  if (method === 'PATCH' && /^\/orders\/[^/]+$/.test(p)) return ['IN_DELIVERY', 'DELIVERED'].includes(body?.status) ? 'deliver' : 'orders'
  if (method === 'PATCH' && /^\/subscriptions\/[^/]+$/.test(p)) return 'orders'
  if (/^\/orders\//.test(p)) return 'orders'
  return 'office'
}

// "seen" is noted at most every 5 minutes per login, so opening pages doesn't write to the database each time.
const SEEN_EVERY_MS = 5 * 60 * 1000
const lastSeen = new Map<string, number>()

/**
 * Runs after the access check on every /api/admin call: once the call has succeeded, notes the work
 * (or "seen" for a page read). Never fails the call: a lost note only means one less tick.
 */
export function workLog(req: Request, res: Response, next: NextFunction) {
  const u = req.user
  if (!u || (u.role !== 'ADMIN' && u.role !== 'STAFF')) return next()
  const kind = workKindOf(req.method, req.path, req.body)
  res.on('finish', () => {
    if (res.statusCode >= 400) return
    const now = Date.now()
    if (!kind) {
      if ((lastSeen.get(u.id) ?? 0) > now - SEEN_EVERY_MS) return
      lastSeen.set(u.id, now)
      if (lastSeen.size > 500) for (const [k, t] of lastSeen) if (t < now - SEEN_EVERY_MS) lastSeen.delete(k)
    }
    logWork(u.id, kind ?? 'seen').catch(() => {})
  })
  next()
}

// ---------------------------------------------------------------- attendance per day

/**
 * One day for one payroll person:
 *  work  = worked (from the app, or the owner said so)   half  = half day (owner)
 *  off   = day off / no work, not paid                   absent = meant to come, didn't (owner), not paid
 *  check = signed in but marked no work (not paid until the owner decides)
 *  wait  = today, no work yet                            ''    = later this month
 * Staff with no login linked work the old way: a blank past day counts as worked unless the owner marks it.
 */
export type DayState = 'work' | 'half' | 'off' | 'absent' | 'check' | 'wait' | ''
export const DAY_VALUE: Record<DayState, number> = { work: 1, half: 0.5, off: 0, absent: 0, check: 0, wait: 0, '': 0 }
const MARK_STATE: Record<string, DayState> = { P: 'work', H: 'half', O: 'off', A: 'absent' }

export function dayState(opts: { linked: boolean; date: string; today: string; mark?: string; kinds: string[] }): DayState {
  const { linked, date, today, mark, kinds } = opts
  if (mark && MARK_STATE[mark]) return MARK_STATE[mark]
  if (!linked) return date <= today ? 'work' : ''
  if (kinds.some((k) => k !== 'seen')) return 'work'
  if (date > today) return ''
  if (date === today) return 'wait'
  return kinds.includes('seen') ? 'check' : 'off'
}

/** Whether a day is counted from the app: linked to a login, and on or after the day it was linked. */
export const linkedOn = (s: { user_id?: string | null; linked_on?: string | null }, date: string) => !!s.user_id && (!s.linked_on || date >= s.linked_on)

/** Work rows for logins between two dates: Map user_id -> Map day -> rows. */
export async function workBetween(userIds: string[], from: string, to: string) {
  const out = new Map<string, Map<string, { kind: string; n: number; firstAt: string; lastAt: string }[]>>()
  if (!userIds.length) return out
  const rows = await query(
    `SELECT user_id, to_char(day, 'YYYY-MM-DD') AS day, kind, n, first_at, last_at FROM staff_work
     WHERE user_id = ANY($1) AND day BETWEEN $2 AND $3 ORDER BY first_at`,
    [userIds, from, to],
  )
  for (const r of rows) {
    if (!out.has(r.user_id)) out.set(r.user_id, new Map())
    const m = out.get(r.user_id)!
    if (!m.has(r.day)) m.set(r.day, [])
    m.get(r.day)!.push({ kind: r.kind, n: r.n, firstAt: new Date(r.first_at).toISOString(), lastAt: new Date(r.last_at).toISOString() })
  }
  return out
}
