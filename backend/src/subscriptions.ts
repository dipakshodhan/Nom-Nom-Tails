import { query } from './db.js'
import { todayIST } from './dates.js'

/** Pauses with a restart date end on that date. Run before reading or changing subscriptions. */
export async function resumeDuePauses() {
  await query(
    `UPDATE subscriptions SET status = 'ACTIVE', paused_from = NULL, paused_until = NULL, updated_at = now()
      WHERE status = 'PAUSED' AND paused_until IS NOT NULL AND paused_until <= $1`,
    [todayIST()],
  )
}
