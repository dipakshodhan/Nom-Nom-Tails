import { Router } from 'express'
import { z } from 'zod'
import { checkPassword, hashPassword, publicUser, signToken, type AuthUser } from '../auth.js'
import { one } from '../db.js'
import { conflict, ok, parse, unauthorized } from '../http.js'
import { rateLimit } from '../rateLimit.js'

export const authRouter = Router()
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30 })

const email = z.string().trim().toLowerCase().email('Enter a valid email address')
const password = z.string().min(8, 'Password must be at least 8 characters').max(200)

authRouter.post('/register', limiter, async (req, res) => {
  const body = parse(
    z.object({ name: z.string().trim().min(1, 'Please enter your name').max(100), email, password }),
    req.body,
  )
  const existing = await one('SELECT id FROM users WHERE lower(email) = $1', [body.email])
  if (existing) throw conflict('An account with this email already exists.', [{ path: 'email', message: 'Email already registered' }])
  const user = await one<AuthUser>(
    'INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING *',
    [body.name, body.email, await hashPassword(body.password)],
  )
  ok(res, { token: signToken(user!), user: publicUser(user!) }, 201)
})

authRouter.post('/login', limiter, async (req, res) => {
  const body = parse(z.object({ email, password: z.string().min(1, 'Enter your password') }), req.body)
  const user = await one<AuthUser>('SELECT * FROM users WHERE lower(email) = $1', [body.email])
  if (!user || !(await checkPassword(body.password, user.password_hash))) throw unauthorized('Invalid email or password.')
  if (!user.is_active) throw unauthorized('This account is disabled. Please contact us.')
  ok(res, { token: signToken(user), user: publicUser(user) })
})
