import type { NextFunction, Request, Response } from 'express'
import { HttpError } from './http.js'

/** Small in-memory limiter (one API instance), enough to slow down password guessing. */
export function rateLimit({ windowMs, max, key: keyOf, message }: { windowMs: number; max: number; key?: (req: Request) => string; message?: string }) {
  const hits = new Map<string, { count: number; reset: number }>()
  setInterval(() => {
    const now = Date.now()
    for (const [k, v] of hits) if (v.reset < now) hits.delete(k)
  }, windowMs).unref()
  return (req: Request, _res: Response, next: NextFunction) => {
    const key = keyOf?.(req) ?? req.ip ?? 'unknown'
    const now = Date.now()
    const entry = hits.get(key)
    if (!entry || entry.reset < now) {
      hits.set(key, { count: 1, reset: now + windowMs })
      return next()
    }
    entry.count++
    if (entry.count > max) throw new HttpError(429, message ?? 'Too many attempts. Please wait a few minutes and try again.')
    next()
  }
}

/**
 * Counts failed sign-ins per account (email), whatever IP they come from, so one password can't be
 * guessed from many addresses. After `max` failures the account's sign-in pauses until the window ends.
 */
export function failureCounter({ windowMs, max }: { windowMs: number; max: number }) {
  const fails = new Map<string, { count: number; reset: number }>()
  setInterval(() => {
    const now = Date.now()
    for (const [k, v] of fails) if (v.reset < now) fails.delete(k)
  }, windowMs).unref()
  return {
    check(key: string) {
      const e = fails.get(key)
      if (e && e.reset >= Date.now() && e.count >= max) {
        throw new HttpError(429, 'Too many wrong passwords for this account. Please wait 15 minutes and try again.')
      }
    },
    fail(key: string) {
      const now = Date.now()
      const e = fails.get(key)
      if (!e || e.reset < now) fails.set(key, { count: 1, reset: now + windowMs })
      else e.count++
    },
    clear(key: string) {
      fails.delete(key)
    },
  }
}
