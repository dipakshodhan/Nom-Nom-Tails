import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { FaWhatsapp } from 'react-icons/fa'
import { FiFileText } from 'react-icons/fi'
import PageHeader from '../components/PageHeader'
import PayOnlineButton from '../components/PayOnlineButton'
import { COMMUNITY_MEAL_RUPEES } from '../components/CommunityStory'
import { useAuth } from '../context/AuthContext'
import { OrdersApi, SponsorshipsApi } from '../lib/api'
import { toRupees } from '../lib/money'
import { pawConfetti } from '../lib/pawFx'
import { WHATSAPP_NUMBER } from '../lib/serviceability'
import type { CommunityMealOffer, Order } from '../types'

const ordersApi = new OrdersApi()
const sponsorshipsApi = new SponsorshipsApi()

const MAX_MEALS = 500
const QUICK_PICKS = [5, 10, 30, 100]

const STEPS = [
  { emoji: '🍲', text: 'Pick how many meals and pay.' },
  { emoji: '🛵', text: 'We cook them fresh and send them to our 100+ volunteer feeders across North Bengaluru.' },
  { emoji: '🐕', text: 'They feed the streeties. Your meals ease what they spend from their own pocket.' },
]

const whatsappLink = (meals: number, ref?: string) =>
  `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(
    `Hi! I'd like to sponsor ${meals} meal${meals === 1 ? '' : 's'} for streeties${ref ? ` (#${ref})` : ''}.`,
  )}`

const clamp = (n: number) => Math.max(1, Math.min(MAX_MEALS, Math.round(n) || 1))

/**
 * Sponsor meals for streeties with no food order: pick a number of meals, pay (Pay online when it's
 * switched on, otherwise the WhatsApp invoice), done. Counts on the kindness meter once paid.
 */
export default function Sponsor() {
  const { token } = useAuth()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [offer, setOffer] = useState<CommunityMealOffer | null>(null)
  const [meals, setMealsState] = useState(() => clamp(Number(params.get('meals')) || 10))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [placed, setPlaced] = useState<Order | null>(null)
  const [mine, setMine] = useState<Order[]>([])

  const price = offer?.price ?? COMMUNITY_MEAL_RUPEES * 100
  const total = toRupees(price) * meals

  const setMeals = (n: number) => {
    const v = clamp(n)
    setMealsState(v)
    setParams({ meals: String(v) }, { replace: true })
  }

  const loadMine = useCallback(() => {
    if (token) sponsorshipsApi.listMine(token).then(setMine).catch(() => {})
  }, [token])

  useEffect(() => {
    ordersApi.communityMeal().then(setOffer).catch(() => setOffer({ enabled: true, price: COMMUNITY_MEAL_RUPEES * 100 }))
  }, [])
  useEffect(loadMine, [loadMine])

  const sponsor = async () => {
    if (!token) {
      navigate('/login', { state: { from: `/sponsor?meals=${meals}` } })
      return
    }
    setBusy(true)
    setError('')
    try {
      const s = await sponsorshipsApi.create(token, meals)
      setPlaced(s)
      pawConfetti()
      loadMine()
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  const paused = offer?.enabled === false

  return (
    <div className="min-h-screen bg-gray-50 pb-28">
      <PageHeader title="Sponsor meals" />
      <div className="max-w-lg mx-auto px-4 pt-4 space-y-4">
        {placed ? (
          <ThankYou order={placed} onPaid={loadMine} onAgain={() => setPlaced(null)} />
        ) : (
          <>
            <section className="rounded-3xl bg-cocoa text-white p-5">
              <p className="font-label text-[11px] font-semibold tracking-[0.2em] uppercase text-orange-400">Feed streeties</p>
              <h2 className="font-display text-2xl font-extrabold leading-tight mt-1">₹{toRupees(price)} feeds one streetie</h2>
              <p className="text-sm text-white/80 mt-1">GST included. No food order needed.</p>
            </section>

            <section aria-labelledby="how-it-works" className="bg-white rounded-2xl border border-orange-100 p-4">
              <h3 id="how-it-works" className="font-bold text-gray-900 text-sm mb-3">How it works</h3>
              <ol className="space-y-2.5">
                {STEPS.map((s, i) => (
                  <li key={i} className="flex items-start gap-3">
                    <span className="w-8 h-8 rounded-xl bg-orange-50 flex items-center justify-center text-lg shrink-0" aria-hidden="true">
                      {s.emoji}
                    </span>
                    <span className="text-sm text-gray-700 leading-snug pt-1">{s.text}</span>
                  </li>
                ))}
              </ol>
            </section>

            {paused ? (
              <section className="bg-white rounded-2xl border border-orange-100 p-4 text-center">
                <p className="text-sm text-gray-700">Online sponsoring is paused right now. Message us and we'll set it up.</p>
                <WhatsAppButton href={whatsappLink(meals)} className="mt-3" />
              </section>
            ) : (
              <section aria-labelledby="pick-meals" className="bg-white rounded-2xl border border-orange-100 p-4">
                <h3 id="pick-meals" className="font-bold text-gray-900 text-sm">How many meals?</h3>
                <div className="grid grid-cols-4 gap-2 mt-3">
                  {QUICK_PICKS.map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setMeals(n)}
                      aria-pressed={meals === n}
                      className={`py-2.5 rounded-xl text-sm font-bold border transition-colors ${
                        meals === n ? 'bg-orange-500 border-orange-500 text-white' : 'border-gray-200 text-gray-700 hover:border-orange-300'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
                <div className="flex items-center justify-center gap-3 mt-4" role="group" aria-label="Number of meals">
                  <button
                    type="button"
                    onClick={() => setMeals(meals - 1)}
                    disabled={meals <= 1}
                    className="w-11 h-11 rounded-full border border-gray-200 text-gray-700 text-xl font-bold disabled:opacity-40"
                    aria-label="One meal less"
                  >
                    −
                  </button>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={MAX_MEALS}
                    value={meals}
                    onChange={(e) => setMeals(Number(e.target.value))}
                    className="w-20 text-center text-2xl font-black text-gray-900 border-b-2 border-orange-200 focus:border-orange-500 outline-none bg-transparent"
                    aria-label="Meals"
                  />
                  <button
                    type="button"
                    onClick={() => setMeals(meals + 1)}
                    disabled={meals >= MAX_MEALS}
                    className="w-11 h-11 rounded-full bg-orange-500 text-white text-xl font-bold disabled:opacity-40"
                    aria-label="One meal more"
                  >
                    +
                  </button>
                </div>
                <p className="text-center text-xs text-gray-500 mt-2">
                  {meals} meal{meals === 1 ? '' : 's'} × ₹{toRupees(price)}
                </p>

                {error && <p className="text-sm text-red-600 text-center mt-3">{error}</p>}
                <button
                  type="button"
                  onClick={sponsor}
                  disabled={busy || !offer}
                  className="w-full mt-4 flex items-center justify-center gap-2 bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white font-bold py-3.5 rounded-xl transition-colors"
                >
                  {busy && <span className="loading loading-spinner loading-xs" />}
                  {token ? `Sponsor ${meals} meal${meals === 1 ? '' : 's'} · ₹${total.toLocaleString('en-IN')}` : `Log in to sponsor · ₹${total.toLocaleString('en-IN')}`}
                </button>
                <a
                  href={whatsappLink(meals)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center gap-1.5 text-xs font-semibold text-gray-500 hover:text-green-700 mt-3"
                >
                  <FaWhatsapp size={14} /> Or sponsor on WhatsApp
                </a>
              </section>
            )}
          </>
        )}

        {mine.length > 0 && <MySponsorships list={mine} onPaid={loadMine} />}
      </div>
    </div>
  )
}

function WhatsAppButton({ href, className = '' }: { href: string; className?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`flex items-center justify-center gap-2 bg-green-600 hover:bg-green-700 text-white font-bold py-3 rounded-xl text-sm transition-colors ${className}`}
    >
      <FaWhatsapp size={17} /> Message us on WhatsApp
    </a>
  )
}

function ThankYou({ order, onPaid, onAgain }: { order: Order; onPaid: () => void; onAgain: () => void }) {
  const count = order.communityMeals?.count ?? 0
  const amount = order.settlement?.totalAmount ?? 0
  const ref = order.id.slice(-6).toUpperCase()
  return (
    <section className="bg-white rounded-3xl border border-orange-100 p-5 text-center">
      <p className="text-4xl" aria-hidden="true">🐾</p>
      <h2 className="font-display text-xl font-extrabold text-cocoa mt-2">Thank you!</h2>
      <p className="text-sm text-gray-600 mt-1">
        {count} meal{count === 1 ? '' : 's'} for streeties · ₹{toRupees(amount).toLocaleString('en-IN')}
      </p>
      <p className="text-xs text-gray-500 mt-3">Pay to finish. We'll also WhatsApp you the invoice to pay by UPI.</p>
      <PayOnlineButton kind="order" id={order.id} amount={amount} onPaid={onPaid} className="mt-3" />
      <a
        href={whatsappLink(count, ref)}
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-center justify-center gap-1.5 text-xs font-semibold text-green-700 mt-3"
      >
        <FaWhatsapp size={14} /> Ask for the invoice on WhatsApp
      </a>
      <div className="flex gap-2 mt-4">
        <button type="button" onClick={onAgain} className="flex-1 border-2 border-orange-200 text-orange-700 font-bold rounded-xl py-2.5 text-sm">
          Sponsor more
        </button>
        <Link to="/kindness" className="flex-1 flex items-center justify-center bg-cocoa text-white font-bold rounded-xl py-2.5 text-sm">
          Kindness meter
        </Link>
      </div>
    </section>
  )
}

const STATUS: Record<string, [string, string]> = {
  PENDING: ['Awaiting payment', 'bg-amber-100 text-amber-800'],
  DELIVERED: ['Done · thank you', 'bg-green-100 text-green-800'],
  CANCELLED: ['Cancelled', 'bg-gray-100 text-gray-600'],
}

function MySponsorships({ list, onPaid }: { list: Order[]; onPaid: () => void }) {
  return (
    <section aria-labelledby="my-sponsorships" className="bg-white rounded-2xl border border-gray-100 p-4">
      <h3 id="my-sponsorships" className="font-bold text-gray-900 text-sm mb-2">Your sponsorships</h3>
      <ul className="divide-y divide-gray-100">
        {list.map((s) => {
          const [label, cls] = STATUS[s.status] ?? STATUS.DELIVERED
          const total = s.settlement?.totalAmount ?? 0
          const due = Math.max(0, total - (s.settlement?.paidAmount ?? 0))
          return (
            <li key={s.id} className="py-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-gray-900">
                    {s.communityMeals?.count ?? 0} meals · ₹{toRupees(total).toLocaleString('en-IN')}
                  </p>
                  <p className="text-xs text-gray-500">
                    {new Date(s.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </p>
                </div>
                <span className={`text-[11px] font-bold px-2 py-1 rounded-full ${cls}`}>{label}</span>
              </div>
              {s.invoice && (
                <a href={s.invoice.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-orange-700 mt-1.5">
                  <FiFileText size={12} /> Invoice {s.invoice.number}
                </a>
              )}
              {s.status === 'PENDING' && due > 0 && <PayOnlineButton kind="order" id={s.id} amount={due} onPaid={onPaid} className="mt-2" />}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
