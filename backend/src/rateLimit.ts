import type { NextFunction, Request, Response } from 'express'
import { HttpError } from './http.js'

/** Small in-memory limiter (one API instance), enough to slow down password guessing. */
export function rateLimit({ windowMs, max }: { windowMs: number; max: number }) {
  const hits = new Map<string, { count: number; reset: number }>()
  setInterval(() => {
    const now = Date.now()
    for (const [k, v] of hits) if (v.reset < now) hits.delete(k)
  }, windowMs).unref()
  return (req: Request, _res: Response, next: NextFunction) => {
    const key = req.ip ?? 'unknown'
    const now = Date.now()
    const entry = hits.get(key)
    if (!entry || entry.reset < now) {
      hits.set(key, { count: 1, reset: now + windowMs })
      return next()
    }
    entry.count++
    if (entry.count > max) throw new HttpError(429, 'Too many attempts. Please wait a few minutes and try again.')
    next()
  }
}
