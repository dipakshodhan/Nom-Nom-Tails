import { GiBowlOfRice } from 'react-icons/gi'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { FiCheck, FiCreditCard, FiMapPin, FiRefreshCw } from 'react-icons/fi'
import Toggle from '../components/Toggle'
import { useAuth } from '../context/AuthContext'
import PinLocation, { hasPin } from '../components/PinLocation'
import { useAddresses } from '../hooks/useAddresses'
import { ApiError, SubscriptionsApi } from '../lib/api'
import { deliveryText, grams, mealOptions, mealsText, rupees, termPrice } from '../lib/sizing'
import { addonsPrice, chosenAddons } from '../lib/addons'
import type { PlanTerm, PortionStyle, Product } from '../types'
import PageHero from '../components/PageHero'

const subscriptionsApi = new SubscriptionsApi()

function todayIST() {
  return new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10)
}
function addDays(date: string, n: number) {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const weekdayName = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'long', timeZone: 'UTC' })
const fmt = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

interface State {
  product: Product
  sizeId: string
  style: PortionStyle
  /** Meals a day picked on the dish page. */
  mealsPerDay?: number
  term: PlanTerm
  /** Add-on option ids picked on the dish page. */
  addons?: string[]
}

/** Confirm a weekly or monthly plan of a dish priced by the dog's weight: start day, price, auto-renew. */
export default function SubscribeDish() {
  const navigate = useNavigate()
  const state = useLocation().state as State | null
  const { token } = useAuth()
  const { addresses, editAddress } = useAddresses()
  const tomorrow = addDays(todayIST(), 1)
  const [term, setTerm] = useState<PlanTerm>(state?.term ?? 'MONTH')
  const [startDate, setStartDate] = useState(tomorrow)
  const [autoRenew, setAutoRenew] = useState(false)
  const [busy, setBusy] = useState(false)
  // A second tap before the button turns grey must not book the plan twice.
  const sending = useRef(false)
  const [error, setError] = useState<{ text: string; code?: string } | null>(null)
  const [done, setDone] = useState<{ endDate: string; price: number } | null>(null)

  useEffect(() => {
    if (!state?.product?.sizing) navigate('/', { replace: true })
    else if (!token) navigate('/login', { replace: true, state: { from: `/dish/${state.product.slug || state.product.id}` } })
  }, [state, token, navigate])
  if (!state?.product?.sizing) return null

  const { product, style } = state
  const sizing = product.sizing!
  const size = sizing.sizes.find((s) => s.id === state.sizeId)
  const option = size?.options[style]
  const meals = state.mealsPerDay && mealOptions(sizing).includes(state.mealsPerDay) ? state.mealsPerDay : sizing.mealsPerDay
  const addons = chosenAddons(product.addons, state.addons ?? [], size?.id)
  const extra = addonsPrice(addons)
  const price = size ? termPrice(sizing, size, style, term, extra, meals) : null
  const styleLabel = sizing.styles.find((s) => s.id === style)?.label ?? ''
  // Daily deliveries go to the most recently updated address.
  const address = [...addresses].sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))[0]
  const starts = Array.from({ length: 7 }, (_, i) => addDays(tomorrow, i))

  const subscribe = async () => {
    if (!token || !size || sending.current) return
    sending.current = true
    setBusy(true)
    setError(null)
    try {
      const s = await subscriptionsApi.createForDish(token, {
        dishId: product.id,
        portion: { sizeId: size.id, style, mealsPerDay: meals },
        ...(addons.length ? { addons: addons.map((a) => a.id) } : {}),
        term,
        startDate,
        isAutoRenew: autoRenew,
      })
      setDone({ endDate: s.endDate ?? '', price: s.price ?? 0 })
    } catch (e) {
      setError(e instanceof ApiError ? { text: e.message, code: e.code } : { text: 'Something went wrong. Please try again.' })
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  if (done) {
    return (
      <div className="max-w-lg mx-auto px-4 flex flex-col items-center justify-center min-h-[80vh] text-center">
        <div className="w-20 h-20 rounded-full bg-green-100 flex items-center justify-center mb-4">
          <FiCheck size={36} className="text-green-500" />
        </div>
        <h2 className="text-2xl font-bold text-gray-900 mb-1">Plan booked</h2>
        <span className="inline-block text-xs font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-full px-3 py-1 mb-2">Awaiting payment</span>
        <p className="text-gray-600 text-sm">
          {product.name}, {size?.name}, {styleLabel.toLowerCase()}, {mealsText(meals)} a day
          {addons.length > 0 && `, with ${addons.map((a) => a.name.toLowerCase()).join(', ')}`}
        </p>
        <p className="text-xs text-gray-400 mt-1 mb-8">
          {deliveryText(sizing)} from {fmt(startDate)} to {fmt(done.endDate)} · ₹{rupees(done.price)}
        </p>
        <p className="text-sm text-gray-600 -mt-5 mb-8 max-w-xs">We WhatsApp you the invoice with a UPI QR code. Your plan is confirmed and starts as soon as it’s paid.</p>
        <button onClick={() => navigate('/subscriptions')} className="w-full max-w-xs bg-cocoa text-white font-bold py-3.5 rounded-2xl">
          See my meal plans
        </button>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-lg mx-auto px-4 pb-10">
        <PageHero wide back className="mb-4" eyebrow="Meal plan" title="Subscribe" sub="Pick a start day and how long." />

        <div className="bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm p-4 mb-4 flex gap-3">
          {product.imageUrl ? (
            <img src={product.imageUrl} alt="" className="w-16 h-16 rounded-xl object-cover shrink-0" />
          ) : (
            <div className="w-16 h-16 rounded-xl bg-orange-100 flex items-center justify-center text-2xl shrink-0"><GiBowlOfRice size={30} className="text-orange-700" aria-hidden /></div>
          )}
          <div className="min-w-0">
            <p className="font-bold text-gray-900 leading-tight">{product.name}</p>
            <p className="text-sm text-gray-600 mt-0.5">
              {size?.name} (up to {size?.maxWeightKg} kg) · {styleLabel}
            </p>
            {option && (
              <p className="text-xs text-gray-500 mt-0.5">
                {meals === 1 ? '1 meal' : `${meals} meals`} of {grams(option.grams)} a day{sizing.weeklyDelivery ? ', delivered weekly' : ''}
              </p>
            )}
            {addons.length > 0 && (
              <p className="text-xs text-orange-700 font-semibold mt-0.5">
                + {addons.map((a) => `${a.name} (₹${rupees(a.price)}/meal)`).join(', ')}
              </p>
            )}
          </div>
        </div>

        <div className="bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm p-4 mb-4">
          <p className="text-sm font-semibold text-gray-800 mb-3">Plan</p>
          <div className={`grid gap-2 ${sizing.terms.length >= 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
            {sizing.terms.map((t) => {
              const p = size ? termPrice(sizing, size, style, t.id, extra, meals) : null
              return (
                <button
                  key={t.id}
                  onClick={() => setTerm(t.id)}
                  aria-pressed={term === t.id}
                  className={`rounded-xl border-2 py-2.5 px-3 text-left ${term === t.id ? 'border-orange-400 bg-orange-50' : 'border-gray-100'}`}
                >
                  <span className="block text-sm font-bold text-gray-900">
                    {t.label} {t.discountPct ? <span className="text-[10px] text-green-700">−{t.discountPct}%</span> : null}
                  </span>
                  <span className="block text-xs text-gray-500">
                    {t.days} days{p ? ` · ₹${rupees(p.total)}` : ''}
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        <div className="bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm p-4 mb-4">
          <p className="text-sm font-semibold text-gray-800 mb-3">First delivery</p>
          <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
            {starts.map((d) => (
              <button
                key={d}
                onClick={() => setStartDate(d)}
                aria-pressed={startDate === d}
                className={`shrink-0 rounded-xl border-2 px-3 py-2 text-sm font-semibold ${
                  startDate === d ? 'border-orange-400 bg-orange-50 text-orange-700' : 'border-gray-100 text-gray-600'
                }`}
              >
                {fmt(d)}
              </button>
            ))}
          </div>
          {price && (
            <p className="text-xs text-gray-500 mt-2">
              {sizing.weeklyDelivery
                ? `Every ${weekdayName(startDate)} until ${fmt(addDays(startDate, price.days - 7))}, a week of meals each time. Skipped weeks are added at the end.`
                : `Every day until ${fmt(addDays(startDate, price.days - 1))}. Skipped or paused days are added at the end.`}
            </p>
          )}
        </div>

        {price && (
          <div className="bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm p-4 mb-4 text-sm">
            <p className="font-semibold text-gray-800 mb-3">Price</p>
            <div className="flex justify-between text-gray-600 mb-1.5">
              <span>Meals · {price.days} days</span>
              <span>₹{rupees(price.food + price.delivery)}</span>
            </div>
            {price.discount > 0 && (
              <div className="flex justify-between text-green-700 mb-1.5">
                <span>{price.discountPct}% off food</span>
                <span>−₹{rupees(price.discount)}</span>
              </div>
            )}
            <div className="flex justify-between font-bold text-gray-900 border-t border-gray-100 pt-2 mt-2">
              <span>Total (rounded)</span>
              <span>₹{rupees(price.total)}</span>
            </div>
          </div>
        )}

        <div className="bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm p-4 mb-4 flex items-start gap-3">
          <FiMapPin className="text-orange-700 mt-0.5 shrink-0" />
          <div className="text-sm flex-1 min-w-0">
            {address ? (
              <>
                <p className="font-semibold text-gray-800">Delivering to</p>
                <p className="text-gray-500 truncate">{[address.line1, address.line2, address.city, address.pin].filter(Boolean).join(', ')}</p>
              </>
            ) : (
              <p className="text-gray-600">Add your delivery address so we know where to bring the meals.</p>
            )}
            <Link to="/profile/address" className="text-xs font-semibold text-orange-700">
              {address ? 'Change address' : 'Add address'}
            </Link>
            {address && !hasPin(address) && (
              <div className="mt-3">
                <PinLocation address={address} compact onPin={(id, lat, lng) => editAddress(id, { lat, lng })} />
              </div>
            )}
          </div>
        </div>

        <div className="bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm p-4 mb-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <FiRefreshCw className="text-orange-700" />
            <div>
              <p className="text-sm font-semibold text-gray-800">I'd like to renew</p>
              <p className="text-xs text-gray-400">We'll get in touch to renew when the plan ends</p>
            </div>
          </div>
          <Toggle label="I'd like to renew" enabled={autoRenew} onChange={() => setAutoRenew((v) => !v)} />
        </div>

        <div className="bg-orange-50 border border-orange-100 rounded-2xl p-3 mb-4 text-sm text-orange-700">
          <FiCreditCard className="inline-block align-[-0.125em] mr-1" aria-hidden />After you subscribe, we'll WhatsApp you an invoice with a UPI QR code. Your plan starts once it's paid.
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 mb-4 text-sm text-red-600">
            {error.text}{' '}
            {(error.code === 'NO_ADDRESS' || error.code === 'OUT_OF_DELIVERY_ZONE') && (
              <Link to="/profile/address" className="font-semibold underline">
                Manage addresses
              </Link>
            )}
          </div>
        )}

        <button
          onClick={subscribe}
          disabled={busy || !price}
          className="w-full bg-cocoa hover:bg-cocoa-soft disabled:opacity-60 text-white font-bold py-4 rounded-2xl text-base shadow-lg shadow-cocoa/15"
        >
          {busy ? 'Subscribing…' : `Subscribe · ₹${price ? rupees(price.total) : ''}`}
        </button>
        <p className="text-[11px] text-gray-400 text-center mt-2">
          By continuing you agree to our{' '}
          <Link to="/terms" className="underline">Terms</Link>,{' '}
          <Link to="/refund-policy" className="underline">Refund</Link> and{' '}
          <Link to="/shipping-policy" className="underline">Delivery</Link> policies.
        </p>
      </div>
    </div>
  )
}
