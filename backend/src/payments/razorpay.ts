import { createHmac, timingSafeEqual } from 'node:crypto'
import { HttpError } from '../http.js'
import type { GatewayEvent, GatewayKeys, PaymentProvider } from './provider.js'

/**
 * Razorpay (UPI, cards, net banking, wallets). Docs: https://razorpay.com/docs/payments/server-integration/nodejs/
 * - Orders API: POST /v1/orders with the amount in paise; the checkout opens for that order.
 * - Checkout success: razorpay_signature = HMAC-SHA256(order_id + "|" + payment_id, key secret).
 * - Webhooks: X-Razorpay-Signature = HMAC-SHA256(raw body, webhook secret). We act on
 *   payment.captured and order.paid (paid) and payment.failed.
 * No SDK: two HTTPS calls and HMAC checks are all we need.
 */
const API = 'https://api.razorpay.com/v1'

function hmac(secret: string, data: string | Buffer) {
  return createHmac('sha256', secret).update(data).digest('hex')
}

/** Constant-time compare of two hex signatures. */
export function sameSignature(expected: string, given: unknown) {
  if (typeof given !== 'string') return false
  const a = Buffer.from(expected)
  const b = Buffer.from(given)
  // Compared as bytes: a same-length string with non-ASCII characters must not throw.
  return a.length === b.length && timingSafeEqual(a, b)
}

export const razorpay: PaymentProvider = {
  id: 'razorpay',
  label: 'Razorpay',
  checkoutScript: 'https://checkout.razorpay.com/v1/checkout.js',

  async createOrder(keys: GatewayKeys, { amount, receipt, notes }) {
    let res: Response
    try {
      res = await fetch(`${API}/orders`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${keys.keyId}:${keys.keySecret}`).toString('base64')}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ amount, currency: 'INR', receipt: receipt.slice(0, 40), notes }),
        signal: AbortSignal.timeout(15000),
      })
    } catch {
      throw new HttpError(502, 'Could not reach the payment gateway. Please try again, or pay by UPI from your invoice.')
    }
    const data: any = await res.json().catch(() => ({}))
    if (!res.ok || typeof data.id !== 'string') {
      // Wrong keys show up here (401). The customer gets a plain message; the reason goes to the log.
      console.error('razorpay create order failed', res.status, data?.error?.description ?? '')
      throw new HttpError(502, 'Online payment is not available right now. Please pay by UPI from your invoice.')
    }
    return { providerOrderId: data.id }
  },

  verifyCheckout(keys, body) {
    const orderId = body.razorpay_order_id
    const paymentId = body.razorpay_payment_id
    if (typeof orderId !== 'string' || typeof paymentId !== 'string') return null
    if (!sameSignature(hmac(keys.keySecret, `${orderId}|${paymentId}`), body.razorpay_signature)) return null
    return { providerOrderId: orderId, providerPaymentId: paymentId }
  },

  parseWebhook(keys, rawBody, headers) {
    if (!keys.webhookSecret) return null
    if (!sameSignature(hmac(keys.webhookSecret, rawBody), headers['x-razorpay-signature'])) return null
    let event: any
    try {
      event = JSON.parse(rawBody.toString('utf8'))
    } catch {
      return null
    }
    const payment = event?.payload?.payment?.entity
    const order = event?.payload?.order?.entity
    const out: GatewayEvent = { kind: 'ignored' }
    if (event?.event === 'payment.captured' || event?.event === 'order.paid') {
      if (!payment?.id || !(payment.order_id || order?.id)) return out
      return { kind: 'paid', providerOrderId: payment.order_id ?? order.id, providerPaymentId: payment.id, amount: Number(payment.amount), method: payment.method ?? null }
    }
    if (event?.event === 'payment.failed' && payment?.order_id) {
      return { kind: 'failed', providerOrderId: payment.order_id, providerPaymentId: payment.id, error: payment.error_description ?? null }
    }
    return out
  },
}
