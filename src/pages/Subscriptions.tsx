import { GiBowlOfRice } from 'react-icons/gi'
import { useEffect, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { FiCalendar, FiCheck, FiPause, FiPlay, FiRepeat, FiRotateCcw, FiSkipForward, FiX } from 'react-icons/fi'
import UnpaidPlans from '../components/UnpaidPlans'
import PayOnlineButton from '../components/PayOnlineButton'
import PageHeader from '../components/PageHeader'
import Toggle from '../components/Toggle'
import { useAuth } from '../context/AuthContext'
import { ApiError, MealPlansApi, SubscriptionsApi } from '../lib/api'
import { rupees } from '../lib/sizing'
import type { Day, MealPlan, Subscription, SubscriptionChange } from '../types'
import EmptyArt from '../components/EmptyArt'

const subscriptionsApi = new SubscriptionsApi()
const mealPlansApi = new MealPlansApi()

const WEEKDAYS: Day[] = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY']
const JS_DAYS: Day[] = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY']
const dayName = (d: Day) => d.charAt(0) + d.slice(1).toLowerCase()
/** Daily plans (sized dishes) deliver every day; meal plans on one weekday. */
const isDaily = (s: Subscription) => s.deliveryDay === 'DAILY'

/** YYYY-MM-DD in India, where the kitchen is. */
function todayIST() {
  return new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10)
}
function addDays(date: string, n: number) {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const weekdayOf = (date: string) => JS_DAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]
const fmt = (date: string, withDay = false) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', {
    ...(withDay ? { weekday: 'short' } : {}),
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })

/** The next few delivery dates from tomorrow, marked skipped or paused. */
function upcoming(s: Subscription, count = 4) {
  if (!s.deliveryDay || !s.endDate || !s.startDate) return []
  const daily = isDaily(s)
  let d = addDays(todayIST(), 1)
  if (s.startDate > d) d = s.startDate
  while (!daily && weekdayOf(d) !== s.deliveryDay) d = addDays(d, 1)
  const out: { date: string; state: 'on' | 'skipped' | 'paused' }[] = []
  for (; d <= s.endDate && out.length < count; d = addDays(d, daily ? 1 : 7)) {
    const paused = s.status === 'PAUSED' && !!s.pausedFrom && d >= s.pausedFrom && (!s.pausedUntil || d < s.pausedUntil)
    out.push({ date: d, state: paused ? 'paused' : s.skippedDates?.includes(d) ? 'skipped' : 'on' })
  }
  return out
}

// A paused plan stays here even past its end date: an open-ended pause only moves the end date on resume.
const isLive = (s: Subscription) => s.status === 'PAUSED' || (s.status === 'ACTIVE' && !!s.endDate && s.endDate > todayIST())

/** Self-serve subscription controls: pause, skip a week, change plan or day, auto-renewal. */
export default function Subscriptions() {
  const navigate = useNavigate()
  const { token } = useAuth()
  const [subs, setSubs] = useState<Subscription[] | null>(null)
  const [plans, setPlans] = useState<MealPlan[]>([])
  const [error, setError] = useState('')

  useEffect(() => {
    if (!token) {
      navigate('/login', { replace: true, state: { from: '/subscriptions' } })
      return
    }
    subscriptionsApi
      .listMine(token)
      .then(setSubs)
      .catch(() => {
        setSubs([])
        setError('Could not load your meal plans.')
      })
    mealPlansApi
      .list()
      .then((l) => setPlans(l.filter((p) => p.isActive)))
      .catch(() => {})
  }, [token, navigate])

  const pending = subs?.filter((s) => s.status === 'PENDING') ?? []
  // After paying online the plan shows as confirmed (the server already started it).
  const reload = () => {
    if (token) subscriptionsApi.listMine(token).then(setSubs).catch(() => {})
  }
  const cancel = async (s: Subscription) => {
    if (!token || !window.confirm('Cancel this plan? Nothing is due once it’s cancelled.')) return
    try {
      await subscriptionsApi.cancel(token, s.id)
      reload()
    } catch (e) {
      window.alert(e instanceof Error ? e.message : 'Could not cancel. Please message us on WhatsApp.')
    }
  }
  const live = subs?.filter(isLive) ?? []
  const past = subs?.filter((s) => !isLive(s) && s.status !== 'PENDING') ?? []

  return (
    <div className="min-h-screen bg-gray-50">
      <PageHeader title="My meal plans" eyebrow="Subscribe & save" sub="Pause, skip or change any day." />
      <div className="max-w-lg mx-auto px-4 py-4 flex flex-col gap-4">
        {subs && token && <UnpaidPlans subs={subs} onPaid={reload} />}
        {pending.map((s) => (
          <div key={s.id} className="bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm p-4 border border-amber-100 animate-page-in">
            <div className="flex items-start justify-between gap-3">
              <p className="font-bold text-gray-900 leading-tight">{s.mealPlanName ?? 'Meal plan'}</p>
              <span className="shrink-0 text-xs font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-full px-2.5 py-0.5">
                Awaiting payment
              </span>
            </div>
            <p className="text-xs text-gray-500 mt-1">
              {s.startDate ? `From ${fmt(s.startDate)}` : ''}
              {s.endDate ? ` to ${fmt(s.endDate)}` : ''}
            </p>
            <p className="text-sm text-gray-600 mt-2">
              We’ll WhatsApp you the invoice with a UPI QR code. Your plan is confirmed as soon as it’s paid. If it’s paid after the start
              day, we move the plan so you don’t lose a day.
            </p>
            <PayOnlineButton
              kind="subscription"
              id={s.id}
              amount={(s.settlement?.totalAmount ?? s.price ?? 0) - (s.settlement?.paidAmount ?? 0)}
              onPaid={reload}
              className="mt-3"
            />
            {!s.settlement?.paidAmount && (
              <button onClick={() => cancel(s)} className="block text-xs font-semibold text-gray-500 underline mt-3">
                Cancel this plan
              </button>
            )}
          </div>
        ))}
        {subs === null ? (
          <div className="h-64 rounded-3xl skeleton-shimmer" />
        ) : live.length === 0 ? (
          pending.length > 0 ? null : (
          <div className="text-center py-14">
            <EmptyArt />
            <p className="font-bold text-gray-800">{error || 'No active meal plan'}</p>
            <p className="text-sm text-gray-500 mt-1 mb-5">Pick a daily meal for your furbaby on My Pet.</p>
            <button onClick={() => navigate('/premium')} className="bg-cocoa text-white font-bold px-6 py-3 rounded-2xl">
              Go to My Pet
            </button>
          </div>
          )
        ) : (
          live.map((s) => (
            <SubscriptionCard
              key={s.id}
              sub={s}
              plans={plans}
              onChange={async (change) => {
                const updated = await subscriptionsApi.update(token!, s.id, change)
                setSubs((list) => list?.map((x) => (x.id === s.id ? { ...x, ...updated } : x)) ?? null)
              }}
            />
          ))
        )}
        {past.length > 0 && (
          <div>
            <p className="brand-label text-[11px] text-gray-400 mb-2 mt-2">Past plans</p>
            {past.map((s) => (
              <div key={s.id} className="bg-white rounded-2xl px-4 py-3 mb-2 flex items-center justify-between text-sm">
                <span className="text-gray-700 font-semibold truncate">{s.mealPlanName ?? 'Meal plan'}</span>
                <span className="text-xs text-gray-400 shrink-0 ml-2">
                  {s.status === 'CANCELLED' ? 'Cancelled' : 'Ended'}
                  {s.endDate ? ` · ${fmt(s.endDate)}` : ''}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

type Panel = null | 'pause' | 'plan' | 'day'

function SubscriptionCard({ sub, plans, onChange }: { sub: Subscription; plans: MealPlan[]; onChange: (c: SubscriptionChange) => Promise<void> }) {
  const [panel, setPanel] = useState<Panel>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const paused = sub.status === 'PAUSED'
  const next = upcoming(sub)
  const plan = plans.find((p) => p.id === sub.mealPlanId)
  const daily = isDaily(sub)
  const unit = daily ? 'day' : 'week'

  const run = async (key: string, change: SubscriptionChange, done: string) => {
    setBusy(key)
    setMessage(null)
    try {
      await onChange(change)
      setMessage({ ok: true, text: done })
      setPanel(null)
    } catch (e) {
      setMessage({ ok: false, text: e instanceof ApiError ? e.message : 'Something went wrong. Please try again.' })
    } finally {
      setBusy(null)
    }
  }

  const tomorrow = addDays(todayIST(), 1)
  const pauseOptions: { label: string; resumeOn: string | null }[] = [
    { label: '1 week', resumeOn: addDays(tomorrow, 7) },
    { label: '2 weeks', resumeOn: addDays(tomorrow, 14) },
    { label: '1 month', resumeOn: addDays(tomorrow, 28) },
    { label: 'Until I resume', resumeOn: null },
  ]

  return (
    <div className="bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm overflow-hidden">
      <div className="flex items-start gap-3 p-4 pb-3">
        {plan?.imageUrl ? (
          <img src={plan.imageUrl} alt="" className="w-14 h-14 rounded-2xl object-cover shrink-0" />
        ) : (
          <div className="w-14 h-14 rounded-2xl bg-orange-100 flex items-center justify-center text-2xl shrink-0"><GiBowlOfRice size={28} className="text-orange-700" aria-hidden /></div>
        )}
        <div className="flex-1 min-w-0">
          <p className="font-display text-lg leading-tight text-gray-900">{sub.mealPlanName ?? plan?.name ?? 'Meal plan'}</p>
          {sub.portion && (
            <p className="text-xs text-gray-500 mt-0.5">
              {sub.portion.mealsPerDay} meal{sub.portion.mealsPerDay === 1 ? "" : "s"} of {Math.round(sub.portion.mealGrams)} g a day
            </p>
          )}
          <p className="text-xs text-gray-500 mt-0.5">
            {daily ? `Every day · ${sub.term === 'WEEK' ? 'weekly' : sub.term === 'QUARTER' ? 'quarterly' : 'monthly'} plan` : sub.deliveryDay ? `Every ${dayName(sub.deliveryDay as Day)}` : 'Weekly'}
            {sub.endDate ? ` · until ${fmt(sub.endDate)}` : ''}
            {typeof sub.price === 'number' ? ` · ₹${rupees(sub.price)}` : ''}
          </p>
        </div>
        <span
          className={`shrink-0 text-[11px] font-bold px-2.5 py-1 rounded-full ${
            paused ? 'bg-amber-100 text-amber-700' : 'bg-green-100 text-green-700'
          }`}
        >
          {paused ? 'Paused' : 'Active'}
        </span>
      </div>

      {paused && (
        <div className="mx-4 mb-3 flex items-center gap-3 bg-amber-50 border border-amber-100 rounded-2xl px-3 py-2.5">
          <FiPause className="text-amber-600 shrink-0" />
          <p className="text-xs text-amber-800 flex-1">
            {sub.pausedUntil ? `Paused until ${fmt(sub.pausedUntil, true)}. Restarts by itself.` : 'Paused until you resume.'}
          </p>
          <button
            onClick={() => run('resume', { action: 'resume' }, 'Resumed. Deliveries restart tomorrow.')}
            disabled={!!busy}
            className="shrink-0 flex items-center gap-1 bg-cocoa text-white text-xs font-bold px-3 py-1.5 rounded-full"
          >
            {busy === 'resume' ? <span className="loading loading-spinner loading-xs" /> : <FiPlay size={12} />} Resume
          </button>
        </div>
      )}

      {next.length > 0 && (
        <div className="px-4 pb-3">
          <p className="brand-label text-[11px] text-gray-400 mb-2">Next deliveries</p>
          <div className="flex flex-col gap-1.5">
            {next.map(({ date, state }) => (
              <div
                key={date}
                className={`flex items-center gap-3 rounded-xl px-3 py-2 ${state === 'on' ? 'bg-orange-50' : 'bg-gray-50'}`}
              >
                <FiCalendar size={14} className={state === 'on' ? 'text-orange-700' : 'text-gray-300'} />
                <span className={`text-sm flex-1 ${state === 'on' ? 'text-gray-800 font-semibold' : 'text-gray-400 line-through'}`}>
                  {fmt(date, true)}
                </span>
                {state === 'paused' ? (
                  <span className="text-[11px] text-gray-400">Paused</span>
                ) : state === 'skipped' ? (
                  <button
                    onClick={() => run(date, { action: 'unskip', date }, `${fmt(date, true)} is back on.`)}
                    disabled={!!busy || paused}
                    className="flex items-center gap-1 -my-2 -mr-2 p-2 min-h-9 text-xs font-semibold text-orange-700 disabled:opacity-40"
                  >
                    {busy === date ? <span className="loading loading-spinner loading-xs" /> : <FiRotateCcw size={12} />} Undo skip
                  </button>
                ) : (
                  <button
                    onClick={() => run(date, { action: 'skip', date }, `Skipped ${fmt(date, true)}. We've added a ${unit} at the end.`)}
                    disabled={!!busy || paused}
                    className="flex items-center gap-1 -my-2 -mr-2 p-2 min-h-9 text-xs font-semibold text-gray-600 hover:text-orange-700 disabled:opacity-40"
                  >
                    {busy === date ? <span className="loading loading-spinner loading-xs" /> : <FiSkipForward size={12} />} Skip
                  </button>
                )}
              </div>
            ))}
          </div>
          <p className="text-[11px] text-gray-400 mt-1.5">Skip or pause by 12 am the night before. Skipped or paused deliveries are added to the end, so you never lose a meal.</p>
        </div>
      )}

      {message && (
        <p
          className={`mx-4 mb-3 text-xs rounded-xl px-3 py-2 flex items-center gap-2 animate-fade-up ${
            message.ok ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-600'
          }`}
        >
          {message.ok ? <FiCheck size={13} /> : <FiX size={13} />} {message.text}
        </p>
      )}

      <div className={`grid ${daily ? 'grid-cols-1' : 'grid-cols-3'} border-t border-gray-100`}>
        {!paused ? (
          <ActionButton icon={<FiPause size={16} />} label="Pause" active={panel === 'pause'} onClick={() => setPanel(panel === 'pause' ? null : 'pause')} />
        ) : (
          <ActionButton icon={<FiPlay size={16} />} label="Resume" onClick={() => run('resume', { action: 'resume' }, 'Resumed. Deliveries restart tomorrow.')} />
        )}
        {!daily && (
          <>
            <ActionButton icon={<FiRepeat size={16} />} label="Change plan" active={panel === 'plan'} onClick={() => setPanel(panel === 'plan' ? null : 'plan')} />
            <ActionButton
              icon={<FiCalendar size={16} />}
              label="Change day"
              active={panel === 'day'}
              disabled={paused}
              onClick={() => setPanel(panel === 'day' ? null : 'day')}
            />
          </>
        )}
      </div>

      {panel === 'pause' && (
        <Panel title="Pause deliveries from tomorrow for">
          <div className="grid grid-cols-2 gap-2">
            {pauseOptions.map((o) => (
              <button
                key={o.label}
                disabled={!!busy}
                onClick={() =>
                  run(
                    `pause-${o.label}`,
                    { action: 'pause', resumeOn: o.resumeOn },
                    o.resumeOn ? `Paused until ${fmt(o.resumeOn, true)}.` : 'Paused. Resume whenever you like.',
                  )
                }
                className="py-2.5 rounded-xl border border-orange-200 bg-white text-sm font-semibold text-gray-700 hover:bg-orange-50"
              >
                {busy === `pause-${o.label}` ? <span className="loading loading-spinner loading-xs" /> : o.label}
              </button>
            ))}
          </div>
        </Panel>
      )}

      {panel === 'plan' && (
        <Panel title="Switch from your next delivery to">
          <div className="flex flex-col gap-2">
            {plans.filter((p) => p.id !== sub.mealPlanId).length === 0 && <p className="text-xs text-gray-500">No other plans right now.</p>}
            {plans
              .filter((p) => p.id !== sub.mealPlanId)
              .map((p) => (
                <button
                  key={p.id}
                  disabled={!!busy}
                  onClick={() => run(`plan-${p.id}`, { action: 'change', mealPlanId: p.id }, `Switched to ${p.name}.`)}
                  className="flex items-center gap-3 text-left bg-white rounded-xl p-2.5 border border-gray-100 hover:border-orange-300"
                >
                  {p.imageUrl ? <img src={p.imageUrl} alt="" className="w-10 h-10 rounded-lg object-cover" /> : null}
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-semibold text-gray-800 truncate">{p.name}</span>
                    <span className="block text-xs text-gray-500">₹{rupees(p.price)}/month</span>
                  </span>
                  {busy === `plan-${p.id}` && <span className="loading loading-spinner loading-xs" />}
                </button>
              ))}
            <p className="text-[11px] text-gray-400">The price for the rest of your term changes to the new plan's rate. We'll WhatsApp you if there's a difference to pay.</p>
          </div>
        </Panel>
      )}

      {panel === 'day' && (
        <Panel title="Deliver every">
          <div className="flex flex-wrap gap-2">
            {WEEKDAYS.map((d) => (
              <button
                key={d}
                disabled={!!busy || d === sub.deliveryDay}
                onClick={() => run(`day-${d}`, { action: 'change', deliveryDay: d }, `Deliveries move to ${dayName(d)}s.`)}
                className={`px-3 py-2 rounded-full text-sm font-semibold border ${
                  d === sub.deliveryDay ? 'bg-orange-500 border-orange-500 text-cocoa' : 'bg-white border-gray-200 text-gray-700 hover:border-orange-300'
                }`}
              >
                {busy === `day-${d}` ? <span className="loading loading-spinner loading-xs" /> : dayName(d).slice(0, 3)}
              </button>
            ))}
          </div>
          {(sub.skippedDates ?? []).some((d) => d >= tomorrow) && (
            <p className="text-[11px] text-gray-400 mt-2">Changing the day clears your upcoming skips.</p>
          )}
        </Panel>
      )}

      <div className="flex items-center justify-between px-4 py-3 border-t border-gray-100">
        <span className="text-sm text-gray-700">I’d like to renew at the end</span>
        <Toggle
          label="I’d like to renew"
          enabled={!!sub.isAutoRenew}
          onChange={() =>
            run('renew', { action: 'autoRenew', isAutoRenew: !sub.isAutoRenew }, sub.isAutoRenew ? 'No renewal reminder.' : 'We’ll get in touch to renew when it ends.')
          }
        />
      </div>
    </div>
  )
}

function ActionButton({
  icon,
  label,
  onClick,
  active = false,
  disabled = false,
}: {
  icon: ReactNode
  label: string
  onClick: () => void
  active?: boolean
  disabled?: boolean
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`flex flex-col items-center gap-1 py-3 text-xs font-semibold transition-colors disabled:opacity-40 ${
        active ? 'bg-orange-50 text-orange-700' : 'text-gray-600 hover:bg-gray-50'
      }`}
    >
      {icon}
      {label}
    </button>
  )
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="bg-orange-50/60 border-t border-orange-100 px-4 py-3 animate-fade-up">
      <p className="text-xs font-semibold text-gray-600 mb-2">{title}</p>
      {children}
    </div>
  )
}
