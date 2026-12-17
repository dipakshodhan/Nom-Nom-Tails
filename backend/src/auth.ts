import bcrypt from 'bcryptjs'
import type { NextFunction, Request, Response } from 'express'
import jwt from 'jsonwebtoken'
import { config } from './config.js'
import { one } from './db.js'
import { unauthorized } from './http.js'

/** Admin sections a staff login can be given. Owners (ADMIN) always have all of them. */
export const STAFF_AREAS = ['orders', 'kitchen', 'delivery', 'cf_production', 'cf_packing', 'cf_delivery', 'manager'] as const
export type StaffArea = (typeof STAFF_AREAS)[number]
/** A manager also opens the kitchen, community production and the full packing sheet (plus MANAGER_ROUTES). */
export const MANAGER_IMPLIES: StaffArea[] = ['kitchen', 'cf_production', 'cf_packing']

export interface AuthUser {
  id: string
  name: string
  email: string
  phone: string | null
  role: 'CUSTOMER' | 'ADMIN' | 'STAFF'
  /** For STAFF: the admin sections this login opens. */
  staff_access: StaffArea[]
  /** The one owner who controls access: adds, edits and removes owner and staff logins. */
  is_super_admin: boolean
  session_version: number
  email_verified_at: Date | null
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

/** Compared against when the email has no account, so a wrong email takes as long as a wrong password. */
const DUMMY_HASH = bcrypt.hashSync('no-such-account-placeholder', 12)
export const burnPasswordCheck = (password: string) => bcrypt.compare(password, DUMMY_HASH).then(() => false)

export function signToken(user: { id: string; session_version?: number }) {
  return jwt.sign({ sub: user.id, sv: user.session_version ?? 0 }, config.jwtSecret, { algorithm: 'HS256', expiresIn: config.jwtExpiresIn as jwt.SignOptions['expiresIn'] })
}

export async function requireUser(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization ?? ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!token) throw unauthorized('Please sign in.')
  let sub: string
  let version = 0
  try {
    const payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }) as jwt.JwtPayload
    sub = String(payload.sub)
    version = Number(payload.sv ?? 0)
  } catch {
    throw unauthorized()
  }
  const user = await one<AuthUser>('SELECT * FROM users WHERE id = $1', [sub])
  if (!user || !user.is_active) throw unauthorized()
  // A password reset signs the account out everywhere else.
  if (version !== (user.session_version ?? 0)) throw unauthorized()
  if (user.role === 'STAFF' && user.staff_access?.includes('manager')) {
    user.staff_access = [...new Set([...user.staff_access, ...MANAGER_IMPLIES])]
  }
  req.user = user
  next()
}

/** Owners can open every section; staff only the ones the owner gave them. */
export const canOpen = (u: Pick<AuthUser, 'role' | 'staff_access'>, area: StaffArea) =>
  u.role === 'ADMIN' || (u.role === 'STAFF' && (u.staff_access ?? []).includes(area))

/** Only the super admin may change who can sign in to the admin app and what they can open. */
export const isSuperAdmin = (u: Pick<AuthUser, 'role' | 'is_super_admin'> | undefined) => !!u && u.role === 'ADMIN' && !!u.is_super_admin

export function publicUser(u: AuthUser) {
  return { id: u.id, name: u.name, email: u.email, phone: u.phone, isLoyalty: u.is_loyalty, role: u.role, emailVerified: !!u.email_verified_at }
}
