const DAYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'] as const

/** Today's date in India (IST, UTC+5:30) as YYYY-MM-DD. */
export function todayIST(now = Date.now()) {
  return new Date(now + 330 * 60 * 1000).toISOString().slice(0, 10)
}

/**
 * The first day a new order, or a pause or skip, can apply to. The cut-off is midnight IST: anything
 * done before 12 am counts for the next day, so tomorrow (in India) is the earliest.
 */
export function nextDeliveryDayIST(now = Date.now()) {
  return addDays(todayIST(now), 1)
}

/** Weekday name of a YYYY-MM-DD date. */
export function weekdayOf(date: string) {
  return DAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]
}

export const isoDate = /^\d{4}-\d{2}-\d{2}$/

export function isValidDate(date: string) {
  if (!isoDate.test(date)) return false
  const d = new Date(`${date}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === date
}

export function slotLabel(s: { day: string; start_time: string; end_time: string }) {
  return `${s.day} ${s.start_time}-${s.end_time}`
}

/** Whole months a subscription covers (meal plan prices are per month), at least 1. */
export function monthsBetween(start: string, end: string) {
  const days = (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000
  // Any part of a month is charged as a month, so a 45-day plan can't be booked at the one-month price.
  // Three days of slack keep calendar months (28 to 31 days, as the app picks them) at their own count.
  return Math.max(1, Math.ceil((days - 3) / 30.44))
}

/** Adds whole days to a YYYY-MM-DD date. */
export function addDays(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Days between two deliveries: 1 for daily subscriptions (sized dishes), 7 for a weekday. */
export function deliveryStep(day: string) {
  return day === 'DAILY' ? 1 : 7
}

/** True when a subscription with this delivery day delivers on the date. */
export function deliversOn(day: string, date: string) {
  return day === 'DAILY' || weekdayOf(date) === day
}

/** Dates in [from, to) that fall on the given weekday (every date for DAILY). */
export function weekdayDates(day: string, from: string, to: string) {
  const out: string[] = []
  if (day === 'DAILY') {
    for (let d = from; d < to; d = addDays(d, 1)) out.push(d)
    return out
  }
  let d = from
  while (d < to && weekdayOf(d) !== day) d = addDays(d, 1)
  for (; d < to; d = addDays(d, 7)) out.push(d)
  return out
}
