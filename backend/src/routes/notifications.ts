import { Router } from 'express'
import { requireUser } from '../auth.js'
import { one, query } from '../db.js'
import { ok } from '../http.js'
import { notification } from '../serializers.js'

export const notificationsRouter = Router()
notificationsRouter.use(requireUser)

notificationsRouter.get('/', async (req, res) => {
  const rows = await query('SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100', [req.user!.id])
  ok(res, rows.map(notification))
})

notificationsRouter.get('/unread-count', async (req, res) => {
  const row = await one('SELECT COUNT(*)::int AS count FROM notifications WHERE user_id = $1 AND NOT is_read', [req.user!.id])
  ok(res, { count: row.count })
})

notificationsRouter.patch('/mark-read', async (req, res) => {
  await query('UPDATE notifications SET is_read = TRUE WHERE user_id = $1 AND NOT is_read', [req.user!.id])
  ok(res, {})
})
