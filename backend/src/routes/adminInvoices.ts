import { Router } from 'express'
import { z } from 'zod'
import { communityMealSettings } from '../community.js'
import { one, query, tx } from '../db.js'
import { notFound, ok, parse } from '../http.js'
import { invoiceSettings, invoiceSettingsSchema, issueInvoice, renderInvoicePdf, sampleInvoice, whatsappText, type InvoiceData } from '../invoices.js'
import { rupeePrice } from '../money.js'
import { notifyAdmins, rupeesText } from '../notify.js'
import { invoiceUrl } from '../serializers.js'

/**
 * Invoices and their settings, plus the "Feed a community dog" price. Mounted inside adminRouter.
 * Settings are owner-only; creating and sending an order's invoice is also open to Orders staff
 * (see STAFF_ROUTES in adminStaff.ts).
 */
export const adminInvoicesRouter = Router()

async function saveSetting(key: string, value: unknown) {
  await query(
    `INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key, JSON.stringify(value)],
  )
}

adminInvoicesRouter.get('/invoice-settings', async (_req, res) => {
  ok(res, await invoiceSettings())
})

adminInvoicesRouter.put('/invoice-settings', async (req, res) => {
  const value = parse(invoiceSettingsSchema, req.body)
  await saveSetting('invoice', value)
  ok(res, value)
})

/** A sample invoice with the current settings, to check the layout. */
adminInvoicesRouter.get('/invoice-settings/preview.pdf', async (_req, res) => {
  const pdf = await renderInvoicePdf(await sampleInvoice(), 0)
  res.setHeader('Content-Type', 'application/pdf')
  res.setHeader('Content-Disposition', 'inline; filename="invoice-preview.pdf"')
  res.send(pdf)
})

adminInvoicesRouter.get('/community-meal', async (_req, res) => {
  ok(res, await communityMealSettings())
})

adminInvoicesRouter.put('/community-meal', async (req, res) => {
  const value = parse(
    z.object({
      enabled: z.boolean(),
      price: rupeePrice(100000).refine((v) => v >= 100, 'At least ₹1 a meal'),
      monthlyGoal: z.number().int().min(1).max(10_000_000).optional(),
    }),
    req.body,
  )
  // Older admin builds send no goal: keep the one saved.
  const saved = { ...value, monthlyGoal: value.monthlyGoal ?? (await communityMealSettings()).monthlyGoal }
  await saveSetting('community_meal', saved)
  ok(res, saved)
})

/** What the admin app needs to send an invoice: number, PDF link and a ready WhatsApp message. */
async function invoiceJson(inv: any) {
  const o = await one(
    `SELECT o.total_amount, o.paid_amount, o.address, u.name, u.phone FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = $1`,
    [inv.order_id],
  )
  const data = inv.data as InvoiceData
  const url = invoiceUrl(inv.token)
  const due = Math.max(0, data.total - o.paid_amount)
  const first = String(o.address?.fullName || o.name || '').split(' ')[0] || 'there'
  return {
    number: inv.number,
    url,
    date: data.date,
    total: data.total,
    due,
    gst: data.gst,
    upiId: data.upi.id,
    phone: o.address?.phone || o.phone || '',
    whatsappText: whatsappText(data, url, due, first),
    sentAt: inv.sent_at,
    updatedAt: inv.updated_at,
    /** The order total changed after the invoice was made: refresh it before sending. */
    outdated: data.total !== o.total_amount,
  }
}

adminInvoicesRouter.get('/orders/:id/invoice', async (req, res) => {
  const inv = await one('SELECT * FROM invoices WHERE order_id = $1', [req.params.id])
  if (!inv) throw notFound('This order has no invoice yet.')
  ok(res, await invoiceJson(inv))
})

/** Creates the order's invoice, or refreshes it with the same number. */
adminInvoicesRouter.post('/orders/:id/invoice', async (req, res) => {
  const inv = await tx((db) => issueInvoice(req.params.id, db))
  ok(res, await invoiceJson(inv), 201)
})

/** Notes that the invoice was sent to the customer (the admin tapped Send on WhatsApp). */
adminInvoicesRouter.post('/orders/:id/invoice/sent', async (req, res) => {
  const inv = await one('UPDATE invoices SET sent_at = now() WHERE order_id = $1 RETURNING *', [req.params.id])
  if (!inv) throw notFound('This order has no invoice yet.')
  const json = await invoiceJson(inv)
  const o = await one('SELECT o.user_id, u.name FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = $1', [req.params.id])
  await notifyAdmins({
    type: 'INVOICE_SENT',
    title: `Invoice sent · ${o.name}`,
    body: `${inv.number} · ${json.due ? `${rupeesText(json.due)} to collect` : 'paid'}`,
    orderId: req.params.id,
    customerId: o.user_id,
    actorId: req.user!.id,
  })
  ok(res, json)
})
