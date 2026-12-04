import { z } from 'zod'
import { config } from '../config.js'
import { one, query, type Queryable } from '../db.js'
import { PROVIDER_IDS, PROVIDERS, type GatewayKeys, type PaymentProvider } from './provider.js'

/**
 * Online payment gateway settings ('payment_gateway'), edited by the super admin. Keys can also come
 * from the server's environment (RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET),
 * which win over what is saved. Secrets are never sent back to any browser.
 */
export interface GatewaySettings {
  enabled: boolean
  provider: string
  keyId: string
  keySecret: string
  webhookSecret: string
  /** Name shown at the top of the payment window. */
  checkoutName: string
  /** Offer online payment for one-off orders / meal plans. */
  orders: boolean
  subscriptions: boolean
}

const DEFAULTS: GatewaySettings = {
  enabled: false,
  provider: 'razorpay',
  keyId: '',
  keySecret: '',
  webhookSecret: '',
  checkoutName: 'Nom Nom Tails',
  orders: true,
  subscriptions: true,
}

const ENV: Record<string, Partial<Record<keyof GatewayKeys, string>>> = {
  razorpay: { keyId: 'RAZORPAY_KEY_ID', keySecret: 'RAZORPAY_KEY_SECRET', webhookSecret: 'RAZORPAY_WEBHOOK_SECRET' },
}

function envValue(provider: string, key: keyof GatewayKeys) {
  const name = ENV[provider]?.[key]
  return (name && process.env[name]?.trim()) || ''
}

export async function savedGatewaySettings(db?: Queryable): Promise<GatewaySettings> {
  const row = await one("SELECT value FROM settings WHERE key = 'payment_gateway'", [], db)
  return { ...DEFAULTS, ...(row?.value ?? {}) }
}

/** Saved settings with environment keys applied. */
export async function gatewaySettings(db?: Queryable): Promise<GatewaySettings> {
  const s = await savedGatewaySettings(db)
  return {
    ...s,
    keyId: envValue(s.provider, 'keyId') || s.keyId,
    keySecret: envValue(s.provider, 'keySecret') || s.keySecret,
    webhookSecret: envValue(s.provider, 'webhookSecret') || s.webhookSecret,
  }
}

/** Test keys (rzp_test_...) take no real money. */
export const isTestKey = (keyId: string) => /_test_/.test(keyId)

/** The gateway when it is switched on and has its keys; otherwise null (customers pay by UPI invoice). */
export async function activeGateway(db?: Queryable): Promise<{ settings: GatewaySettings; provider: PaymentProvider } | null> {
  const s = await gatewaySettings(db)
  const provider = PROVIDERS[s.provider]
  if (!s.enabled || !provider || !s.keyId || !s.keySecret) return null
  return { settings: s, provider }
}

/** What the admin page sees: no secrets, only whether they are set and where from. */
export async function adminGatewayView(db?: Queryable) {
  const saved = await savedGatewaySettings(db)
  const s = await gatewaySettings(db)
  const fromEnv = (k: keyof GatewayKeys) => !!envValue(s.provider, k)
  return {
    enabled: s.enabled,
    provider: s.provider,
    providers: PROVIDER_IDS.map((id) => ({ id, label: PROVIDERS[id].label })),
    keyId: s.keyId,
    keyIdFromEnv: fromEnv('keyId'),
    keySecretSet: !!s.keySecret,
    keySecretFromEnv: fromEnv('keySecret'),
    webhookSecretSet: !!s.webhookSecret,
    webhookSecretFromEnv: fromEnv('webhookSecret'),
    testMode: isTestKey(s.keyId),
    checkoutName: s.checkoutName,
    orders: s.orders,
    subscriptions: s.subscriptions,
    webhookUrl: `${config.publicUrl}/api/payments/webhook/${s.provider}`,
    ready: !!(s.keyId && s.keySecret),
  }
}

const secret = z.string().trim().max(200)
export const gatewaySettingsSchema = z.object({
  enabled: z.boolean(),
  provider: z.enum(PROVIDER_IDS),
  keyId: z.string().trim().max(100).regex(/^[A-Za-z0-9_]*$/, 'Key ID has only letters, digits and _'),
  /** Empty or missing = keep the saved secret; null = remove it. */
  keySecret: secret.nullable().optional(),
  webhookSecret: secret.nullable().optional(),
  checkoutName: z.string().trim().min(1, 'Name is required').max(60),
  orders: z.boolean(),
  subscriptions: z.boolean(),
})

export async function saveGatewaySettings(input: z.infer<typeof gatewaySettingsSchema>, db?: Queryable) {
  const saved = await savedGatewaySettings(db)
  const keep = (v: string | null | undefined, old: string) => (v === null ? '' : v ? v : old)
  const next: GatewaySettings = {
    ...saved,
    ...input,
    keySecret: keep(input.keySecret, saved.keySecret),
    webhookSecret: keep(input.webhookSecret, saved.webhookSecret),
  }
  await query(
    `INSERT INTO settings (key, value, updated_at) VALUES ('payment_gateway', $1, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [JSON.stringify(next)],
    db,
  )
  return next
}
