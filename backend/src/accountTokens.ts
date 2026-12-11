import { createHash, randomBytes } from 'node:crypto'
import { one, query, tx, type Queryable } from './db.js'
import { buttonEmail, sendMail } from './mailer.js'

/** The website, where reset and confirm links open. */
export const siteUrl = () => (process.env.SITE_URL || 'https://nomnomtails.in').replace(/\/$/, '')

const hash = (token: string) => createHash('sha256').update(token).digest('hex')

export const RESET_MINUTES = 30
/** Reset links an owner makes to send on WhatsApp last longer: the customer may read it later. */
export const OWNER_RESET_HOURS = 24
export const VERIFY_DAYS = 3

/** Makes a one-time link secret for a user; any older unused link of the same kind stops working. */
export async function createAccountToken(
  user: { id: string; email: string },
  purpose: 'RESET' | 'VERIFY',
  ttlMs: number,
  createdBy: string | null = null,
  db?: Queryable,
) {
  const token = randomBytes(32).toString('base64url')
  await query(`UPDATE account_tokens SET used_at = now() WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL`, [user.id, purpose], db)
  await query(
    `INSERT INTO account_tokens (user_id, purpose, token_hash, email, expires_at, created_by, via) VALUES ($1, $2, $3, $4, now() + ($5::text || ' milliseconds')::interval, $6, $7)`,
    [user.id, purpose, hash(token), user.email.toLowerCase(), String(ttlMs), createdBy, createdBy ? 'OWNER' : 'EMAIL'],
    db,
  )
  return token
}

/**
 * Uses up a one-time link: returns its user when the link is real, unused, unexpired and still for
 * that user's current email; null otherwise. Locks the row so a link works only once.
 */
export async function consumeAccountToken(token: string, purpose: 'RESET' | 'VERIFY', db: Queryable) {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null
  const row = await one(
    `SELECT t.id, t.email, t.via, u.id AS user_id, u.email AS user_email, u.is_active
       FROM account_tokens t JOIN users u ON u.id = t.user_id
      WHERE t.token_hash = $1 AND t.purpose = $2 AND t.used_at IS NULL AND t.expires_at > now()
      FOR UPDATE OF t`,
    [hash(token), purpose],
    db,
  )
  if (!row || !row.is_active || row.email !== String(row.user_email).toLowerCase()) return null
  await query('UPDATE account_tokens SET used_at = now() WHERE id = $1', [row.id], db)
  return { userId: row.user_id as string, viaEmail: row.via === 'EMAIL' }
}

/**
 * Tells the old address that the account's email was changed, so a customer whose sign-in was
 * misused finds out (the new address could otherwise be used to reset the password).
 */
export function emailChangedNotice(user: { name: string }, oldEmail: string, newEmail: string) {
  const masked = newEmail.replace(/^(.{1,2})[^@]*(@.*)$/, '$1•••$2')
  return sendMail(
    buttonEmail({
      to: oldEmail,
      subject: 'Your Nom Nom Tails email was changed',
      greeting: `Hi ${user.name.split(' ')[0] || 'there'},`,
      lines: [`The email on your Nom Nom Tails account was just changed to ${masked}.`, "If this was you, there's nothing to do. If it wasn't, message us on WhatsApp on 99168 69595 straight away and we'll lock the account."],
      button: 'Open Nom Nom Tails',
      url: siteUrl(),
      footer: 'You get this email for your safety whenever the account email changes.',
    }),
  )
}

export const resetUrl = (token: string) => `${siteUrl()}/reset-password?token=${token}`
export const verifyUrl = (token: string) => `${siteUrl()}/verify-email?token=${token}`

/** Emails a password reset link (30 minutes). */
export async function emailResetLink(user: { id: string; name: string; email: string }) {
  const token = await tx((db) => createAccountToken(user, 'RESET', RESET_MINUTES * 60_000, null, db))
  return sendMail(
    buttonEmail({
      to: user.email,
      subject: 'Reset your Nom Nom Tails password',
      greeting: `Hi ${user.name.split(' ')[0]},`,
      lines: ['Someone (hopefully you) asked to reset the password for your Nom Nom Tails account.', `This link works once, for ${RESET_MINUTES} minutes.`],
      button: 'Set a new password',
      url: resetUrl(token),
      footer: "Didn't ask for this? Ignore this email: your password stays the same.",
    }),
  )
}

/** Confirm-email links per account a day (sign-up, email changes and resends together). */
export const VERIFY_EMAILS_PER_DAY = 6

/** Emails a link that confirms the address (3 days). */
export async function emailVerifyLink(user: { id: string; name: string; email: string }) {
  // Changing the email again and again must not turn into a way to flood other people's inboxes.
  const today = await one(`SELECT COUNT(*)::int AS n FROM account_tokens WHERE user_id = $1 AND purpose = 'VERIFY' AND via = 'EMAIL' AND created_at > now() - interval '1 day'`, [user.id])
  if ((today?.n ?? 0) >= VERIFY_EMAILS_PER_DAY) return false
  const token = await tx((db) => createAccountToken(user, 'VERIFY', VERIFY_DAYS * 86_400_000, null, db))
  return sendMail(
    buttonEmail({
      to: user.email,
      subject: 'Confirm your email for Nom Nom Tails',
      greeting: `Hi ${user.name.split(' ')[0]},`,
      lines: ['Please confirm this is your email, so we can send your order updates and help you if you forget your password.'],
      button: 'Confirm my email',
      url: verifyUrl(token),
      footer: "Didn't sign up for Nom Nom Tails? Ignore this email.",
    }),
  )
}
