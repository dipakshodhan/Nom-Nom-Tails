import { API_BASE, ApiError } from './api'

/**
 * Online payments through the payment gateway (Razorpay today). The owner switches it on in the
 * admin app; until then config() says enabled: false and nothing is shown. Payment is confirmed on
 * our server (checkout signature, and the gateway's webhook), never just in the browser.
 */
export interface GatewayConfig {
  enabled: boolean
  provider?: string
  keyId?: string
  testMode?: boolean
  checkoutScript?: string
  checkoutName?: string
  orders?: boolean
  subscriptions?: boolean
}

interface StartedPayment {
  provider: string
  checkoutScript: string
  keyId: string
  providerOrderId: string
  amount: number
  currency: string
  name: string
  description: string
  prefill: { name: string; email: string; contact: string }
}

export type PayKind = 'order' | 'subscription'
export type PayResult = 'paid' | 'closed'

async function call<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const res = await fetch(`${API_BASE}/api/payments${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  })
  const body = await res.json().catch(() => null)
  if (!res.ok || !body) throw new ApiError(body?.error?.message ?? `Payment error (${res.status})`, body?.error?.fields, body?.error?.code, res.status)
  return body.data as T
}

let configPromise: Promise<GatewayConfig> | null = null
/** Fetched once per page load; any error means "off". */
export function gatewayConfig(): Promise<GatewayConfig> {
  configPromise ??= call<GatewayConfig>('/config').catch(() => ({ enabled: false }))
  return configPromise
}

const scripts = new Map<string, Promise<void>>()
function loadScript(src: string) {
  if (!scripts.has(src)) {
    scripts.set(
      src,
      new Promise<void>((resolve, reject) => {
        const s = document.createElement('script')
        s.src = src
        s.async = true
        s.onload = () => resolve()
        s.onerror = () => {
          scripts.delete(src)
          reject(new Error('Could not load the payment window. Check your internet and try again.'))
        }
        document.head.appendChild(s)
      }),
    )
  }
  return scripts.get(src)!
}

/** Opens the gateway's payment window for what is due on an order or meal plan. Resolves 'paid' once our server has confirmed it. */
export async function payOnline(token: string, kind: PayKind, id: string): Promise<PayResult> {
  const p = await call<StartedPayment>(`/${kind === 'order' ? 'orders' : 'subscriptions'}/${encodeURIComponent(id)}/start`, { method: 'POST' }, token)
  await loadScript(p.checkoutScript)
  const Razorpay = (window as any).Razorpay
  if (!Razorpay) throw new Error('Could not load the payment window. Please try again.')
  return new Promise<PayResult>((resolve, reject) => {
    let settled = false
    const rzp = new Razorpay({
      key: p.keyId,
      order_id: p.providerOrderId,
      amount: p.amount,
      currency: p.currency,
      name: p.name,
      description: p.description,
      prefill: p.prefill,
      theme: { color: '#f97316' },
      handler: async (resp: Record<string, string>) => {
        settled = true
        try {
          const out = await call<{ paid: boolean }>('/verify', { method: 'POST', body: JSON.stringify({ provider: p.provider, ...resp }) }, token)
          resolve(out.paid ? 'paid' : 'closed')
        } catch (err) {
          reject(err)
        }
      },
      modal: {
        ondismiss: () => {
          if (settled) return
          call('/failed', { method: 'POST', body: JSON.stringify({ provider: p.provider, providerOrderId: p.providerOrderId, error: 'Closed without paying' }) }, token).catch(() => {})
          resolve('closed')
        },
      },
    })
    rzp.on?.('payment.failed', (resp: any) => {
      call('/failed', { method: 'POST', body: JSON.stringify({ provider: p.provider, providerOrderId: p.providerOrderId, error: resp?.error?.description ?? 'Payment failed' }) }, token).catch(() => {})
    })
    rzp.open()
  })
}
