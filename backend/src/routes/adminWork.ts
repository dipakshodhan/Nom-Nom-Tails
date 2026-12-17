import { Router } from 'express'
import { z } from 'zod'
import { one, query } from '../db.js'
import { todayIST } from '../dates.js'
import { forbidden, ok, parse } from '../http.js'
import { daysInMonth, monthEnd, monthOf, monthStart } from '../communityFood.js'
import { dayState, linkedOn, logWork, workBetween, type DayState } from '../staffWork.js'

/**
 * A staff member's own attendance (no money: runners and kitchen staff never see pay), and work ticks that
 * are kept on the phone (pots done, kitchen weighing and bags), so those count as work for the day too.
 */
export const adminWorkRouter = Router()
const TICK_AREA = { cook: 'cf_production', kitchen: 'kitchen', pack: 'cf_packing' } as const

adminWorkRouter.post('/work', async (req, res) => {
  const { kind } = parse(z.object({ kind: z.enum(['cook', 'kitchen', 'pack']) }), req.body)
  // Only work the login's own sections can do: a cook's pot ticks, the pet food kitchen's ticks, a packer's bags.
  const u = req.user!
  if (u.role !== 'ADMIN' && !(u.staff_access as string[]).includes(TICK_AREA[kind])) throw forbidden("Your login doesn't include this work.")
  await logWork(u.id, kind)
  ok(res, { counted: true })
})

adminWorkRouter.get('/work/me', async (req, res) => {
  const s = await one('SELECT id, user_id, joined_on, left_on, linked_on FROM cf_staff WHERE user_id = $1', [req.user!.id])
  if (!s) return ok(res, { linked: false })
  const today = todayIST()
  const month = monthOf(today)
  const from = monthStart(month)
  const to = monthEnd(month)
  const [work, marks] = await Promise.all([
    workBetween([s.user_id], from, to),
    query('SELECT date, status FROM cf_attendance WHERE staff_id = $1 AND date BETWEEN $2 AND $3', [s.id, from, to]),
  ])
  const mine = work.get(s.user_id) ?? new Map()
  const mark = Object.fromEntries(marks.map((m) => [m.date, m.status]))
  const days: Record<string, DayState | 'out'> = {}
  for (let i = 1; i <= daysInMonth(month); i++) {
    const d = `${month}-${String(i).padStart(2, '0')}`
    if (d < s.joined_on || (s.left_on && d > s.left_on)) { days[d] = 'out'; continue }
    days[d] = dayState({ linked: linkedOn(s, d), date: d, today, mark: mark[d], kinds: (mine.get(d) ?? []).map((w: { kind: string }) => w.kind) })
  }
  const todayWork = (mine.get(today) ?? []).filter((w: { kind: string }) => w.kind !== 'seen')
  const firstWork = todayWork.sort((a: { firstAt: string }, b: { firstAt: string }) => a.firstAt.localeCompare(b.firstAt))[0]
  const past = Object.entries(days).filter(([d]) => d <= today)
  ok(res, {
    linked: true, month, today,
    todayCounted: ['work', 'half'].includes(days[today] as string),
    firstAt: firstWork?.firstAt ?? null, firstKind: firstWork?.kind ?? null,
    days,
    worked: past.reduce((n, [, st]) => n + (st === 'work' ? 1 : st === 'half' ? 0.5 : 0), 0),
    off: past.filter(([, st]) => st === 'off' || st === 'absent').length,
    left: Object.keys(days).filter((d) => d > today && days[d] !== 'out').length,
  })
})
