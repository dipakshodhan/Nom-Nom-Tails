import bcrypt from 'bcryptjs'
import type { NextFunction, Request, Response } from 'express'
import jwt from 'jsonwebtoken'
import { config } from './config.js'
import { one } from './db.js'
import { forbidden, unauthorized } from './http.js'

export interface AuthUser {
  id: string
  name: string
  email: string
  phone: string | null
  role: 'CUSTOMER' | 'ADMIN'
  is_loyalty: boolean
  is_active: boolean
  password_hash: string
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser
    }
  }
}

export const hashPassword = (password: string) => bcrypt.hash(password, 12)

/** bcryptjs reads $2a$/$2b$/$2y$ hashes, so passwords imported from the old system keep working. */
export const checkPassword = (password: string, hash: string) => bcrypt.compare(password, hash).catch(() => false)

export function signToken(user: { id: string }) {
  return jwt.sign({ sub: user.id }, config.jwtSecret, { expiresIn: config.jwtExpiresIn as jwt.SignOptions['expiresIn'] })
}

export async function requireUser(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization ?? ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!token) throw unauthorized('Please sign in.')
  let sub: string
  try {
    const payload = jwt.verify(token, config.jwtSecret) as jwt.JwtPayload
    sub = String(payload.sub)
  } catch {
    throw unauthorized()
  }
  const user = await one<AuthUser>('SELECT * FROM users WHERE id = $1', [sub])
  if (!user || !user.is_active) throw unauthorized()
  req.user = user
  next()
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (req.user?.role !== 'ADMIN') throw forbidden()
  next()
}

export function publicUser(u: AuthUser) {
  return { id: u.id, name: u.name, email: u.email, phone: u.phone, isLoyalty: u.is_loyalty, role: u.role }
}
