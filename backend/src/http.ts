import type { ErrorRequestHandler, Response } from 'express'
import { ZodError, type ZodType } from 'zod'

/** Errors the API returns to the client: { error: { message, fields? } }. */
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public fields?: { path: string; message: string }[],
    /** Machine-readable reason the client can branch on, e.g. OUT_OF_DELIVERY_ZONE. */
    public code?: string,
  ) {
    super(message)
  }
}

export const badRequest = (message: string, fields?: { path: string; message: string }[]) => new HttpError(400, message, fields)
export const unauthorized = (message = 'Please sign in again.') => new HttpError(401, message)
export const forbidden = (message = 'You do not have access to this.') => new HttpError(403, message)
export const notFound = (message = 'Not found') => new HttpError(404, message)
export const conflict = (message: string, fields?: { path: string; message: string }[]) => new HttpError(409, message, fields)

export function ok(res: Response, data: unknown, status = 200) {
  res.status(status).json({ data })
}

export function noContent(res: Response) {
  res.status(204).end()
}

/** Parses a request body with a zod schema, turning problems into a 400 with per-field messages. */
export function parse<T>(schema: ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input ?? {})
  if (result.success) return result.data
  throw zodToHttp(result.error)
}

/**
 * For PATCH: only the fields the request actually sent. zod 4 fills in .default() values even inside
 * .partial(), so without this an edit that leaves out a field would wipe it (phone to '', price to 0...).
 */
export function parsePatch<T extends object>(partialSchema: ZodType<T>, input: unknown): Partial<T> {
  const b = parse(partialSchema, input)
  return Object.fromEntries(Object.entries(b).filter(([k]) => Object.hasOwn(Object(input), k))) as Partial<T>
}

function zodToHttp(err: ZodError) {
  const fields = err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))
  return badRequest(fields[0]?.message ?? 'Invalid request', fields)
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({
      error: { message: err.message, ...(err.code ? { code: err.code } : {}), ...(err.fields ? { fields: err.fields } : {}) },
    })
    return
  }
  if (err instanceof ZodError) {
    const e = zodToHttp(err)
    res.status(400).json({ error: { message: e.message, fields: e.fields } })
    return
  }
  // Malformed JSON body
  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ error: { message: 'Invalid JSON body' } })
    return
  }
  // Missing uploaded image (express.static with fallthrough off)
  if (err?.status === 404 || err?.statusCode === 404) {
    res.status(404).json({ error: { message: 'Not found' } })
    return
  }
  // Two taps at the same moment can both pass a "not taken yet" check; the database's unique rule stops the second.
  if (err?.code === '23505') {
    res.status(409).json({ error: { message: err.constraint === 'users_email_key' ? 'An account with this email already exists.' : 'This already exists.' } })
    return
  }
  if (err?.code === 'LIMIT_FILE_SIZE') {
    res.status(413).json({ error: { message: 'File is too large (max 5 MB).' } })
    return
  }
  // A broken link (%E0), a too large body or a character the database can't store: the request is wrong, not the server.
  if (err?.type === 'entity.too.large') {
    res.status(413).json({ error: { message: 'That is too much to send at once.' } })
    return
  }
  if (err?.code === '22021' || err?.code === '22008' || (err?.status >= 400 && err?.status < 500)) {
    res.status(400).json({ error: { message: 'Invalid request' } })
    return
  }
  console.error(err)
  res.status(500).json({ error: { message: 'Something went wrong on our side. Please try again.' } })
}
