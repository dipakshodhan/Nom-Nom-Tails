import { query } from './db.js'
import { addDays, deliveryStep, nextDeliveryDayIST, todayIST, weekdayDates } from './dates.js'

/** Pauses with a restart date end on that date. Run before reading or changing subscriptions. */
export async function resumeDuePauses() {
  await query(
    `UPDATE subscriptions SET status = 'ACTIVE', paused_from = NULL, paused_until = NULL, updated_at = now()
      WHERE status = 'PAUSED' AND paused_until IS NOT NULL AND paused_until <= $1`,
    [todayIST()],
  )
}

type Plan = { delivery_day: string; start_date: string; end_date: string; skipped_dates: string[] | null; paused_from: string | null; paused_until: string | null }

/** Days the end date moves for a pause over [from, to): one delivery later for each one missed (not ones already skipped, or before the plan starts). */
function pauseShift(s: Plan, from: string, to: string) {
  const missed = weekdayDates(s.delivery_day, from > s.start_date ? from : s.start_date, to).filter((d) => !(s.skipped_dates ?? []).includes(d))
  return deliveryStep(s.delivery_day) * missed.length
}

/** Pause from tomorrow (today's meals are already cooked). An open-ended pause moves the end date only once it's resumed. */
export function pausePlan(s: Plan, until: string | null) {
  const from = nextDeliveryDayIST()
  return { status: 'PAUSED', paused_from: from as string | null, paused_until: until, end_date: until ? addDays(s.end_date, pauseShift(s, from, until)) : s.end_date }
}

/** Resume from tomorrow. A dated pause already moved the end date for the whole pause: correct it to the part used. */
export function resumePlan(s: Plan) {
  const planned = s.paused_from && s.paused_until ? pauseShift(s, s.paused_from, s.paused_until) : 0
  const actual = s.paused_from ? pauseShift(s, s.paused_from, nextDeliveryDayIST()) : 0
  return { status: 'ACTIVE', paused_from: null as string | null, paused_until: null as string | null, end_date: addDays(s.end_date, actual - planned) }
}
