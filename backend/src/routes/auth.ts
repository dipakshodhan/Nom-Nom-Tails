import { Router } from 'express'
import { z } from 'zod'
import crypto from 'node:crypto'
import { burnPasswordCheck, checkPassword, hashPassword, publicUser, signToken, type AuthUser } from '../auth.js'
import { one } from '../db.js'
import { googleClientId, verifyGoogleIdToken } from '../google.js'
import { badRequest, conflict, forbidden, notFound, ok, parse, unauthorized } from '../http.js'
import { ensureReferralCode, normaliseCode } from '../offers.js'
import { failureCounter, rateLimit } from '../rateLimit.js'

export const authRouter = Router()
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30 })
/** 10 wrong passwords for one email in 15 minutes pauses that email's sign-in (from any IP). */
const loginFailures = failureCounter({ windowMs: 15 * 60 * 1000, max: 10 })

const email = z.string().trim().toLowerCase().email('Enter a valid email address')
const password = z.string().min(8, 'Password must be at least 8 characters').max(200)

authRouter.post('/register', limiter, async (req, res) => {
  const body = parse(
    z.object({
      name: z.string().trim().min(1, 'Please enter your name').max(100),
      email,
      password,
      /** A friend's invite code. */
      referralCode: z.string().trim().max(30).optional(),
    }),
    req.body,
  )
  const existing = await one('SELECT id FROM users WHERE lower(email) = $1', [body.email])
  if (existing) throw conflict('An account with this email already exists.', [{ path: 'email', message: 'Email already registered' }])
  let referredBy: string | null = null
  if (body.referralCode) {
    const friend = await one('SELECT id FROM users WHERE referral_code = $1 AND is_active', [normaliseCode(body.referralCode)])
    if (!friend) throw badRequest("That invite code isn't valid. Check it, or leave it empty.", [{ path: 'referralCode', message: 'Invite code not found' }])
    referredBy = friend.id
  }
  const user = await one<AuthUser>(
    'INSERT INTO users (name, email, password_hash, referred_by) VALUES ($1, $2, $3, $4) RETURNING *',
    [body.name, body.email, await hashPassword(body.password), referredBy],
  )
  await ensureReferralCode(user!)
  ok(res, { token: signToken(user!), user: publicUser(user!) }, 201)
})

authRouter.post('/login', limiter, async (req, res) => {
  const body = parse(z.object({ email, password: z.string().min(1, 'Enter your password') }), req.body)
  loginFailures.check(body.email)
  const user = await one<AuthUser>('SELECT * FROM users WHERE lower(email) = $1', [body.email])
  const good = user ? await checkPassword(body.password, user.password_hash) : await burnPasswordCheck(body.password)
  if (!user || !good) {
    loginFailures.fail(body.email)
    throw unauthorized('Invalid email or password.')
  }
  loginFailures.clear(body.email)
  if (!user.is_active) throw unauthorized('This account is disabled. Please contact us.')
  ok(res, { token: signToken(user), user: publicUser(user) })
})

/** Whether the website should show "Continue with Google", and the client ID its button needs. */
authRouter.get('/google/config', (_req, res) => {
  const clientId = googleClientId()
  ok(res, { enabled: !!clientId, clientId: clientId || null })
})

/**
 * Sign in (or sign up) with Google. An existing account with the same email is signed in, so a
 * customer who signed up with a password can also use Google. New emails get a fresh customer
 * account with a random password (they can keep using Google, or reset it later).
 */
authRouter.post('/google', limiter, async (req, res) => {
  if (!googleClientId()) throw notFound('Google sign-in is not set up yet.')
  const body = parse(
    z.object({ credential: z.string().min(20).max(5000), referralCode: z.string().trim().max(30).optional() }),
    req.body,
  )
  const google = await verifyGoogleIdToken(body.credential)
  if (!google) throw unauthorized('Google sign-in failed. Please try again.')

  const existing = await one<AuthUser>('SELECT * FROM users WHERE lower(email) = $1', [google.email])
  if (existing) {
    if (!existing.is_active) throw unauthorized('This account is disabled. Please contact us.')
    // Owner and staff logins keep using their password, so a Google account alone can't open admin.
    if (existing.role !== 'CUSTOMER') throw forbidden('Please log in with your email and password.')
    return ok(res, { token: signToken(existing), user: publicUser(existing), isNew: false })
  }

  let referredBy: string | null = null
  if (body.referralCode) {
    const friend = await one('SELECT id FROM users WHERE referral_code = $1 AND is_active', [normaliseCode(body.referralCode)])
    if (!friend) throw badRequest("That invite code isn't valid. Check it, or leave it empty.", [{ path: 'referralCode', message: 'Invite code not found' }])
    referredBy = friend.id
  }
  const randomPassword = crypto.randomBytes(32).toString('base64url')
  const user = await one<AuthUser>(
    `INSERT INTO users (name, email, password_hash, referred_by) VALUES ($1, $2, $3, $4)
     ON CONFLICT DO NOTHING RETURNING *`,
    [google.name, google.email, await hashPassword(randomPassword), referredBy],
  )
  if (!user) throw conflict('An account with this email already exists. Please try again.')
  await ensureReferralCode(user)
  ok(res, { token: signToken(user), user: publicUser(user), isNew: true }, 201)
})
