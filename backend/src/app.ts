import path from 'node:path'
import { fileURLToPath } from 'node:url'
import cors from 'cors'
import express from 'express'
import helmet from 'helmet'
import morgan from 'morgan'
import { config } from './config.js'
import { pool } from './db.js'
import { errorHandler, notFound } from './http.js'
import { adminRouter } from './routes/admin.js'
import { authRouter } from './routes/auth.js'
import { catalogRouter } from './routes/catalog.js'
import { customerRouter } from './routes/customer.js'
import { meRouter } from './routes/me.js'
import { notificationsRouter } from './routes/notifications.js'
import { serviceabilityRouter } from './routes/serviceability.js'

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
  app.use('/api/admin', adminRouter)
  app.use('/api', () => {
    throw notFound('No such API endpoint')
  })

  // Uploaded images
  app.use('/storage', express.static(config.uploadDir, { maxAge: '30d', immutable: true, fallthrough: false }))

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
