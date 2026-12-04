import { Router } from 'express'
import { query } from '../db.js'
import { badRequest, ok, parse } from '../http.js'
import { adminGatewayView, gatewaySettings, gatewaySettingsSchema, saveGatewaySettings } from '../payments/settings.js'
import { requireSuperAdmin } from './adminStaff.js'

/** Online payment gateway: keys and on/off. Super admin only (payment keys move money). */
export const adminGatewayRouter = Router()

adminGatewayRouter.get('/payment-gateway', requireSuperAdmin, async (_req, res) => {
  const recent = await query(
    `SELECT g.id, g.provider, g.order_id, g.subscription_id, g.amount, g.status, g.method, g.error, g.provider_order_id, g.provider_payment_id,
            g.created_at, g.paid_at, u.name AS customer
       FROM gateway_payments g JOIN users u ON u.id = g.user_id
      ORDER BY g.created_at DESC LIMIT 30`,
  )
  ok(res, {
    ...(await adminGatewayView()),
    recent: recent.map((r) => ({
      id: r.id,
      provider: r.provider,
      orderId: r.order_id,
      subscriptionId: r.subscription_id,
      amount: r.amount,
      status: r.status,
      method: r.method,
      error: r.error,
      providerOrderId: r.provider_order_id,
      providerPaymentId: r.provider_payment_id,
      customer: r.customer,
      createdAt: r.created_at,
      paidAt: r.paid_at,
    })),
  })
})

adminGatewayRouter.put('/payment-gateway', requireSuperAdmin, async (req, res) => {
  const input = parse(gatewaySettingsSchema, req.body)
  await saveGatewaySettings(input)
  const s = await gatewaySettings()
  if (input.enabled && (!s.keyId || !s.keySecret)) {
    await saveGatewaySettings({ ...input, enabled: false })
    throw badRequest('Add the Key ID and Key secret before switching online payments on. Saved with payments off.')
  }
  ok(res, await adminGatewayView())
})
