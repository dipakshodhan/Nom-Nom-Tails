import path from 'node:path'
import { fileURLToPath } from 'node:url'
import cors from 'cors'
import express from 'express'
import helmet from 'helmet'
import morgan from 'morgan'
import { config } from './config.js'
import { pool } from './db.js'
import { errorHandler, notFound } from './http.js'
import { renderInvoicePdf } from './invoices.js'
import { adminRouter } from './routes/admin.js'
import { authRouter } from './routes/auth.js'
import { catalogRouter } from './routes/catalog.js'
import { customerRouter } from './routes/customer.js'
import { meRouter } from './routes/me.js'
import { notificationsRouter } from './routes/notifications.js'
import { paymentsRouter, paymentsWebhook } from './routes/payments.js'
import { serviceabilityRouter } from './routes/serviceability.js'
import { PHOTO_DIR_NAME, publicPhotoRouter } from './routes/adminPhotos.js'

import { existsSync } from 'node:fs'

const here = path.dirname(fileURLToPath(import.meta.url))
// admin/ sits at the package root; this file runs from src/ (dev) or dist/src/ (build).
const adminDir = [path.resolve(here, '../admin'), path.resolve(here, '../../admin')].find((d) => existsSync(d))

export function createApp() {
  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', 1) // behind nginx

  app.use(
    helmet({
      // Product photos are shown on nomnomtails.in, a different site from this API.
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      contentSecurityPolicy: {
        directives: {
          'img-src': ["'self'", 'data:', 'blob:', 'https:'],
        },
      },
    }),
  )
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || config.corsOrigins.includes(origin)),
      credentials: true,
      maxAge: 86400,
    }),
  )
  // Payment gateway webhooks read the raw body to check its signature, so they come before the JSON parser.
  app.use('/api/payments/webhook', paymentsWebhook)
  app.use(express.json({ limit: '1mb' }))
  if (process.env.NODE_ENV !== 'test') app.use(morgan(config.isProd ? 'combined' : 'dev'))

  app.get('/health', async (_req, res) => {
    await pool.query('SELECT 1')
    res.json({ ok: true })
  })

  app.use('/api/auth', authRouter)
  app.use('/api/me', meRouter)
  app.use('/api', catalogRouter)
  app.use('/api', serviceabilityRouter)
  app.use('/api/customer', customerRouter)
  app.use('/api/notifications', notificationsRouter)
  app.use('/api/payments', paymentsRouter)
  app.use('/api/admin', adminRouter)
  // A delivery photo's link in the customer's WhatsApp message (long random token, 30 days).
  app.use('/api/p', publicPhotoRouter)
  app.use('/api', () => {
    throw notFound('No such API endpoint')
  })

  // Invoice PDFs, by their unguessable link (sent to the customer on WhatsApp). The paid mark is live.
  app.get('/invoices/:file', async (req, res) => {
    const token = /^([A-Za-z0-9_-]{16,64})\.pdf$/.exec(req.params.file)?.[1]
    const inv = token && (
        await pool.query(
          `SELECT i.data, COALESCE(o.paid_amount, s.paid_amount) AS paid_amount, COALESCE(o.status, s.status) AS status
             FROM invoices i LEFT JOIN orders o ON o.id = i.order_id LEFT JOIN subscriptions s ON s.id = i.subscription_id
            WHERE i.token = $1`,
          [token],
        )
      ).rows[0]
    if (!inv || inv.status === 'CANCELLED') throw notFound('Invoice not found')
    const pdf = await renderInvoicePdf(inv.data, inv.paid_amount)
    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', `inline; filename="${String(inv.data.number).replace(/[^A-Za-z0-9-]+/g, '-')}.pdf"`)
    res.setHeader('Cache-Control', 'private, no-cache')
    res.setHeader('X-Robots-Tag', 'noindex')
    res.send(pdf)
  })

  // Uploaded images
  // Photos only: even if a file that isn't one ever got in, the browser won't run it as a page.
  // Delivery photos show customers' doorsteps: never public, only through the signed-in admin API.
  app.use(`/storage/${PHOTO_DIR_NAME}`, (_req, res) => {
    res.status(404).json({ error: { message: 'Not found' } })
  })
  app.use(
    '/storage',
    (_req, res, next) => {
      res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox")
      next()
    },
    express.static(config.uploadDir, { maxAge: '30d', immutable: true, fallthrough: false, dotfiles: 'deny' }),
  )

  // Admin page
  // Admin page (also installable as an app). no-cache makes phones check for a new version on every open.
  if (adminDir) {
    app.use(
      '/admin',
      express.static(adminDir, {
        index: 'index.html',
        setHeaders: (res, file) => {
          if (/\.(html|js|css|webmanifest)$/.test(file)) res.setHeader('Cache-Control', 'no-cache')
        },
      }),
    )
  }
  app.get('/', (_req, res) => res.redirect('/admin/'))

  app.use(errorHandler)
  return app
}
