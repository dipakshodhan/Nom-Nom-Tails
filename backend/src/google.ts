import crypto from 'node:crypto'
import jwt from 'jsonwebtoken'

/**
 * "Sign in with Google" for customers. The website shows Google's button only when the API has a
 * Google client ID (env GOOGLE_CLIENT_ID), so it stays off until the owner sets one up.
 * Google hands the browser a signed ID token; we check its signature against Google's public
 * certificates, that it was made for our client ID, and that the email is verified.
 */
export const googleClientId = () => (process.env.GOOGLE_CLIENT_ID ?? '').trim()

const CERTS_URL = 'https://www.googleapis.com/oauth2/v1/certs'
const ISSUERS: [string, string] = ['accounts.google.com', 'https://accounts.google.com']

let certs: Record<string, string> = {}
let certsExpireAt = 0

/** Tests use their own key instead of Google's. */
export function setGoogleCertsForTest(next: Record<string, string>) {
  certs = next
  certsExpireAt = Number.MAX_SAFE_INTEGER
}

async function loadCerts(force = false) {
  if (!force && Date.now() < certsExpireAt) return certs
  const res = await fetch(CERTS_URL)
  if (!res.ok) throw new Error(`Google certificates: HTTP ${res.status}`)
  certs = (await res.json()) as Record<string, string>
  const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') ?? '')?.[1] ?? 3600)
  certsExpireAt = Date.now() + Math.max(60, maxAge) * 1000
  return certs
}

export interface GoogleProfile {
  sub: string
  email: string
  name: string
}

/** Returns the Google account behind an ID token, or null when the token isn't one we accept. */
export async function verifyGoogleIdToken(idToken: string): Promise<GoogleProfile | null> {
  const clientId = googleClientId()
  if (!clientId) return null
  const kid = (jwt.decode(idToken, { complete: true })?.header as { kid?: string } | undefined)?.kid
  if (!kid) return null
  let pem = (await loadCerts())[kid]
  // Google rotates its keys; fetch again once if this key is new to us.
  if (!pem) pem = (await loadCerts(true))[kid]
  if (!pem) return null
  try {
    const p = jwt.verify(idToken, crypto.createPublicKey(pem), { algorithms: ['RS256'], audience: clientId, issuer: ISSUERS }) as jwt.JwtPayload
    const verified = p.email_verified === true || p.email_verified === 'true'
    if (!p.sub || typeof p.email !== 'string' || !verified) return null
    const email = p.email.trim().toLowerCase()
    const name = (typeof p.name === 'string' && p.name.trim()) || email.split('@')[0]
    return { sub: String(p.sub), email, name: name.slice(0, 100) }
  } catch {
    return null
  }
}
