import { query, type Queryable, pool } from './db.js'
import { addDays, todayIST } from './dates.js'
import {
  addMonths, datesBetween, describeRule, fitRules, loadItems, loadSchedule, loadSpots, monthEnd, monthName, monthOf, monthStart, r2, scheduledKg, type Rule,
} from './communityFood.js'

/**
 * Getting next month ready. Schedules have no end date, so next month fills itself in from every
 * spot's usual pattern. Days changed one at a time (calendar edits, sheet syncs) don't carry over,
 * so this compares how this month ends (its last three weeks, day changes included) with what next
 * month has now, and suggests a schedule from the 1st for the spots where they differ.
 */

/** cf_settings key: the month being got ready, spots the owner chose to keep as planned, and when it was marked ready. */
export const NEW_MONTH_KEY = 'new_month'
export interface NewMonthState { month: string; kept: Record<string, string>; readyAt: string | null }

type Fitted = Omit<Rule, 'spot_id'>
export interface NewMonthSpot {
  spotId: string
  name: string
  meta: string
  status: 'look' | 'same' | 'none'
  reason: string
  /** Kg Mon..Sun: the last week of this month, and the first week of next month as it stands. */
  nowWeek: number[]
  planWeek: number[]
  /** Planned now, in words (e.g. "5 kg every day"). */
  planText: string
  suggestion: { action: 'schedule' | 'stop'; text: string; rules: Fitted[] } | null
  /** The schedule doesn't explain this month's end well (many one-off days): check by hand. */
  irregular: boolean
  kept: boolean
}

const weekday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay()
/** Kg by weekday, Monday first. */
const byWeekday = (dates: string[], kg: (d: string) => number) => {
  const out = [0, 0, 0, 0, 0, 0, 0]
  for (const d of dates) out[(weekday(d) + 6) % 7] = kg(d)
  return out
}
const fmtDay = (d: string) => `${Number(d.slice(8))} ${new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' })}`
const firstDay = (r: Fitted) => (r.kind === 'WEEKDAYS' ? Math.min(...r.days.map((d) => (d + 6) % 7)) : -1)
const describe = (rules: Fitted[]) => (rules.length ? [...rules].sort((a, b) => firstDay(a) - firstDay(b)).map((r) => describeRule(r)).join(' + ') : 'Nothing')

/** The month to get ready: always next month. */
export const nextMonth = () => addMonths(monthOf(todayIST()), 1)

export async function newMonthState(month: string, db: Queryable = pool): Promise<NewMonthState> {
  const row = (await query('SELECT value FROM cf_settings WHERE key = $1', [NEW_MONTH_KEY], db))[0]
  const v = row?.value
  return v && v.month === month ? { month, kept: v.kept ?? {}, readyAt: v.readyAt ?? null } : { month, kept: {}, readyAt: null }
}
export async function saveNewMonthState(s: NewMonthState, db: Queryable = pool) {
  await query('INSERT INTO cf_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [NEW_MONTH_KEY, JSON.stringify(s)], db)
}

/** A short fingerprint of a spot's comparison, so "keep as planned" stops counting once something changes. */
const sign = (now: number[], plan: number[]) => `${now.join(',')}|${plan.join(',')}`

export async function newMonthCheck(month: string, db: Queryable = pool) {
  const start = monthStart(month)
  const end = monthEnd(month)
  const prev = addMonths(month, -1)
  const windowDates = datesBetween(addDays(start, -21), addDays(start, -1))
  const monthDates = datesBetween(start, end)
  const [spots, items, schedule, state, offAccounts] = await Promise.all([
    loadSpots(db),
    loadItems(db),
    loadSchedule(windowDates[0], end, db),
    newMonthState(month, db),
    query('SELECT id FROM cf_accounts WHERE NOT is_active', [], db),
  ])
  const itemName = new Map(items.map((i) => [i.id, i.short_name || i.name]))
  const accountOff = new Set(offAccounts.map((a) => a.id))
  const prevName = monthName(prev).split(' ')[0]
  const name = monthName(month).split(' ')[0]
  const out: NewMonthSpot[] = []
  let switchedOff = 0
  for (const s of spots) {
    if (!s.is_active || accountOff.has(s.account_id)) { switchedOff++; continue }
    const rules = schedule.rules.get(s.id) ?? []
    const recent = windowDates.map((d) => schedule.kg(s.id, d))
    const plan = monthDates.map((d) => scheduledKg(rules, d))
    const last14 = recent.slice(-14)
    // No food in the last week counts as stopped (a once-a-week drop still shows up in it).
    const drops = recent.slice(-7).some((v) => v > 0) ? last14.filter((v) => v > 0).length : 0
    const fit = drops >= 2 ? fitRules(windowDates, recent, start) : { rules: [] as Fitted[], misses: 0 }
    const projected = monthDates.map((d) => scheduledKg(fit.rules.map((r) => ({ ...r, spot_id: '' })), d))
    const planned = plan.some((v) => v > 0)
    const nowWeek = byWeekday(windowDates.slice(-7), (d) => schedule.kg(s.id, d))
    const planWeek = byWeekday(monthDates.slice(0, 7), (d) => scheduledKg(rules, d))
    // The schedule in force on the 1st (or the first one that starts later in the month).
    const starts = [...new Set(rules.map((r) => r.start_date))].sort()
    const planStart = starts.filter((x) => x <= start).pop() ?? starts.find((x) => x <= end)
    const planRules = rules.filter((r) => r.start_date === planStart)
    const base = {
      spotId: s.id,
      name: s.name,
      meta: [itemName.get(s.item_id), s.route_name, s.area].filter(Boolean).join(' · '),
      nowWeek,
      planWeek,
      planText: planned ? describe(planRules.filter((r) => r.kg > 0)) : 'Nothing',
      irregular: false,
      kept: false,
    }
    let spot: NewMonthSpot
    if (rules.some((r) => r.start_date >= start)) {
      // The owner already set a schedule from the 1st or later: that is their plan, leave it alone.
      spot = { ...base, status: planned ? 'same' : 'none', reason: '', suggestion: null }
    } else if (drops < 2) {
      // No regular food at the end of this month: a one-off day or nothing at all.
      const lastFed = [...windowDates].reverse().find((d) => schedule.kg(s.id, d) > 0)
      spot = planned
        ? { ...base, status: 'look', reason: lastFed ? `No food since ${fmtDay(addDays(lastFed, 1))}` : `No food in the last 3 weeks of ${prevName}`, suggestion: { action: 'stop', text: `Stop from 1 ${name.slice(0, 3)}`, rules: [] } }
        : { ...base, status: last14.some((v) => v > 0) ? 'same' : 'none', reason: '', suggestion: null }
    } else if (projected.every((v, i) => r2(v) === r2(plan[i]))) {
      spot = { ...base, status: 'same', reason: '', suggestion: null }
    } else {
      const reason = !planned ? `Nothing planned for ${name} yet`
        : windowDates.some((d) => schedule.overridden(s.id, d)) ? `Changed day by day in ${prevName}`
          : `${prevName} ends on a different pattern`
      spot = { ...base, status: 'look', reason, irregular: fit.misses > 4, suggestion: { action: 'schedule', text: `Carry on: ${describe(fit.rules)}`, rules: [...fit.rules].sort((a, b) => firstDay(a) - firstDay(b)) } }
    }
    if (spot.status === 'look' && state.kept[s.id] === sign(recent, plan)) spot = { ...spot, status: 'same', kept: true }
    out.push(spot)
  }
  const total = monthDates.reduce((n, d) => n + spots.reduce((m, s) => m + schedule.kg(s.id, d), 0), 0)
  const customers = spots.filter((s) => monthDates.some((d) => schedule.kg(s.id, d) > 0)).length
  const look = out.filter((x) => x.status === 'look')
  return {
    month,
    prevMonth: prev,
    start,
    readyAt: state.readyAt,
    plannedKg: r2(total),
    customers,
    look,
    same: out.filter((x) => x.status === 'same'),
    none: out.filter((x) => x.status === 'none'),
    switchedOff,
    /** For "keep as planned": the fingerprint stored per spot. */
    signs: Object.fromEntries(
      spots.map((s) => [s.id, sign(windowDates.map((d) => schedule.kg(s.id, d)), monthDates.map((d) => scheduledKg(schedule.rules.get(s.id) ?? [], d)))]),
    ) as Record<string, string>,
  }
}

/** Short version for the Calendar banner. */
export async function newMonthBanner(db: Queryable = pool) {
  const month = nextMonth()
  const c = await newMonthCheck(month, db)
  return { month, look: c.look.length, ready: !!c.readyAt && !c.look.length }
}

