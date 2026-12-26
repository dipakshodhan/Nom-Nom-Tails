import { query, type Queryable, pool } from './db.js'
import { addDays, todayIST } from './dates.js'
import { DAY_VALUE, dayState, type DayState, linkedOn, workBetween } from './staffWork.js'

/**
 * Community dog food: the bulk food feeders buy to feed community dogs. Everything is worked out
 * from the calendar (schedule rules + single-day overrides): production, packing, purchasing,
 * stock use, bills and the dashboard. Money in paise, weights in kg (2 decimals).
 */

export const r2 = (n: number) => Math.round(n * 100) / 100
export const r3 = (n: number) => Math.round(n * 1000) / 1000
const num = (v: unknown) => (v == null ? 0 : Number(v))

export const monthOf = (date: string) => date.slice(0, 7)
/** Months the books can hold (2020 to 2099): a typo like 0026-12 would otherwise loop over 2,000 years. */
export const isMonth = (m: string) => /^20\d{2}-(0[1-9]|1[0-2])$/.test(m)
export const monthStart = (m: string) => `${m}-01`
export function daysInMonth(m: string) {
  const [y, mo] = m.split('-').map(Number)
  return new Date(Date.UTC(y, mo, 0)).getUTCDate()
}
export const monthEnd = (m: string) => `${m}-${String(daysInMonth(m)).padStart(2, '0')}`
export function addMonths(m: string, n: number) {
  const [y, mo] = m.split('-').map(Number)
  const d = new Date(Date.UTC(y, mo - 1 + n, 1))
  return d.toISOString().slice(0, 7)
}
export function datesBetween(from: string, to: string) {
  const out: string[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d)
  return out
}
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000)
const weekday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay()

// ---------------------------------------------------------------- schedule

export type RuleKind = 'DAILY' | 'WEEKDAYS' | 'EVERY_N' | 'MONTH_DAYS'
export interface Rule {
  id?: string
  spot_id: string
  start_date: string
  end_date: string | null
  kind: RuleKind
  days: number[]
  every_n: number
  anchor_date: string | null
  kg: number
}

export function ruleKg(r: Rule, date: string) {
  if (date < r.start_date || (r.end_date && date > r.end_date)) return 0
  switch (r.kind) {
    case 'DAILY':
      return r.kg
    case 'WEEKDAYS':
      return r.days.includes(weekday(date)) ? r.kg : 0
    case 'EVERY_N': {
      const diff = dayDiff(r.anchor_date || r.start_date, date)
      return diff >= 0 && diff % r.every_n === 0 ? r.kg : 0
    }
    case 'MONTH_DAYS':
      return r.days.includes(Number(date.slice(8))) ? r.kg : 0
  }
}

/** Rules of one spot, sorted by start date: the newest start date on or before the day applies. */
export function scheduledKg(rules: Rule[], date: string) {
  let start = ''
  for (const r of rules) if (r.start_date <= date && r.start_date > start) start = r.start_date
  if (!start) return 0
  return r2(rules.filter((r) => r.start_date === start).reduce((n, r) => n + ruleKg(r, date), 0))
}

const ruleRow = (r: any): Rule => ({
  id: r.id,
  spot_id: r.spot_id,
  start_date: r.start_date,
  end_date: r.end_date,
  kind: r.kind,
  days: (r.days ?? []).map(Number),
  every_n: Number(r.every_n),
  anchor_date: r.anchor_date,
  kg: num(r.kg),
})

export interface Schedule {
  kg: (spotId: string, date: string) => number
  overridden: (spotId: string, date: string) => boolean
  rules: Map<string, Rule[]>
}

/** Loads every spot's rules and the overrides between from and to. */
export async function loadSchedule(from: string, to: string, db: Queryable = pool): Promise<Schedule> {
  const rules = new Map<string, Rule[]>()
  for (const r of await query('SELECT * FROM cf_patterns ORDER BY start_date, created_at', [], db)) {
    const list = rules.get(r.spot_id) ?? []
    list.push(ruleRow(r))
    rules.set(r.spot_id, list)
  }
  const overrides = new Map<string, number>()
  for (const o of await query('SELECT spot_id, date, kg FROM cf_overrides WHERE date BETWEEN $1 AND $2', [from, to], db)) {
    overrides.set(`${o.spot_id}|${o.date}`, num(o.kg))
  }
  // A switched-off spot (or bill) gets nothing from the day it was switched off; days before that keep
  // their kg for the bills. Switching back on writes 0 kg for the days it was off (see switchedBackOn).
  const today = todayIST()
  const offFrom = new Map<string, string>()
  const offRows = await query(
    `SELECT s.id, s.is_active AS s_on, s.off_from AS s_off, a.is_active AS a_on, a.off_from AS a_off
       FROM cf_spots s JOIN cf_accounts a ON a.id = s.account_id WHERE NOT s.is_active OR NOT a.is_active`,
    [],
    db,
  )
  for (const r of offRows) {
    const from = [r.s_on ? null : r.s_off ?? today, r.a_on ? null : r.a_off ?? today].filter(Boolean).sort()[0] as string
    offFrom.set(r.id, from)
  }
  return {
    rules,
    overridden: (spotId, date) => overrides.has(`${spotId}|${date}`),
    kg: (spotId, date) => {
      const off = offFrom.get(spotId)
      if (off && date >= off) return 0
      return overrides.get(`${spotId}|${date}`) ?? scheduledKg(rules.get(spotId) ?? [], date)
    },
  }
}

/**
 * A spot or bill is switched back on: the days it was off (from offFrom up to yesterday) become 0 kg on
 * the calendar, so the bills keep showing nothing delivered for them once off_from is cleared.
 */
export async function switchedBackOn(spotIds: string[], offFrom: string | null, db: Queryable = pool) {
  if (!offFrom) return
  const yesterday = addDays(todayIST(), -1)
  if (offFrom > yesterday) return
  // At most a year back: older months are closed (frozen) long before then.
  const start = offFrom < addDays(yesterday, -366) ? addDays(yesterday, -366) : offFrom
  for (const spotId of spotIds) {
    await query(
      `INSERT INTO cf_overrides (spot_id, date, kg) SELECT $1, d::date, 0 FROM generate_series($2::date, $3::date, interval '1 day') d
       ON CONFLICT (spot_id, date) DO UPDATE SET kg = 0, updated_at = now()`,
      [spotId, start, yesterday],
      db,
    )
  }
}

/** The runner of a drop: the owner's choice for that day (which may be "no runner"), else the route's usual runner. */
export function runnerOf(d: { runner_id: string | null; runner_set?: boolean } | null | undefined, routeDefault: string | null | undefined) {
  return d?.runner_set ? d.runner_id ?? null : routeDefault ?? null
}

/** Plain-words description of a set of rules, e.g. "14 kg every day" or "3 kg Mon, Wed, Fri". */
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
/** Weekdays Monday first, runs of 3 or more joined: "Mon to Fri", "on Sat & Sun", "on Mon, Wed, Fri". */
export function weekdayText(days: number[]) {
  const order = [...new Set(days)].map((d) => (d + 6) % 7).sort((a, b) => a - b) // 0 = Monday
  if (!order.length) return 'on no days'
  const name = (i: number) => WD[(i + 1) % 7]
  const runs: number[][] = []
  for (const i of order) {
    const last = runs[runs.length - 1]
    if (last && last[last.length - 1] === i - 1) last.push(i)
    else runs.push([i])
  }
  const parts = runs.flatMap((r) => (r.length >= 3 ? [`${name(r[0])} to ${name(r[r.length - 1])}`] : r.map(name)))
  if (parts.length === 1 && runs[0].length >= 3) return parts[0]
  return `on ${parts.length === 2 ? parts.join(' & ') : parts.join(', ')}`
}
export function describeRule(r: Pick<Rule, 'kind' | 'days' | 'every_n' | 'kg'>) {
  const kg = `${r2(r.kg)} kg`
  if (r.kind === 'DAILY') return r.kg ? `${kg} every day` : 'Stopped'
  if (r.kind === 'WEEKDAYS') return `${kg} ${weekdayText(r.days)}`
  if (r.kind === 'EVERY_N') return r.every_n === 2 ? `${kg} on alternate days` : `${kg} every ${r.every_n} days`
  return `${kg} on day${r.days.length === 1 ? '' : 's'} ${[...r.days].sort((a, b) => a - b).join(', ')} of the month`
}

/**
 * Guesses a schedule from a month of the sheet (used by the import): tries every day, weekdays,
 * alternate days (one or two kg amounts) and a kg per weekday, fitted on the last 14 days so it
 * carries on as the month ends. Days that differ from the guess become overrides.
 */
export function inferRules(month: string, values: number[]): Omit<Rule, 'spot_id'>[] {
  const dates = datesBetween(monthStart(month), monthEnd(month)).slice(0, values.length)
  return fitRules(dates, values, monthStart(month)).rules
}

/**
 * Fits a repeating schedule, starting on start, to a run of days (oldest first). Candidates are
 * scored on the last 14 days; the simplest one with the fewest misses wins. misses = days of the
 * last 14 the schedule gets wrong.
 */
export function fitRules(dates: string[], values: number[], start: string): { rules: Omit<Rule, 'spot_id'>[]; misses: number } {
  const all = dates.map((d, i) => ({ d, v: r2(values[i] ?? 0) }))
  const tail = all.slice(-14)
  if (!tail.some((x) => x.v > 0)) return { rules: [], misses: 0 }
  const mode = (vs: number[]) => {
    const c = new Map<number, number>()
    for (const v of vs) if (v > 0) c.set(v, (c.get(v) ?? 0) + 1)
    return [...c.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? 0
  }
  const base = { start_date: start, end_date: null, days: [] as number[], every_n: 1, anchor_date: null as string | null }
  const candidates: Omit<Rule, 'spot_id'>[][] = []
  candidates.push([{ ...base, kind: 'DAILY', kg: mode(tail.map((x) => x.v)) }])
  const days = [0, 1, 2, 3, 4, 5, 6].filter((w) => {
    const on = tail.filter((x) => weekday(x.d) === w)
    return on.length && on.filter((x) => x.v > 0).length * 2 >= on.length
  })
  if (days.length && days.length < 7) candidates.push([{ ...base, kind: 'WEEKDAYS', days, kg: mode(tail.filter((x) => days.includes(weekday(x.d))).map((x) => x.v)) }])
  for (const offset of [0, 1]) {
    const anchor = all[offset]?.d
    if (!anchor) continue
    const on = tail.filter((x) => dayDiff(anchor, x.d) % 2 === 0)
    const off = tail.filter((x) => dayDiff(anchor, x.d) % 2 !== 0)
    const a = { ...base, kind: 'EVERY_N' as const, every_n: 2, anchor_date: anchor, kg: mode(on.map((x) => x.v)) }
    candidates.push([a])
    const offKg = mode(off.map((x) => x.v))
    if (offKg > 0 && offKg !== a.kg && all[1 - offset]) candidates.push([a, { ...a, anchor_date: all[1 - offset].d, kg: offKg }])
  }
  // A kg for each weekday (e.g. 7 kg Mon to Fri and 9 kg on weekends), from the last three weeks;
  // a tie goes to the most recent week.
  const wide = all.slice(-21)
  const perDay = new Map<number, number[]>()
  for (let w = 0; w < 7; w++) {
    const vs = wide.filter((x) => weekday(x.d) === w).map((x) => x.v)
    const c = new Map<number, number>()
    for (const v of vs) c.set(v, (c.get(v) ?? 0) + 1)
    const best = Math.max(...c.values())
    const kgW = [...vs].reverse().find((v) => c.get(v) === best) ?? 0
    if (kgW > 0) perDay.set(kgW, [...(perDay.get(kgW) ?? []), w])
  }
  if (perDay.size > 1 && perDay.size <= 3) candidates.push([...perDay.entries()].map(([k, ds]) => ({ ...base, kind: ds.length === 7 ? 'DAILY' as const : 'WEEKDAYS' as const, days: ds.length === 7 ? [] : ds, kg: k })))
  // Scored as if the schedule had started with the run of days (start may be after it).
  const misses = (rules: Omit<Rule, 'spot_id'>[]) =>
    tail.filter((x) => scheduledKg(rules.map((r) => ({ ...r, start_date: all[0].d, spot_id: '' })), x.d) !== x.v).length
  let best = candidates[0]
  for (const c of candidates.slice(1)) if (misses(c) < misses(best)) best = c
  const rules = best.filter((r) => r.kg > 0)
  return { rules, misses: misses(rules) }
}

// ---------------------------------------------------------------- reference data

export interface Item { id: string; code: string; name: string; short_name: string; chicken_note: string; base_kg: number; price_paise: number; pieces_per_kg: number; sort: number; is_active: boolean; batch_kg: number | null; own_vessel: boolean; cook_note: string; recipe: { ingredient_id: string; qty: number }[] }
export interface Ingredient { id: string; name: string; unit: string; cost_paise: number; buy_days: number; track_stock: boolean; sort: number; is_active: boolean }

export async function loadItems(db: Queryable = pool) {
  const items = (await query('SELECT * FROM cf_items ORDER BY sort, name', [], db)).map((i) => ({
    ...i, base_kg: num(i.base_kg), pieces_per_kg: num(i.pieces_per_kg), batch_kg: i.batch_kg == null ? null : num(i.batch_kg), recipe: [] as Item['recipe'],
  })) as Item[]
  const byId = new Map(items.map((i) => [i.id, i]))
  for (const l of await query('SELECT * FROM cf_recipe_lines', [], db)) byId.get(l.item_id)?.recipe.push({ ingredient_id: l.ingredient_id, qty: num(l.qty) })
  return items
}
export async function loadIngredients(db: Queryable = pool) {
  return (await query('SELECT * FROM cf_ingredients ORDER BY sort, name', [], db)) as Ingredient[]
}
export async function setting<T>(key: string, fallback: T): Promise<T> {
  const row = (await query('SELECT value FROM cf_settings WHERE key = $1', [key]))[0]
  return { ...fallback, ...(row?.value ?? {}) }
}

export async function loadSpots(db: Queryable = pool) {
  return query(
    `SELECT s.*, r.name AS route_name, r.sort AS route_sort, r.default_runner_id, a.name AS account_name, a.phone AS account_phone
       FROM cf_spots s JOIN cf_accounts a ON a.id = s.account_id LEFT JOIN cf_routes r ON r.id = s.route_id
      ORDER BY r.sort NULLS LAST, r.name NULLS LAST, s.drop_order, lower(s.name)`,
    [],
    db,
  )
}

// ---------------------------------------------------------------- production

/** Ingredient amounts for kg of one item, from its base recipe. */
export function ingredientsFor(item: Item, kg: number) {
  return item.recipe.map((l) => ({ ingredient_id: l.ingredient_id, qty: (l.qty * kg) / item.base_kg }))
}

/** Kg per item and ingredient use for one day. */
export function dayUse(date: string, spots: any[], schedule: Schedule, items: Item[]) {
  const byItem = new Map<string, number>()
  for (const s of spots) {
    const kg = schedule.kg(s.id, date)
    if (kg > 0) byItem.set(s.item_id, (byItem.get(s.item_id) ?? 0) + kg)
  }
  const use = new Map<string, number>()
  for (const item of items) {
    const kg = byItem.get(item.id) ?? 0
    if (!kg) continue
    for (const l of ingredientsFor(item, kg)) use.set(l.ingredient_id, (use.get(l.ingredient_id) ?? 0) + l.qty)
  }
  return { byItem, use }
}

export async function production(date: string) {
  const [items, ingredients, spots, schedule, vessels, lock, late] = await Promise.all([
    loadItems(),
    loadIngredients(),
    loadSpots(),
    loadSchedule(date, date),
    setting('vessels', { count: 3, capacityKg: 160 }),
    query('SELECT * FROM cf_locks WHERE date = $1', [date]),
    lateChanges(date),
  ])
  const drops = spots.filter((s) => schedule.kg(s.id, date) > 0).length
  const { byItem } = dayUse(date, spots, schedule, items)
  const ingName = new Map(ingredients.map((g) => [g.id, g]))
  const total = r2([...byItem.values()].reduce((n, v) => n + v, 0))
  const combined = new Map<string, number>() // the whole day, for weighing out and buying
  const shared = new Map<string, number>() // only what goes in the shared vessels
  const alone = (i: Item) => !!i.batch_kg || i.own_vessel
  const capacityKg = Number(vessels.capacityKg) || 160
  const itemRows = items
    .filter((i) => byItem.get(i.id))
    .map((i) => {
      const kg = r2(byItem.get(i.id)!)
      const lines = ingredientsFor(i, kg).map((l) => {
        combined.set(l.ingredient_id, (combined.get(l.ingredient_id) ?? 0) + l.qty)
        if (!alone(i)) shared.set(l.ingredient_id, (shared.get(l.ingredient_id) ?? 0) + l.qty)
        return { name: ingName.get(l.ingredient_id)?.name ?? '?', unit: ingName.get(l.ingredient_id)?.unit ?? 'kg', qty: r3(l.qty) }
      })
      return { id: i.id, name: i.name, shortName: i.short_name, chickenNote: i.chicken_note, kg, pieces: i.pieces_per_kg ? Math.round(kg * i.pieces_per_kg) : null, separate: !!i.batch_kg, lines }
    })
  // Never in the shared vessels: items with a batch size (Veg Bowl), and items with a vessel of their own (Basic).
  const separate = items
    .filter((i) => alone(i) && byItem.get(i.id))
    .sort((a, b) => Number(!!a.batch_kg) - Number(!!b.batch_kg)) // vessels first, then the small batches
    .map((i) => {
      const kg = r2(byItem.get(i.id)!)
      const count = Math.ceil(kg / (i.batch_kg || capacityKg))
      const lines = ingredientsFor(i, kg / count).filter((l) => l.qty > 0).map((l) => ({ name: ingName.get(l.ingredient_id)?.name ?? '?', unit: ingName.get(l.ingredient_id)?.unit ?? 'kg', qty: r3(l.qty) }))
      return { id: i.id, name: i.name, shortName: i.short_name, vessel: !i.batch_kg, kg, count, kgEach: r2(kg / count), note: i.cook_note, lines }
    })
  const sharedItems = items.filter((i) => !alone(i) && byItem.get(i.id))
  const sharedKg = r2(sharedItems.reduce((n, i) => n + byItem.get(i.id)!, 0))
  const vesselCount = sharedKg ? Math.max(Number(vessels.count) || 1, Math.ceil(sharedKg / capacityKg)) : 0
  const ordered = ingredients.filter((g) => combined.has(g.id))
  return {
    date,
    total,
    drops,
    items: itemRows,
    dayTotal: ordered.map((g) => ({ name: g.name, unit: g.unit, qty: r3(combined.get(g.id)!) })),
    vessels: {
      count: vesselCount,
      capacityKg,
      items: sharedItems.map((i) => i.short_name),
      kgEach: vesselCount ? r2(sharedKg / vesselCount) : 0,
      lines: ordered.filter((g) => shared.has(g.id)).map((g) => ({ name: g.name, unit: g.unit, qty: r3(shared.get(g.id)! / vesselCount) })),
    },
    separate,
    locked: lock[0] ? { at: lock[0].locked_at, by: lock[0].by_name } : null,
    lateChanges: late,
  }
}

export async function lateChanges(date: string) {
  return (
    await query(
      // Only changes made after THIS day's cooking started: an open-ended change is not "late" on every later day.
      `SELECT c.*, s.name AS spot FROM cf_changes c JOIN cf_spots s ON s.id = c.spot_id JOIN cf_locks l ON l.date = $1::date
        WHERE c.late AND c.created_at > l.locked_at AND c.date_from <= $1 AND (c.date_to IS NULL OR c.date_to >= $1) ORDER BY c.created_at`,
      [date],
    )
  ).map((c) => ({ spotId: c.spot_id, spot: c.spot, summary: c.summary, at: c.created_at, by: c.by_name }))
}

// ---------------------------------------------------------------- packing and delivery

/** 26 kg in 5 kg packets → 5 × 5 kg + 1 kg loose. */
export function packets(kg: number, sizes: number[]) {
  const list = [...new Set(sizes.filter((s) => s > 0))].sort((a, b) => b - a)
  if (!list.length) return null
  let rest = r2(kg)
  const parts: { size: number; count: number }[] = []
  for (const size of list) {
    const count = Math.floor((rest + 1e-9) / size)
    if (count > 0) {
      parts.push({ size, count })
      rest = r2(rest - count * size)
    }
  }
  return { parts, loose: rest > 0 ? rest : 0 }
}

export async function packing(date: string) {
  const [items, spots, schedule, deliveries, late, runners] = await Promise.all([
    loadItems(),
    loadSpots(),
    loadSchedule(date, date),
    query('SELECT * FROM cf_deliveries WHERE date = $1', [date]),
    lateChanges(date),
    query(`SELECT id, name FROM users WHERE is_active AND (role = 'ADMIN' OR (role = 'STAFF' AND 'cf_delivery' = ANY(staff_access))) ORDER BY lower(name)`),
  ])
  const itemById = new Map(items.map((i) => [i.id, i]))
  const del = new Map(deliveries.map((d) => [d.spot_id, d]))
  const runnerName = new Map(runners.map((u) => [u.id, u.name]))
  const lateBy = new Map<string, string[]>()
  for (const c of late) lateBy.set(c.spotId, [...(lateBy.get(c.spotId) ?? []), c.summary])
  const drops = spots
    .map((s) => ({ s, kg: schedule.kg(s.id, date) }))
    .filter((x) => x.kg > 0)
    .map(({ s, kg }) => {
      const item = itemById.get(s.item_id)!
      const d = del.get(s.id)
      const runnerId = runnerOf(d, s.default_runner_id)
      return {
        spotId: s.id,
        name: s.name,
        account: s.account_name,
        area: s.area,
        phone: s.phone || s.account_phone,
        mapUrl: s.map_url,
        routeId: s.route_id,
        route: s.route_name ?? 'No route',
        dropOrder: s.drop_order,
        item: item.short_name,
        itemName: item.name,
        kg,
        packets: packets(kg, (s.packet_sizes ?? []).map(Number)),
        packingNote: s.packing_note,
        notes: s.notes,
        pieces: item.pieces_per_kg ? Math.round(kg * item.pieces_per_kg) : null,
        runnerId,
        runner: runnerId ? runnerName.get(runnerId) ?? 'Removed login' : null,
        deliveredAt: d?.delivered_at ?? null,
        deliveredBy: d?.delivered_by ?? '',
        late: lateBy.get(s.id) ?? [],
      }
    })
  return { date, drops, runners: runners.map((u) => ({ id: u.id, name: u.name })) }
}

// ---------------------------------------------------------------- bills

export interface BillLine { spotId: string; spot: string; item: string; kg: number; days: number; pricePaise: number; foodPaise: number; daily: { date: string; kg: number }[] }
export interface Bill { accountId: string; month: string; kg: number; days: number; foodPaise: number; deliveryPaise: number; gstPaise: number; totalPaise: number; lines: BillLine[]; frozen: boolean }

/** Live bills for one month from the calendar (closed months come from cf_bills instead). */
export async function liveBills(month: string, accounts: any[], spots: any[], items: Item[], schedule?: Schedule) {
  const dates = datesBetween(monthStart(month), monthEnd(month))
  const sch = schedule ?? (await loadSchedule(dates[0], dates[dates.length - 1]))
  const itemById = new Map(items.map((i) => [i.id, i]))
  const bills = new Map<string, Bill>()
  for (const a of accounts) {
    if (a.opening_month > month) continue
    const lines: BillLine[] = spots
      .filter((s) => s.account_id === a.id)
      .map((s) => {
        const daily = dates.map((d) => ({ date: d, kg: sch.kg(s.id, d) })).filter((x) => x.kg > 0)
        const kg = r2(daily.reduce((n, x) => n + x.kg, 0))
        return { spotId: s.id, spot: s.name, item: itemById.get(s.item_id)?.name ?? '', kg, days: daily.length, pricePaise: s.price_paise, foodPaise: Math.round(kg * s.price_paise), daily }
      })
      .filter((l) => l.kg > 0)
    const foodPaise = lines.reduce((n, l) => n + l.foodPaise, 0)
    const days = lines.reduce((n, l) => n + l.days, 0)
    const deliveryPaise = days * a.delivery_charge_paise
    const gstPaise = Math.round(((foodPaise + deliveryPaise) * num(a.gst_pct)) / 100)
    bills.set(a.id, {
      accountId: a.id, month, kg: r2(lines.reduce((n, l) => n + l.kg, 0)), days, foodPaise, deliveryPaise, gstPaise,
      totalPaise: foodPaise + deliveryPaise + gstPaise, lines, frozen: false,
    })
  }
  return bills
}

/** A closed month's bill as it was frozen (a cf_bills row). */
export const frozenBill = (b: any): Bill => ({
  accountId: b.account_id, month: b.month, kg: num(b.kg), days: b.days, foodPaise: b.food_paise, deliveryPaise: b.delivery_paise,
  gstPaise: b.gst_paise, totalPaise: b.total_paise, lines: b.lines, frozen: true,
})

/**
 * Bills, payments and balances for a month. Balance brought forward = opening balance + every
 * earlier month's bill − payments for those months, so unpaid money moves on by itself.
 */
export async function billsForMonth(month: string, db: Queryable = pool) {
  const [accounts, spots, items, closes, frozen, payments] = await Promise.all([
    query('SELECT * FROM cf_accounts ORDER BY lower(name)', [], db),
    loadSpots(db),
    loadItems(db),
    query('SELECT month FROM cf_month_closes', [], db),
    query('SELECT * FROM cf_bills WHERE month <= $1', [month], db),
    query('SELECT * FROM cf_payments WHERE month <= $1 ORDER BY paid_on, created_at', [month], db),
  ])
  const closed = new Set(closes.map((c) => c.month))
  const first = accounts.reduce((m, a) => (a.opening_month < m ? a.opening_month : m), month)
  const months: string[] = []
  for (let m = first; m <= month; m = addMonths(m, 1)) months.push(m)
  const openMonths = months.filter((m) => !closed.has(m))
  const schedule = openMonths.length
    ? await loadSchedule(monthStart(openMonths[0]), monthEnd(openMonths[openMonths.length - 1]), db)
    : undefined
  const perMonth = new Map<string, Map<string, Bill>>()
  for (const m of months) {
    if (closed.has(m)) {
      perMonth.set(
        m,
        new Map(
          frozen.filter((b) => b.month === m).map((b) => [b.account_id, frozenBill(b)]),
        ),
      )
    } else perMonth.set(m, await liveBills(m, accounts, spots, items, schedule))
  }
  const paid = (accountId: string, m: string) => payments.filter((p) => p.account_id === accountId && p.month === m).reduce((n, p) => n + p.amount_paise, 0)
  const rows = accounts
    .filter((a) => a.opening_month <= month)
    .map((a) => {
      let broughtForward = a.opening_balance_paise
      for (const m of months) {
        if (m >= month) break
        if (m < a.opening_month) continue
        broughtForward += (perMonth.get(m)?.get(a.id)?.totalPaise ?? 0) - paid(a.id, m)
      }
      const bill = perMonth.get(month)?.get(a.id) ?? null
      const receivedPaise = paid(a.id, month)
      const totalDuePaise = broughtForward + (bill?.totalPaise ?? 0)
      const balancePaise = totalDuePaise - receivedPaise
      const accountSpots = spots.filter((s) => s.account_id === a.id)
      const free = accountSpots.length > 0 && accountSpots.every((s) => s.price_paise === 0)
      const status =
        balancePaise < 0 ? 'CREDIT'
          : free && balancePaise === 0 ? 'FREE'
            : balancePaise === 0 ? (totalDuePaise || receivedPaise ? 'PAID' : 'NONE')
              : receivedPaise > 0 ? 'PARTIAL' : 'PENDING'
      return {
        accountId: a.id,
        name: a.name,
        phone: a.phone,
        areas: [...new Set(accountSpots.map((s) => s.area).filter(Boolean))],
        spots: accountSpots.length,
        isActive: a.is_active,
        bill,
        broughtForwardPaise: broughtForward,
        totalDuePaise,
        receivedPaise,
        balancePaise,
        status,
        payments: payments.filter((p) => p.account_id === a.id && p.month === month).map(paymentJson),
      }
    })
  return { month, closed: closed.has(month), rows }
}

export const paymentJson = (p: any) => ({ id: p.id, accountId: p.account_id, month: p.month, paidOn: p.paid_on, amountPaise: p.amount_paise, method: p.method, reference: p.reference, notes: p.notes })

const rupeeText = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const shortDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
export const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })

/** The WhatsApp reminder text for one bill, from the owner's template. */
export function reminderText(template: string, row: Awaited<ReturnType<typeof billsForMonth>>['rows'][number]) {
  const b = row.bill
  const lines = b?.lines ?? []
  const daily = lines.flatMap((l) => l.daily.map((x) => `${shortDate(x.date)}: ${r2(x.kg)} kg${lines.length > 1 ? ` (${l.spot})` : ''}`))
  const values: Record<string, string> = {
    customer: row.name,
    month: monthName(b?.month ?? ''),
    item_name: [...new Set(lines.map((l) => l.item))].join(', '),
    delivery_area: row.areas.join(', '),
    total_kgs: String(b?.kg ?? 0),
    price_per_kg: [...new Set(lines.map((l) => rupeeText(l.pricePaise)))].join(', '),
    food_charges: rupeeText(b?.foodPaise ?? 0),
    // Days, not drops: two spots fed on the same day are one day for the customer.
    delivery_days: String(new Set(lines.flatMap((l) => l.daily.map((x) => x.date))).size),
    delivery_charges: rupeeText(b?.deliveryPaise ?? 0),
    balance_brought_forward: rupeeText(row.broughtForwardPaise),
    current_month_due: rupeeText(b?.totalPaise ?? 0),
    total_due: rupeeText(row.totalDuePaise),
    payment_received: rupeeText(row.receivedPaise),
    remaining_balance: rupeeText(row.balancePaise),
    daily_breakdown: daily.join('\n') || 'No deliveries',
  }
  return template.replace(/\{(\w+)\}/g, (all, k) => values[k] ?? all)
}

// ---------------------------------------------------------------- stock and purchasing

export async function stockAndNeeds(today = todayIST()) {
  const [ingredients, items, spots, counts, purchases] = await Promise.all([
    loadIngredients(),
    loadItems(),
    loadSpots(),
    query('SELECT DISTINCT ON (ingredient_id) * FROM cf_stock_counts WHERE counted_on <= $1 ORDER BY ingredient_id, counted_on DESC', [today]),
    query('SELECT ingredient_id, bought_on, qty FROM cf_purchases WHERE bought_on <= $1', [today]),
  ])
  const maxBuy = Math.max(1, ...ingredients.map((g) => g.buy_days))
  const firstPurchase = purchases.reduce((m, p) => (!m || p.bought_on < m ? p.bought_on : m), '' as string)
  const countDates = counts.map((c) => addDays(c.counted_on, 1))
  const earliest = [firstPurchase, ...countDates].filter(Boolean).sort()[0] ?? today
  const from = [earliest, addDays(today, -7)].sort()[0]
  const schedule = await loadSchedule(from, addDays(today, maxBuy))
  const useOn = new Map<string, Map<string, number>>()
  const use = (d: string) => {
    if (!useOn.has(d)) useOn.set(d, dayUse(d, spots, schedule, items).use)
    return useOn.get(d)!
  }
  return ingredients
    .filter((g) => g.is_active)
    .map((g) => {
      const count = counts.find((c) => c.ingredient_id === g.id)
      const mine = purchases.filter((p) => p.ingredient_id === g.id)
      const start: string | null = count ? addDays(count.counted_on, 1) : mine.map((p) => p.bought_on).sort()[0] ?? null
      let onHand: number | null = null
      if (g.track_stock && start) {
        onHand = count ? num(count.qty) : 0
        onHand += mine.filter((p) => p.bought_on >= start).reduce((n, p) => n + num(p.qty), 0)
        for (const d of datesBetween(start, today)) onHand -= use(d).get(g.id) ?? 0
      }
      const lastWeek = datesBetween(addDays(today, -6), today).reduce((n, d) => n + (use(d).get(g.id) ?? 0), 0) / 7
      const needDates = g.buy_days ? datesBetween(addDays(today, 1), addDays(today, g.buy_days)) : []
      const need = needDates.reduce((n, d) => n + (use(d).get(g.id) ?? 0), 0)
      return {
        id: g.id,
        name: g.name,
        unit: g.unit,
        trackStock: g.track_stock,
        buyDays: g.buy_days,
        needFrom: needDates[0] ?? null,
        needTo: needDates[needDates.length - 1] ?? null,
        need: r3(need),
        onHand: onHand == null ? null : r3(onHand),
        toBuy: g.buy_days ? r3(Math.max(0, need - Math.max(0, onHand ?? 0))) : 0,
        usePerDay: r3(lastWeek),
        lastsDays: onHand != null && lastWeek > 0 ? Math.round((Math.max(0, onHand) / lastWeek) * 10) / 10 : null,
      }
    })
}

// ---------------------------------------------------------------- payroll

export async function payroll(month: string, today = todayIST()) {
  const from = monthStart(month)
  const to = monthEnd(month)
  const [staff, marksRows, pays] = await Promise.all([
    query(
      `SELECT s.*, u.name AS login_name, u.email AS login_email, u.is_active AS login_active FROM cf_staff s LEFT JOIN users u ON u.id = s.user_id
       WHERE s.joined_on <= $2 AND (s.left_on IS NULL OR s.left_on >= $1) ORDER BY s.sort, lower(s.name)`,
      [from, to],
    ),
    query('SELECT * FROM cf_attendance WHERE date BETWEEN $1 AND $2', [from, to]),
    query('SELECT * FROM cf_staff_payments WHERE month = $1 ORDER BY paid_on', [month]),
  ])
  const finals = await query('SELECT * FROM cf_staff_final_pay WHERE month = $1', [month])
  const work = await workBetween(staff.filter((s) => s.user_id).map((s) => s.user_id), from, to)
  const dim = daysInMonth(month)
  const rows = staff.map((s) => {
    const first = s.joined_on > from ? s.joined_on : from
    const last = s.left_on && s.left_on < to ? s.left_on : to
    const linked = !!s.user_id
    const marks: Record<string, string> = Object.fromEntries(marksRows.filter((a) => a.staff_id === s.id).map((a) => [a.date, a.status]))
    const mine = work.get(s.user_id) ?? new Map()
    const range = datesBetween(first, last)
    // Per day: state, whether the owner set it, and the kinds of work the login did (for the icons).
    const days: Record<string, { st: DayState; own: boolean; kinds: string[] }> = {}
    for (const d of range) {
      const kinds = [...new Set<string>((mine.get(d) ?? []).map((w: { kind: string }) => w.kind))]
      days[d] = { st: dayState({ linked: linkedOn(s, d), date: d, today, mark: marks[d], kinds }), own: !!marks[d], kinds: kinds.filter((k) => k !== 'seen') }
    }
    const soFar = range.filter((d) => d <= today)
    const count = (st: DayState) => soFar.filter((d) => days[d].st === st).length
    const workedSoFar = soFar.reduce((n, d) => n + DAY_VALUE[days[d].st], 0)
    // The month's pay if the rest goes the same way: unlinked staff count later days as worked (as before);
    // linked staff at the rate they worked so far (finished months: exactly what they worked).
    const future = range.length - soFar.length
    const done = soFar.filter((d) => days[d].st !== 'wait').length
    const workedMonth = linked ? workedSoFar + (done ? (future + soFar.length - done) * (workedSoFar / done) : 0) : workedSoFar + future
    const daily = s.salary_paise / dim
    const paid = pays.filter((p) => p.staff_id === s.id)
    const paidPaise = paid.reduce((n, p) => n + p.amount_paise, 0)
    const earnedPaise = Math.round(daily * workedSoFar)
    const monthPaise = Math.round(daily * workedMonth)
    // The owner's final pay for the month replaces the app's figure (which is only a suggestion).
    const final = finals.find((f) => f.staff_id === s.id)
    const finalPaise: number | null = final ? final.amount_paise : null
    return {
      id: s.id, name: s.name, role: s.role, phone: s.phone, salaryPaise: s.salary_paise, joinedOn: s.joined_on, leftOn: s.left_on,
      userId: s.user_id ?? null, linkedOn: s.linked_on ?? null, login: linked ? { name: s.login_name, email: s.login_email, active: s.login_active } : null,
      marks, days, dailyPaise: Math.round(daily),
      absences: count('off') + count('absent') + count('half') * 0.5, offDays: count('off') + count('absent'), halfDays: count('half'), toCheck: count('check'),
      workedSoFar, earnedPaise, appMonthPaise: monthPaise, monthPaise: finalPaise ?? monthPaise, finalPaise, finalNote: final?.notes ?? '',
      paidPaise, toPayPaise: (finalPaise ?? earnedPaise) - paidPaise,
      payments: paid.map((p) => ({ id: p.id, paidOn: p.paid_on, amountPaise: p.amount_paise, kind: p.kind, notes: p.notes })),
    }
  })
  return { month, days: dim, today, rows, totalPaise: rows.reduce((n, r) => n + r.monthPaise, 0) }
}
