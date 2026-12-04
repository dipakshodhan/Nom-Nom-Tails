import { Router } from 'express'
import { z } from 'zod'
import crypto from 'node:crypto'
import { burnPasswordCheck, checkPassword, hashPassword, publicUser, signToken, type AuthUser } from '../auth.js'
import { one, tx } from '../db.js'
import { consumeAccountToken, emailResetLink, emailVerifyLink } from '../accountTokens.js'
import { emailEnabled } from '../mailer.js'
import { googleClientId, verifyGoogleIdToken } from '../google.js'
import { badRequest, conflict, forbidden, HttpError, notFound, ok, parse, unauthorized } from '../http.js'
import { ensureReferralCode, normaliseCode } from '../offers.js'
import { failureCounter, rateLimit } from '../rateLimit.js'

export const authRouter = Router()
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30 })
/** 10 wrong passwords for one email in 15 minutes pauses that email's sign-in (from any IP). */
const loginFailures = failureCounter({ windowMs: 15 * 60 * 1000, max: 10 })
/** Reset emails: at most 3 per email address an hour, so nobody can flood someone's inbox. */
const resetEmails = failureCounter({ windowMs: 60 * 60 * 1000, max: 3 })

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
  if (emailEnabled()) await emailVerifyLink(user!)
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
    let user = existing
    if (!existing.email_verified_at) {
      // Google just proved this person owns the email. If the account was made with a password and the
      // email was never confirmed, someone else may have signed up with it first: that password stops
      // working and other devices are signed out. The owner keeps Google, or sets a new password by reset.
      user = (await one<AuthUser>(
        `UPDATE users SET email_verified_at = now(), password_hash = $2, session_version = session_version + 1, updated_at = now()
          WHERE id = $1 RETURNING *`,
        [existing.id, await hashPassword(crypto.randomBytes(32).toString('base64url'))],
      ))!
    }
    return ok(res, { token: signToken(user), user: publicUser(user), isNew: false })
  }

  let referredBy: string | null = null
  if (body.referralCode) {
    const friend = await one('SELECT id FROM users WHERE referral_code = $1 AND is_active', [normaliseCode(body.referralCode)])
    if (!friend) throw badRequest("That invite code isn't valid. Check it, or leave it empty.", [{ path: 'referralCode', message: 'Invite code not found' }])
    referredBy = friend.id
  }
  const randomPassword = crypto.randomBytes(32).toString('base64url')
  const user = await one<AuthUser>(
    `INSERT INTO users (name, email, password_hash, referred_by, email_verified_at) VALUES ($1, $2, $3, $4, now())
     ON CONFLICT DO NOTHING RETURNING *`,
    [google.name, google.email, await hashPassword(randomPassword), referredBy],
  )
  if (!user) throw conflict('An account with this email already exists. Please try again.')
  await ensureReferralCode(user)
  ok(res, { token: signToken(user), user: publicUser(user), isNew: true }, 201)
})

/** What the sign-in pages can offer: emailed reset and confirm links need the server's email settings. */
authRouter.get('/config', (_req, res) => {
  const clientId = googleClientId()
  ok(res, { email: emailEnabled(), google: !!clientId, googleClientId: clientId || null })
})

/**
 * Forgot password: emails a one-time link (30 minutes). Always answers the same way, so it can't be
 * used to find out who has an account.
 */
authRouter.post('/forgot-password', limiter, async (req, res) => {
  const body = parse(z.object({ email }), req.body)
  if (!emailEnabled()) throw new HttpError(503, 'Password reset by email is not set up yet. Please message us on WhatsApp and we will send you a reset link.')
  const user = await one<AuthUser>('SELECT * FROM users WHERE lower(email) = $1 AND is_active', [body.email])
  let throttled = false
  try {
    resetEmails.check(body.email)
  } catch {
    throttled = true
  }
  if (user && !throttled) {
    resetEmails.fail(body.email)
    // Sent after answering, so a real account doesn't answer slower than an unknown email.
    const job = emailResetLink(user).catch((err) => console.error('reset email failed', err?.message))
    if (process.env.NODE_ENV === 'test') await job
  }
  ok(res, { sent: true })
})

/** Sets a new password from a reset link, signs out every other device, and signs this one in. */
authRouter.post('/reset-password', limiter, async (req, res) => {
  const body = parse(z.object({ token: z.string().min(1).max(200), password }), req.body)
  const passwordHash = await hashPassword(body.password)
  const user = await tx(async (db) => {
    const t = await consumeAccountToken(body.token, 'RESET', db)
    if (!t) return null
    // A link that came by email also proves the email is theirs (one an owner sent on WhatsApp doesn't).
    return one<AuthUser>(
      `UPDATE users SET password_hash = $2, session_version = session_version + 1,
              email_verified_at = CASE WHEN $3 THEN COALESCE(email_verified_at, now()) ELSE email_verified_at END, updated_at = now()
        WHERE id = $1 RETURNING *`,
      [t.userId, passwordHash, t.viaEmail],
      db,
    )
  })
  if (!user) throw badRequest('This reset link has expired or was already used. Please ask for a new one.')
  loginFailures.clear(user.email.toLowerCase())
  ok(res, { token: signToken(user), user: publicUser(user) })
})

/** Confirms the email from the link we sent. */
authRouter.post('/verify-email', limiter, async (req, res) => {
  const body = parse(z.object({ token: z.string().min(1).max(200) }), req.body)
  const done = await tx(async (db) => {
    const t = await consumeAccountToken(body.token, 'VERIFY', db)
    if (!t) return false
    await one('UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()), updated_at = now() WHERE id = $1 RETURNING id', [t.userId], db)
    return true
  })
  if (!done) throw badRequest('This link has expired or was already used. Open your profile to get a new one.')
  ok(res, { verified: true })
})
