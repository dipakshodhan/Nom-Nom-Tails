import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { FiArrowLeft, FiCheck, FiClock, FiLoader, FiRefreshCw, FiX } from 'react-icons/fi'
import { buildWeeks, CalendarLegend, currentMonth, DAYS, MonthNav, RadioDot, toDateString } from '../components/CalendarParts'
import { useAuth } from '../context/AuthContext'
import { SubscriptionsApi, TimeSlotsApi } from '../lib/api'
import { toRupees } from '../lib/money'
import type { Day, MealPlan, TimeSlot } from '../types'

const SHORT_DAY: Record<Day, string> = {
  SUNDAY: 'Sun',
  MONDAY: 'Mon',
  TUESDAY: 'Tue',
  WEDNESDAY: 'Wed',
  THURSDAY: 'Thu',
  FRIDAY: 'Fri',
  SATURDAY: 'Sat',
}
const DURATIONS = [
  { label: '1 Month', months: 1 },
  { label: '3 Months', months: 3 },
  { label: '6 Months', months: 6 },
]

const timeSlotsApi = new TimeSlotsApi()
const subscriptionsApi = new SubscriptionsApi()

const fmt = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

export default function SubscriptionCheckout() {
  const navigate = useNavigate()
  const location = useLocation()
  const { user, token } = useAuth()
  const plan = (location.state as { plan?: MealPlan } | null)?.plan

  const [slots, setSlots] = useState<TimeSlot[]>([])
  const [slotsLoading, setSlotsLoading] = useState(true)
  /** day of week → timeSlotId */
  const [selections, setSelections] = useState<Partial<Record<Day, string>>>({})
  const [months, setMonths] = useState(1)
  const [autoRenew, setAutoRenew] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [step, setStep] = useState<'form' | 'success'>('form')
  const [cursor, setCursor] = useState(currentMonth)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [sheetDay, setSheetDay] = useState<Day | null>(null)

  useEffect(() => {
    if (!plan) {
      navigate('/premium')
      return
    }
    if (!user) {
      navigate('/login', { state: { from: '/premium' } })
      return
    }
  }, [plan, user, navigate])

  useEffect(() => {
    if (!token) return
    setSlotsLoading(true)
    timeSlotsApi
      .listActive(token)
      .then((list) => setSlots(list.filter((s) => s.isActive)))
      .catch(() => setError('Failed to load time slots.'))
      .finally(() => setSlotsLoading(false))
  }, [token])

  const start = new Date()
  start.setDate(start.getDate() + 1)
  start.setHours(0, 0, 0, 0)
  const startDate = toDateString(start)
  const end = new Date(start)
  end.setMonth(end.getMonth() + months)
  const endDate = toDateString(end)
  const price = plan ? plan.price * months : 0
  const daysPerWeek = Object.keys(selections).length

  const weeks = useMemo(() => {
    const slotDays = new Set(slots.map((s) => s.day))
    const chosen = new Set(Object.keys(selections))
    return buildWeeks(cursor, (date) => {
      const dateStr = toDateString(date)
      const dayOfWeek = DAYS[date.getDay()]
      const inRange = dateStr >= startDate && dateStr <= endDate
      return {
        dayNum: date.getDate(),
        dayOfWeek,
        hasSlots: slotDays.has(dayOfWeek),
        inRange,
        isSelected: inRange && chosen.has(dayOfWeek),
      }
    })
  }, [cursor, slots, selections, startDate, endDate])

  const subscribe = async () => {
    if (daysPerWeek === 0) {
      setError('Please select at least one delivery day.')
      return
    }
    if (!token) {
      navigate('/login')
      return
    }
    setError('')
    setSubmitting(true)
    try {
      for (const [day, timeSlotId] of Object.entries(selections)) {
        await subscriptionsApi.create(token, {
          mealPlanId: plan!.id,
          timeSlotId: timeSlotId!,
          startDate,
          endDate,
          isAutoRenew: autoRenew,
        })
        // Drop days that went through, so trying again after an error doesn't subscribe them twice.
        setSelections((s) => {
          const next = { ...s }
          delete next[day as Day]
          return next
        })
      }
      setStep('success')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Subscription failed. Try again.')
    } finally {
      setSubmitting(false)
    }
  }

  if (!plan) return null

  if (step === 'success') {
    return (
      <div className="max-w-lg md:max-w-2xl mx-auto px-4 flex flex-col items-center justify-center min-h-[80vh] text-center">
        <div className="w-20 h-20 rounded-full bg-green-100 flex items-center justify-center mb-4">
          <FiCheck size={36} className="text-green-500" />
        </div>
        <h2 className="text-2xl font-bold text-gray-900 mb-1">Subscribed! 🎉</h2>
        <p className="text-gray-500 text-sm mb-1">You're now subscribed to</p>
        <p className="font-bold text-gray-800 text-base mb-4">{plan.name}</p>
        <p className="text-xs text-gray-400 mb-8">
          {fmt(startDate)} → {fmt(endDate)}
        </p>
        <button
          onClick={() => navigate('/premium')}
          className="w-full max-w-xs bg-cocoa hover:bg-cocoa-soft text-white font-bold py-3.5 rounded-2xl transition-colors"
        >
          Back to Meal Plans
        </button>
      </div>
    )
  }

  return (
    <div className="max-w-lg md:max-w-2xl mx-auto px-4 pb-10">
      <div className="pt-6 pb-4 flex items-center gap-3">
        <button onClick={() => navigate('/premium')} className="p-2 rounded-full hover:bg-gray-100 transition-colors">
          <FiArrowLeft size={20} className="text-gray-700" />
        </button>
        <h1 className="text-xl font-bold text-gray-900">Subscription Checkout</h1>
      </div>

      <div className="bg-white rounded-2xl shadow-sm overflow-hidden mb-4">
        <img
          src={plan.imageUrl || 'https://placehold.co/400x150/f97316/white?text=🐾'}
          alt={plan.name}
          className="w-full h-36 object-cover"
          onError={(e) => {
            ;(e.target as HTMLImageElement).src = 'https://placehold.co/400x150/f97316/white?text=🐾'
          }}
        />
        <div className="p-4">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-gray-800 text-base">{plan.name}</h2>
            <span className="text-orange-700 font-bold">
              ₹{toRupees(plan.price)}
              <span className="text-xs text-gray-400 font-normal">/mo</span>
            </span>
          </div>
          <p className="text-gray-500 text-sm mt-0.5">{plan.description}</p>
          {plan.dishes.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-2">
              {plan.dishes.slice(0, 4).map((d) => (
                <span key={d.id} className="text-xs bg-orange-50 text-orange-700 px-2 py-0.5 rounded-full border border-orange-100">
                  {d.name}
                </span>
              ))}
              {plan.dishes.length > 4 && <span className="text-xs text-gray-400">+{plan.dishes.length - 4} more</span>}
            </div>
          )}
        </div>
      </div>

      <div className="bg-white rounded-2xl shadow-sm p-4 mb-4">
        <p className="text-sm font-semibold text-gray-800 mb-3">Subscription Duration</p>
        <div className="flex gap-2 mb-3">
          {DURATIONS.map((d) => (
            <button
              key={d.months}
              onClick={() => setMonths(d.months)}
              className={`flex-1 py-2.5 rounded-xl text-sm font-semibold border-2 transition-colors ${
                months === d.months ? 'border-orange-400 bg-orange-50 text-orange-700' : 'border-gray-100 text-gray-500 hover:border-gray-200'
              }`}
            >
              {d.label}
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between bg-orange-50 rounded-xl px-3 py-2.5">
          <p className="text-xs text-gray-500">
            {fmt(startDate)} → {fmt(endDate)}
          </p>
          <p className="font-bold text-orange-700">₹{toRupees(price)}</p>
        </div>
      </div>

      <div className="bg-white rounded-2xl shadow-sm pt-4 pb-4 mb-4">
        <p className="text-sm font-semibold text-gray-800 mb-1 px-4 flex items-center gap-1.5">
          <FiClock size={14} className="text-orange-700" /> Delivery Days &amp; Times
        </p>
        <p className="text-xs text-gray-400 px-4 mb-3">Tap any available date to add a delivery day</p>
        {slotsLoading ? (
          <div className="flex items-center gap-2 text-gray-400 text-sm px-4 pb-2">
            <FiLoader size={14} className="animate-spin" /> Loading…
          </div>
        ) : slots.length === 0 ? (
          <p className="text-xs text-gray-400 px-4 pb-2">No slots available right now.</p>
        ) : (
          <>
            {daysPerWeek > 0 && (
              <div className="px-4 mb-3 flex flex-wrap gap-2">
                {(Object.entries(selections) as [Day, string][]).map(([day, slotId]) => {
                  const slot = slots.find((s) => s.id === slotId)
                  return (
                    <div key={day} className="flex items-center gap-1.5 bg-orange-50 border border-orange-200 rounded-full px-3 py-1">
                      <span className="text-xs font-semibold text-orange-700">{SHORT_DAY[day]}</span>
                      {slot && (
                        <span className="text-xs text-orange-700">
                          {slot.startTime}–{slot.endTime}
                        </span>
                      )}
                      <button
                        onClick={() =>
                          setSelections((s) => {
                            const next = { ...s }
                            delete next[day]
                            return next
                          })
                        }
                        className="ml-0.5 hover:text-red-400 text-gray-400"
                      >
                        <FiX size={11} />
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
            <div className="px-4">
              <MonthNav cursor={cursor} onChange={setCursor} />
              {weeks.map((week, wi) => (
                <div key={wi} className="grid grid-cols-7">
                  {week.map((cell, ci) => {
                    if (!cell) return <div key={ci} />
                    const { dayNum, dayOfWeek, hasSlots, inRange, isSelected } = cell
                    const disabled = !inRange || !hasSlots
                    return (
                      <button
                        key={ci}
                        disabled={disabled}
                        onClick={() => {
                          const daySlots = slots.filter((s) => s.day === dayOfWeek && s.isActive)
                          if (daySlots.length === 1) {
                            setSelections((s) => ({ ...s, [dayOfWeek]: daySlots[0].id }))
                          } else {
                            setSheetDay(dayOfWeek)
                            setSheetOpen(true)
                          }
                        }}
                        className={`flex items-center justify-center mx-auto my-0.5 w-9 h-9 rounded-full text-sm font-medium transition-all
                          ${
                            isSelected
                              ? 'bg-orange-500 text-cocoa'
                              : disabled
                                ? 'text-gray-200 cursor-not-allowed'
                                : 'text-gray-700 hover:bg-orange-50 hover:text-orange-700'
                          }`}
                      >
                        {dayNum}
                      </button>
                    )
                  })}
                </div>
              ))}
              <CalendarLegend lastLabel="Outside range" />
            </div>
          </>
        )}
      </div>

      <div className="bg-white rounded-2xl shadow-sm p-4 mb-4">
        <button onClick={() => setAutoRenew((v) => !v)} className="w-full flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${autoRenew ? 'bg-orange-100' : 'bg-gray-100'}`}>
              <FiRefreshCw size={16} className={autoRenew ? 'text-orange-700' : 'text-gray-400'} />
            </div>
            <div className="text-left">
              <p className="text-sm font-semibold text-gray-800">Auto-renewal</p>
              <p className="text-xs text-gray-400">Renew automatically when plan ends</p>
            </div>
          </div>
          <div
            className={`w-11 h-6 rounded-full transition-colors flex items-center px-0.5 flex-shrink-0 ${
              autoRenew ? 'bg-orange-400' : 'bg-gray-200'
            }`}
          >
            <div className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${autoRenew ? 'translate-x-5' : 'translate-x-0'}`} />
          </div>
        </button>
      </div>

      <div className="bg-orange-50 border border-orange-100 rounded-2xl p-3 mb-4 text-sm text-orange-700">
        💳 Payment will be collected at the time of delivery (Cash / UPI)
      </div>

      {error && <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 mb-4 text-sm text-red-600">{error}</div>}

      <button
        onClick={subscribe}
        disabled={submitting}
        className="w-full bg-cocoa hover:bg-cocoa-soft disabled:opacity-60 text-white font-bold py-4 rounded-2xl text-base transition-colors shadow-lg shadow-cocoa/15"
      >
        {submitting
          ? 'Processing…'
          : daysPerWeek > 1
            ? `Subscribe (${daysPerWeek} days/week) · ₹${toRupees(price * daysPerWeek)}`
            : `Subscribe Now · ₹${toRupees(price)}`}
      </button>

      {sheetOpen && sheetDay && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-end md:items-center justify-center animate-fade-in" onClick={() => setSheetOpen(false)}>
          <div
            className="bg-white w-full max-w-lg rounded-t-3xl md:rounded-3xl px-5 pt-4 animate-sheet-up md:animate-pop"
            style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 80px)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-gray-200 rounded-full mx-auto mb-5" />
            <h3 className="text-base font-bold text-gray-900 mb-0.5">Select Delivery Time</h3>
            <p className="text-sm text-gray-500 mb-4">Every {sheetDay.charAt(0) + sheetDay.slice(1).toLowerCase()}</p>
            <div className="flex flex-col gap-3 overflow-y-auto max-h-[45vh]">
              {slots
                .filter((s) => s.day === sheetDay)
                .map((slot) => {
                  const selected = selections[sheetDay] === slot.id
                  return (
                    <button
                      key={slot.id}
                      onClick={() => {
                        setSelections((s) => ({ ...s, [sheetDay]: slot.id }))
                        setSheetOpen(false)
                      }}
                      className={`flex items-center gap-3 px-4 py-3.5 rounded-2xl border-2 transition-all ${
                        selected ? 'border-orange-400 bg-orange-50' : 'border-gray-200 hover:border-orange-300'
                      }`}
                    >
                      <RadioDot selected={selected} />
                      <p className={`text-sm font-bold flex-1 text-left ${selected ? 'text-orange-700' : 'text-gray-800'}`}>
                        {slot.startTime} – {slot.endTime}
                      </p>
                      {selected && <FiCheck size={16} className="text-orange-700 flex-shrink-0" />}
                    </button>
                  )
                })}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
