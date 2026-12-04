import express, { Router } from 'express'
import { z } from 'zod'
import { requireUser } from '../auth.js'
import { one, query, tx } from '../db.js'
import { badRequest, conflict, notFound, ok, parse } from '../http.js'
import { recordGatewayFailure, recordGatewayPayment } from '../payments/apply.js'
import { PROVIDERS } from '../payments/provider.js'
import { activeGateway, gatewaySettings, isTestKey } from '../payments/settings.js'

/**
 * Online payments (switched off until the super admin turns them on):
 *   GET  /api/payments/config                  what the site needs to show "Pay online" (public, no secrets)
 *   POST /api/payments/orders/:id/start        open a payment for what is due on an order
 *   POST /api/payments/subscriptions/:id/start same for a meal plan
 *   POST /api/payments/verify                  the browser's success callback, signature-checked
 *   POST /api/payments/webhook/:provider       the gateway's signed server-to-server notice (the source of truth)
 */
export const paymentsRouter = Router()

/** Webhooks need the exact bytes the gateway signed, so this runs before express.json (see app.ts). */
export const paymentsWebhook = Router()
paymentsWebhook.post('/:provider', express.raw({ type: () => true, limit: '1mb' }), async (req, res) => {
  const provider = PROVIDERS[req.params.provider]
  if (!provider) throw notFound('Unknown payment provider')
  const s = await gatewaySettings()
  // Even when switched off we still record payments already started, so nobody's money is lost.
  const event = s.provider === provider.id && Buffer.isBuffer(req.body) ? provider.parseWebhook(s, req.body, req.headers) : null
  if (!event) {
    res.status(400).json({ error: { message: 'Bad signature' } })
    return
  }
  if (event.kind === 'paid') {
    await recordGatewayPayment(provider.id, { providerOrderId: event.providerOrderId!, providerPaymentId: event.providerPaymentId!, amount: event.amount!, method: event.method ?? null })
  } else if (event.kind === 'failed') {
    await recordGatewayFailure(provider.id, event.providerOrderId!, event.error)
  }
  res.json({ ok: true })
})

paymentsRouter.get('/config', async (_req, res) => {
  const g = await activeGateway()
  ok(
    res,
    g
      ? {
          enabled: true,
          provider: g.provider.id,
          keyId: g.settings.keyId,
          testMode: isTestKey(g.settings.keyId),
          checkoutScript: g.provider.checkoutScript,
          checkoutName: g.settings.checkoutName,
          orders: g.settings.orders,
          subscriptions: g.settings.subscriptions,
        }
      : { enabled: false },
  )
})

async function start(kind: 'order' | 'subscription', id: string, user: { id: string; name: string; email: string; phone: string | null }) {
  const g = await activeGateway()
  if (!g || !(kind === 'order' ? g.settings.orders : g.settings.subscriptions)) throw conflict('Online payment is not available. Please pay by UPI from your invoice.')
  const row =
    kind === 'order'
      ? await one('SELECT id, status, total_amount AS due_total, paid_amount FROM orders WHERE id = $1 AND user_id = $2', [id, user.id])
      : await one('SELECT id, status, price AS due_total, paid_amount FROM subscriptions WHERE id = $1 AND user_id = $2', [id, user.id])
  if (!row) throw notFound(kind === 'order' ? 'Order not found' : 'Meal plan not found')
  if (['CANCELLED', 'EXPIRED'].includes(row.status)) throw conflict(`This ${kind === 'order' ? 'order' : 'meal plan'} was cancelled.`)
  const due = row.due_total - row.paid_amount
  if (due <= 0) throw conflict('This is already paid.')
  if (due < 100) throw badRequest('Amount is too small to pay online.')

  // One start at a time per order / plan (row lock), so two taps at once can't open two payable gateway orders.
  // Reuse an open attempt for the same amount from the last few minutes (the customer closed the window and tapped again).
  const col = kind === 'order' ? 'order_id' : 'subscription_id'
  const table = kind === 'order' ? 'orders' : 'subscriptions'
  const attempt = await tx(async (db) => {
    await one(`SELECT id FROM ${table} WHERE id = $1 FOR UPDATE`, [id], db)
    const open = await one(
      `SELECT * FROM gateway_payments WHERE ${col} = $1 AND provider = $2 AND status = 'CREATED' AND amount = $3 AND created_at > now() - interval '20 minutes'
        ORDER BY created_at DESC LIMIT 1`,
      [id, g.provider.id, due],
      db,
    )
    if (open) return open
    const ref = id.slice(-8)
    const { providerOrderId } = await g.provider.createOrder(g.settings, {
      amount: due,
      receipt: `${kind === 'order' ? 'ORD' : 'SUB'}-${ref}-${Date.now().toString(36)}`,
      notes: { [col]: id, customer_id: user.id },
    })
    return one(
      `INSERT INTO gateway_payments (provider, user_id, ${col}, amount, provider_order_id) VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [g.provider.id, user.id, id, due, providerOrderId],
      db,
    )
  })
  // Everything the browser needs to open the provider's checkout.
  return {
    provider: g.provider.id,
    checkoutScript: g.provider.checkoutScript,
    keyId: g.settings.keyId,
    providerOrderId: attempt!.provider_order_id,
    amount: attempt!.amount,
    currency: 'INR',
    name: g.settings.checkoutName,
    description: kind === 'order' ? `Order #${id.slice(-6).toUpperCase()}` : `Meal plan #${id.slice(-6).toUpperCase()}`,
    prefill: { name: user.name, email: user.email, contact: user.phone ?? '' },
    testMode: isTestKey(g.settings.keyId),
  }
}

paymentsRouter.post('/orders/:id/start', requireUser, async (req, res) => ok(res, await start('order', req.params.id as string, req.user!)))
paymentsRouter.post('/subscriptions/:id/start', requireUser, async (req, res) => ok(res, await start('subscription', req.params.id as string, req.user!)))

paymentsRouter.post('/verify', requireUser, async (req, res) => {
  const body = parse(z.object({ provider: z.string().default('razorpay') }).passthrough(), req.body)
  const provider = PROVIDERS[body.provider]
  if (!provider) throw badRequest('Unknown payment provider')
  const s = await gatewaySettings()
  const checked = s.keySecret ? provider.verifyCheckout(s, body) : null
  if (!checked) throw badRequest('We could not confirm this payment. If money left your account, it will show here within a few minutes, or contact us.')
  const gp = await one('SELECT * FROM gateway_payments WHERE provider = $1 AND provider_order_id = $2 AND user_id = $3', [provider.id, checked.providerOrderId, req.user!.id])
  if (!gp) throw notFound('Payment not found')
  await recordGatewayPayment(provider.id, { ...checked, amount: gp.amount, method: null })
  const after = await one('SELECT status FROM gateway_payments WHERE id = $1', [gp.id])
  ok(res, { paid: after?.status === 'PAID', orderId: gp.order_id, subscriptionId: gp.subscription_id })
})

/** The customer closed the window or the payment failed in the browser: just a note, they can try again. */
paymentsRouter.post('/failed', requireUser, async (req, res) => {
  const body = parse(z.object({ provider: z.string().default('razorpay'), providerOrderId: z.string().max(100), error: z.string().max(300).nullable().optional() }), req.body)
  await query(`UPDATE gateway_payments SET error = $3 WHERE provider = $1 AND provider_order_id = $2 AND user_id = $4 AND status = 'CREATED'`, [
    body.provider,
    body.providerOrderId,
    body.error ?? 'Closed without paying',
    req.user!.id,
  ])
  ok(res, { ok: true })
})
