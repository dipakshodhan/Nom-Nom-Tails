/**
 * What every online payment provider must do. Razorpay is the only one today (razorpay.ts); to add
 * another (Cashfree, PhonePe...), write a file with these functions and list it in PROVIDERS below.
 */
export interface GatewayKeys {
  keyId: string
  keySecret: string
  webhookSecret: string
}

/** A payment the gateway reports as done, from the checkout callback or a webhook. */
export interface GatewayPaid {
  providerOrderId: string
  providerPaymentId: string
  /** Paise. */
  amount: number
  method: string | null
}

export interface GatewayEvent {
  /** Paid, failed, or something we don't act on. */
  kind: 'paid' | 'failed' | 'ignored'
  providerOrderId?: string
  providerPaymentId?: string
  amount?: number
  method?: string | null
  error?: string | null
}

export interface PaymentProvider {
  id: string
  label: string
  /** Creates the gateway's order for an amount in paise; returns its id. */
  createOrder(keys: GatewayKeys, input: { amount: number; receipt: string; notes: Record<string, string> }): Promise<{ providerOrderId: string }>
  /** Checks the signature the customer's browser got back from the checkout. */
  verifyCheckout(keys: GatewayKeys, body: Record<string, unknown>): { providerOrderId: string; providerPaymentId: string } | null
  /** Checks a webhook's signature against the raw body; null if it doesn't match. */
  parseWebhook(keys: GatewayKeys, rawBody: Buffer, headers: Record<string, string | string[] | undefined>): GatewayEvent | null
  /** Where the browser loads the checkout from (added to the site's page only when switched on). */
  checkoutScript: string
}

import { razorpay } from './razorpay.js'

export const PROVIDERS: Record<string, PaymentProvider> = { razorpay }
export const PROVIDER_IDS = Object.keys(PROVIDERS) as [string, ...string[]]
